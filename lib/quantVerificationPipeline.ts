import { GoogleGenAI } from "@google/genai";
import { runPacedGeminiRequest } from "./quantAiRateLimiter";
import { evaluateSafeArithmetic, verifyArithmeticPair } from "./quantIndependentVerifier";

export type QuantVerificationQuestion = {
  question: string;
  questionType: "MCQ" | "TITA";
  options: { A: string; B: string; C: string; D: string };
  correctAnswer: "A" | "B" | "C" | "D";
  titaAnswer: string;
  explanation: string;
  verification: { expression: string; expected: string };
};

type Parsed = { primary: string; alternate?: string };
function parseVerifierJson(raw:string):any{
 const cleaned=raw.replace(/<think>[\s\S]*?<\/think>/gi,"").trim();
 const start=cleaned.indexOf("{"),end=cleaned.lastIndexOf("}");
 if(start<0||end<=start)throw new Error("Provider returned reasoning-only or empty verifier content.");
 return JSON.parse(cleaned.slice(start,end+1));
}

function numeric(value: string): Parsed | null {
  const s = String(value ?? "").trim().replace(/^(rs\.?|inr|usd)\s*/i, "").replace(/[₹$]/g, "").replace(/,/g, "").trim();
  const pct = s.match(/^(-?\d+(?:\.\d+)?)\s*%$/);
  if (pct) return { primary: String(Number(pct[1]) / 100), alternate: pct[1] };
  const fraction = s.match(/^(-?\d+)\s*\/\s*(\d+)$/);
  if (fraction && Number(fraction[2]) !== 0) return { primary: String(Number(fraction[1]) / Number(fraction[2])) };
  if (!/^-?\d+(?:\.\d+)?$/.test(s)) return null;
  return { primary: String(Number(s)) };
}

function equalNumeric(a: string, b: string): boolean {
  try {
    const av = evaluateSafeArithmetic(a), bv = evaluateSafeArithmetic(b);
    return Math.abs(av - bv) <= 1e-9 * Math.max(1, Math.abs(bv));
  } catch { return false; }
}

export function rejectFakeExpression(question: string, expression: string): string | null {
  const raw = expression.trim();
  if (!raw || !/[+*/%()-]/.test(raw)) return "Verification expression is a constant or empty.";
  const numericTokens = raw.match(/\d+(?:\.\d+)?/g) ?? [];
  if (numericTokens.length < 3) return "Verification expression is trivial and does not independently demonstrate the calculation.";
  const questionNumbers = new Set((question.match(/\d+(?:\.\d+)?/g) ?? []).map(v => String(Number(v))));
  for (const match of question.matchAll(/(\d+(?:\.\d+)?)\s*%/g)) questionNumbers.add(String(Number(match[1]) / 100));
  // Base numerals contribute their individual digits and positional powers.
  const basePatterns = [
    /\b([0-9A-F]+)\s*\(\s*base\s*(\d+)\s*\)/gi,
    /\b([0-9A-F]+)\s+(?:in\s+)?base\s+(\d+)\b/gi,
    /\bin\s+base\s+(\d+)\s+as\s+([0-9A-F]+)\b/gi,
  ];
  for (let index = 0; index < basePatterns.length; index++) {
    for (const match of question.matchAll(basePatterns[index])) {
      const digits = index === 2 ? match[2] : match[1];
      const base = Number(index === 2 ? match[1] : match[2]);
      if (!Number.isInteger(base) || base < 2 || base > 36) continue;
      for (const digit of digits.toUpperCase()) {
        const value = parseInt(digit, 36);
        if (Number.isInteger(value) && value >= 0 && value < base) questionNumbers.add(String(value));
      }
      for (let power = 1; power < digits.length; power++) {
        const value = base ** power;
        if (Number.isSafeInteger(value)) questionNumbers.add(String(value));
      }
      questionNumbers.add(String(base));
    }
  }
  const groundedTokens = new Set(numericTokens.map(v => String(Number(v))).filter(v => questionNumbers.has(v)));
  if (groundedTokens.size < 2) return "Verification expression is not grounded in at least two distinct question values/digits/base powers.";
  try {
    const value = evaluateSafeArithmetic(raw);
    if (!Number.isFinite(value)) return "Verification expression is not finite.";
  } catch {
    return "Verification expression is not a safe arithmetic expression.";
  }
  return null;
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => { timer = setTimeout(() => reject(new Error("Independent verifier timed out")), ms); }),
    ]);
  } finally { if (timer) clearTimeout(timer); }
}

async function independentSolve(question: string, apiKey: string, deadlineAt = Date.now() + 30000): Promise<{ answer: string; expression: string; provider: string; model: string } | null> {
  if (!apiKey) throw new Error("Independent verifier API key is missing; fail-closed.");
  const ai = new GoogleGenAI({ apiKey });
  const prompt = [
    "Independently solve this CAT Quant question from scratch using only the question text.",
    "Do not assume or infer any generator answer, answer option, supplied expression, expected value, or explanation. None is provided to you.",
    "Check premise consistency, uniqueness, integer/count constraints, and validity of every digit in its stated base. If contradictory, ambiguous, impossible, or non-unique, return valid=false.",
    "For a valid question, return a fresh deterministic arithmetic expression built from the raw numerical values in the question. It must show the actual calculation path and contain at least two distinct question numbers plus an arithmetic operator.",
    "For averages, calculate original and final totals/weighted sums and derive the requested value. For base systems, convert each numeral position-by-position using powers of its base, then compare decimal values.",
    'Return JSON only with exactly this shape: {"valid":true,"answer":"exact numeric answer","expression":"fresh raw-number arithmetic expression","reason":"brief"}',
    "Never return a constant, placeholder, copied answer, unrelated number, or invented input. Return valid=false if a grounded expression cannot be produced.",
    "Question: " + question,
  ].join("\n");
  let response: any = null;
  const failures: string[] = [];
  let responseMeta = { provider: "", model: "" };
  for (const model of ["gemini-3.5-flash-lite"]) {
    try {
      const generated = await withTimeout(runPacedGeminiRequest(model, apiKey, () => ai.models.generateContent({
        model, contents: prompt, config: { responseMimeType: "application/json", temperature: 0 },
      })), Math.max(1000, Math.min(7000, deadlineAt - Date.now())));
      if(!generated.text)throw new Error("Gemini verifier returned empty content.");
      response = { text: JSON.stringify(parseVerifierJson(generated.text)) };
      responseMeta = { provider: "Gemini", model };
      break;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      failures.push(model + ": " + message);
      console.warn("Independent verifier model failed; trying fallback:", model, message);
      await new Promise(resolve => setTimeout(resolve, 300 + Math.floor(Math.random() * 900)));
    }
  }
  if (!response) {
    const groqKey=(process.env.GROQ_API_KEY||"").split(",").map(value=>value.trim()).find(Boolean);
    if(groqKey){
      try{
        const fallback=await fetch("https://api.groq.com/openai/v1/chat/completions",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+groqKey},body:JSON.stringify({model:"openai/gpt-oss-120b",messages:[{role:"system",content:"Independently verify CAT Quant. Use only the question text. Return JSON with valid, answer, expression, reason. Do not emit reasoning outside JSON."},{role:"user",content:prompt}],response_format:{type:"json_object"},temperature:0,max_tokens:900}),signal:AbortSignal.timeout(Math.max(1000,Math.min(7000,deadlineAt-Date.now())))});
        if(!fallback.ok)throw new Error("Groq verifier HTTP "+fallback.status);
        const payload=await fallback.json(),content=payload?.choices?.[0]?.message?.content;
        if(typeof content!=="string"||!content.trim()||!content.includes("{"))throw new Error("Groq verifier returned empty or reasoning-only content.");
        response={text:content.replace(/<think>[\s\S]*?<\/think>/gi,"").trim()};
        responseMeta = { provider: "Groq", model: payload?.model || "openai/gpt-oss-120b" };
      }catch(error){failures.push("Groq verifier: "+(error instanceof Error?error.message:String(error)));}
    }
  }
  if (!response) {
    const openRouterKey = (process.env.OPENROUTER_API_KEY || "").split(",").map(value=>value.trim()).find(Boolean);
    if (openRouterKey) {
      try {
        const fallback = await fetch("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + openRouterKey, "HTTP-Referer": "https://cat-ai-lab.vercel.app", "X-Title": "CAT AI LAB Quant Verifier" },
          body: JSON.stringify({ model: "openai/gpt-oss-120b", provider: { require_parameters: true }, response_format: { type: "json_object" }, messages: [{ role: "system", content: "You are an independent CAT Quant verifier. Use only the question text. Return strict JSON with valid, answer, expression, reason. Do not invent values." }, { role: "user", content: prompt }], temperature: 0, max_tokens: 700 }),
          signal: AbortSignal.timeout(Math.max(1000, Math.min(7000, deadlineAt - Date.now()))),
        });
        if (!fallback.ok) throw new Error("OpenRouter verifier HTTP " + fallback.status + ": " + (await fallback.text()).slice(0, 500));
        const payload = await fallback.json();
        const text = payload?.choices?.[0]?.message?.content;
        if (typeof text !== "string" || !text.trim()) throw new Error("OpenRouter verifier returned empty content.");
        const cleaned = text.replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
        response = { text: JSON.stringify(parseVerifierJson(cleaned)) };
        responseMeta = { provider: "OpenRouter", model: payload?.model || "openai/gpt-oss-120b" };
      } catch (error) {
        failures.push("OpenRouter fallback: " + (error instanceof Error ? error.message : String(error)));
      }
    }
  }
  if (!response) throw new Error("All independent verifier models/providers failed: " + failures.join(" | "));
  if (!response.text) throw new Error("Independent verifier returned an empty response.");
  let parsed: any;
  try { parsed = parseVerifierJson(response.text); }
  catch { throw new Error("Independent verifier returned invalid JSON."); }
  if (parsed?.valid !== true || typeof parsed.answer !== "string" || typeof parsed.expression !== "string") return null;
  const fake = rejectFakeExpression(question, parsed.expression);
  if (fake) return null;
  const evaluated = evaluateSafeArithmetic(parsed.expression);
  const parsedAnswer = numeric(parsed.answer);
  if (!parsedAnswer || !equalNumeric(String(evaluated), parsedAnswer.primary)) return null;
  return { answer: parsed.answer, expression: parsed.expression, ...responseMeta };
}

export async function verifyGeneratedQuestion(q: QuantVerificationQuestion, apiKey: string, deadlineAt = Date.now() + 30000): Promise<{ verified: boolean; reason: string; provider?: string | null; model?: string | null }> {
  const expected = numeric(q.verification.expected);
  if (!expected || !pythonCheckSafe(q.verification.expression, expected.primary)) {
    return { verified: false, reason: "Generator expression check failed." };
  }
  const fake = rejectFakeExpression(q.question, q.verification.expression);
  if (fake) return { verified: false, reason: fake };

  let independent: { answer: string; expression: string; provider: string; model: string } | null;
  try { independent = await independentSolve(q.question, apiKey, deadlineAt); }
  catch (error) {
    return { verified: false, reason: error instanceof Error ? error.message : "Independent verifier failed; fail-closed." };
  }
  if (!independent) return { verified: false, reason: "Independent verifier rejected the question or returned an invalid fresh calculation." };

  const solved = numeric(independent.answer);
  if (!solved) return { verified: false, reason: "Independent answer is not numeric." };
  if (q.questionType === "TITA") {
    if (!/^-?\d+$/.test(q.titaAnswer.trim()) || !Number.isSafeInteger(Number(q.titaAnswer))) {
      return { verified: false, reason: "TITA answer must be a safe integer." };
    }
    if (!equalNumeric(solved.primary, q.titaAnswer)) return { verified: false, reason: "Independent answer does not match TITA." };
    return { verified: true, reason: "Fresh independent calculation + deterministic checks passed.", provider: independent.provider, model: independent.model };
  }
  const proposed = numeric(q.options[q.correctAnswer]);
  if (!proposed) return { verified: false, reason: "Correct MCQ option is not numeric." };
  const matches = (Object.values(q.options) as string[]).filter(option => {
    const value = numeric(option);
    return !!value && (equalNumeric(solved.primary, value.primary) || (!!value.alternate && equalNumeric(solved.primary, value.alternate)));
  });
  if (matches.length !== 1 || (!equalNumeric(solved.primary, proposed.primary) && !(!!proposed.alternate && equalNumeric(solved.primary, proposed.alternate)))) {
    return { verified: false, reason: "Fresh independent answer does not match exactly one correct MCQ option." };
  }
  return { verified: true, reason: "Fresh independent calculation + unique MCQ match passed.", provider: independent.provider, model: independent.model };
}

function pythonCheckSafe(expression: string, expected: string): boolean {
  return verifyArithmeticPair(expression, expected);
}

export async function verifyGeneratedBatch<T extends QuantVerificationQuestion>(questions: T[], apiKey: string, concurrency = 2): Promise<Array<{ question: T; result: { verified: boolean; reason: string } }>> {
  const output: Array<{ question: T; result: { verified: boolean; reason: string } }> = [];
  let cursor = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(2, concurrency, questions.length)) }, async () => {
    while (true) {
      const index = cursor++;
      if (index >= questions.length) return;
      const question = questions[index];
      try { output[index] = { question, result: await verifyGeneratedQuestion(question, apiKey) }; }
      catch (error) { output[index] = { question, result: { verified: false, reason: error instanceof Error ? error.message : "Verification failed; fail-closed." } }; }
    }
  });
  await Promise.all(workers);
  return output;
}
