import { GoogleGenAI } from "@google/genai";
import { runPacedGeminiRequest, providerCooldownRemaining, openProviderCircuit, parseRetryAfterMs } from "./quantAiRateLimiter";
import { evaluateSafeArithmetic, verifyArithmeticPair, resolveVerifierExpression, extractSafeVerifierExpression, questionAnswersEquivalent } from "./quantIndependentVerifier";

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

import { rejectFakeExpression } from "./quantExpressionGrounding";
import { getGroqVerifierFallbackModels } from "./quantVerifierModels";
import { isCompleteJsonObject, getVerifierTokenBudget } from "./quantProviderRuntime";
import { verifyBaseSystemProof, type BaseSystemProof } from "./quantBaseSystemProof";
export { rejectFakeExpression };


async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => { timer = setTimeout(() => reject(new Error("Independent verifier timed out")), ms); }),
    ]);
  } finally { if (timer) clearTimeout(timer); }
}

async function independentSolve(question: string, apiKey: string, deadlineAt = Date.now() + 30000, generatorProvider = "", onAttempt?: (provider: string, model: string) => void, onRawExpression?: (expression: string, reportedAnswer?: string) => void): Promise<{ answer: string; reportedAnswer: string; evaluatedValue: number; expression: string; provider: string; model: string; baseProof?: BaseSystemProof } | null> {
  if (!apiKey) throw new Error("Independent verifier API key is missing; fail-closed.");
  const ai = new GoogleGenAI({ apiKey });
  const isBaseSystemQuestion = /\bbase\b|\bradix\b|\bpositional numeral\b|\bbase-[0-9]+\b|\(\s*[0-9a-z]+\s*\)\s*_\s*\d+/i.test(question);
  const prompt = `Independently solve this CAT Quant question using question text only; ignore supplied answers and working. Check consistency, uniqueness, integer/count constraints, and every stated-base digit (0..base-1). Return valid=false for contradiction, ambiguity, impossibility or non-uniqueness. Never assume missing values.
Write ONLY pure base-10 arithmetic using digits and + - * / ** (). NEVER write JavaScript, parseInt(), Math.pow(), arrows (->), or variable names.
For AVERAGES: solve freely from the complete question. No prescribed ledger, labels, or explanation format is required. For weighted/group averages, use total = group size × group average and combined total = combined size × combined average; when group sizes and a combined average are given, solve the missing group average from that equation and do not mark a uniquely determined integer result invalid. Example: Group A has 12 students averaging 70; 20 students together average 68; Group B has 8 students, so its average is (20×68 − 12×70)/8 = 65 and the question is valid. Still return valid=false when an explicit integer constraint is contradicted by a fractional result (for example, 10.25 is not an integer). Return a safe deterministic arithmetic expression that independently computes the exact requested answer; the expression result must match answer exactly.
For BASE SYSTEMS: independently verify every literal digit against its stated base, solve all constraints, and establish that exactly one valid solution exists. Return expression as a safe arithmetic calculation of the exact requested answer. A supplemental baseProof may be returned, but no custom proof JSON fields are mandatory when deterministic calculation and independent uniqueness/digit checks establish the result. Never accept invalid digits, wrong conversions, or multiple solutions.
For other topics (excluding Averages and Base Systems), expression must be a fresh pure arithmetic expression computing the exact answer and use at least two distinct grounded question values. JSON only. Shape: {"valid":true,"answer":"exact numeric answer","expression":"safe arithmetic expression computing the exact answer","reason":"brief"}
Question: ${question}`
  let response: any = null;
  const failures: string[] = [];
  const invalidReasons: string[] = [];
  let responseMeta = { provider: "", model: "" };
  const tryOpenRouter = async () => {
    const openRouterKey = (process.env.OPENROUTER_API_KEY || "").split(",").map(value => value.trim()).find(Boolean);
    if (!openRouterKey || response || Date.now() >= deadlineAt - 1000) return;
    onAttempt?.("OpenRouter", "openai/gpt-oss-120b");
    try {
      const fallback = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + openRouterKey, "HTTP-Referer": "https://cat-ai-lab.vercel.app", "X-Title": "CAT AI LAB Quant Verifier" },
        body: JSON.stringify({ model: "openai/gpt-oss-120b", provider: { require_parameters: true }, response_format: { type: "json_object" }, reasoning: { effort: "low" }, messages: [{ role: "system", content: "You are an independent CAT Quant verifier. Use only the question text. Return strict JSON with valid, answer, expression, reason. Do not invent values." }, { role: "user", content: prompt }], temperature: 0, max_tokens: getVerifierTokenBudget("OpenRouter") }),
        signal: AbortSignal.timeout(Math.max(1000, Math.min(7000, deadlineAt - Date.now()))),
      });
      if (!fallback.ok) throw new Error("OpenRouter verifier HTTP " + fallback.status + ": " + (await fallback.text()).slice(0, 500));
      const payload = await fallback.json();
      const content = payload?.choices?.[0]?.message?.content;
      if (!isCompleteJsonObject(content)) throw new Error("OpenRouter verifier returned empty, reasoning-only, or truncated JSON content.");
      const parsed = parseVerifierJson(content);
      if (parsed?.valid !== true) { const reason = String(parsed?.reason || "no reason"); invalidReasons.push(reason); failures.push("OpenRouter verifier marked invalid: " + reason); return; }
      response = { text: JSON.stringify(parsed) };
      responseMeta = { provider: "OpenRouter", model: payload?.model || "openai/gpt-oss-120b" };
    } catch (error) {
      failures.push("OpenRouter fallback: " + (error instanceof Error ? error.message : String(error)));
    }
  };
  const generatorIsGroq = /^Groq\b/i.test(generatorProvider);
  const preferGroqVerifier = !generatorIsGroq;
  const tryGemini = async () => {
    for (const model of ["gemini-3.5-flash-lite"]) { onAttempt?.("Gemini", model);
      try {
        const generated = await withTimeout(runPacedGeminiRequest(model, apiKey, () => ai.models.generateContent({
          model, contents: prompt, config: { responseMimeType: "application/json", temperature: 0 },
        })), Math.max(1000, Math.min(7000, deadlineAt - Date.now())));
        if (!generated.text) throw new Error("Gemini verifier returned empty content.");
        const parsed = parseVerifierJson(generated.text);
        if (parsed?.valid !== true) { const reason = String(parsed?.reason || "no reason"); invalidReasons.push(reason); failures.push(model + " verifier marked invalid: " + reason); return; }
        response = { text: JSON.stringify(parsed) };
        responseMeta = { provider: "Gemini", model };
        return;
      } catch (error) {
        failures.push(model + ": " + (error instanceof Error ? error.message : String(error)));
      }
    }
  };
  if (!preferGroqVerifier) await tryGemini();
  // Groq generation and verification use the same TPM bucket; try Gemini and OpenRouter before Groq.
  if (!response && generatorIsGroq) await tryOpenRouter();
  if (!response) {
    const groqKey = (process.env.GROQ_API_KEY || "").split(",").map(value => value.trim()).find(Boolean);
    if (groqKey) {
      for (const model of getGroqVerifierFallbackModels()) {
        if (response || Date.now() >= deadlineAt - 1000) break;
        onAttempt?.("Groq", model);
        if (providerCooldownRemaining("Groq", model) > 0) { failures.push("Groq " + model + ": circuit-open"); continue; }
        try {
          const fallback = await fetch("https://api.groq.com/openai/v1/chat/completions", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: "Bearer " + groqKey },
            body: JSON.stringify({ model, messages: [{ role: "system", content: "Independently verify CAT Quant. Use only the question text. Return JSON with valid, answer, expression, reason. Do not emit reasoning outside JSON." }, { role: "user", content: prompt }], response_format: { type: "json_object" }, temperature: 0, reasoning_effort: "low", max_completion_tokens: getVerifierTokenBudget("Groq") }),
            signal: AbortSignal.timeout(Math.max(1000, Math.min(7000, deadlineAt - Date.now()))),
          });
          if (!fallback.ok) {
            const retry = parseRetryAfterMs(fallback.headers);
            if (fallback.status === 429) openProviderCircuit("Groq", model, retry > 15000 ? 30000 : Math.max(5000, retry));
            throw new Error("Groq verifier " + model + " HTTP " + fallback.status + " retry-after-ms=" + retry);
          }
          const payload = await fallback.json();
          const content = payload?.choices?.[0]?.message?.content;
          if (!isCompleteJsonObject(content)) throw new Error("Groq verifier returned empty, reasoning-only, or truncated JSON content.");
          const parsed = parseVerifierJson(content);
          if (parsed?.valid !== true) { const reason = String(parsed?.reason || "no reason"); invalidReasons.push(reason); failures.push("Groq verifier " + model + " marked invalid: " + reason); continue; }
          response = { text: JSON.stringify(parsed) };
          responseMeta = { provider: "Groq", model: payload?.model || model };
        } catch (error) {
          failures.push("Groq verifier " + model + ": " + (error instanceof Error ? error.message : String(error)));
        }
      }
    }
  }
  if (!response && preferGroqVerifier) await tryGemini();
  if (!response && !generatorIsGroq) await tryOpenRouter();
  if (!response && invalidReasons.length) throw new Error("VERIFIER_MATH_REJECTED: " + invalidReasons[0]);
  if (!response) throw new Error("All independent verifier models/providers failed: " + failures.join(" | "));
  if (!response.text) throw new Error("Independent verifier returned an empty response.");
  let parsed: any;
  try { parsed = parseVerifierJson(response.text); }
  catch { throw new Error("Independent verifier returned invalid JSON."); }
  const capturedExpression = typeof parsed?.expression === "string" ? parsed.expression : typeof parsed?.baseProof?.answerExpression === "string" ? parsed.baseProof.answerExpression : "";
  if (capturedExpression) onRawExpression?.(capturedExpression, String(parsed?.answer ?? ""));
  if (parsed?.valid !== true) { const reason = String(parsed?.reason || "Independent verifier marked the question invalid."); throw new Error((/ambiguous|underdetermined|not uniquely|non-unique|multiple solutions/i.test(reason) ? "VERIFIER_AMBIGUOUS_REJECTED: " : "VERIFIER_MATH_REJECTED: ") + reason); }
  let baseProof: BaseSystemProof | undefined;
  let finalExpression = typeof parsed.expression === "string" ? parsed.expression : "";
  if (isBaseSystemQuestion) {
    if (parsed.baseProof && typeof parsed.baseProof === "object") {
      baseProof = parsed.baseProof as BaseSystemProof;
      finalExpression = baseProof.answerExpression;
    } else {
      if (typeof parsed.expression !== "string") throw new Error("VERIFIER_EXPRESSION_PARSE_FAILED: Base Systems verifier omitted its deterministic answer calculation.");
      finalExpression = parsed.expression;
      const fake = rejectFakeExpression(question, finalExpression, evaluateSafeArithmetic);
      if (fake) throw new Error("VERIFIER_MATH_REJECTED: " + fake);
    }
  } else {
    if (typeof parsed.expression !== "string") throw new Error("VERIFIER_EXPRESSION_PARSE_FAILED: Verifier JSON omitted grounded expression.");
    try { finalExpression = extractSafeVerifierExpression(parsed.expression); }
    catch (error) { throw new Error("VERIFIER_EXPRESSION_PARSE_FAILED: " + (error instanceof Error ? error.message : String(error))); }
    const fake = rejectFakeExpression(question, finalExpression, evaluateSafeArithmetic);
    if (fake) throw new Error("VERIFIER_MATH_REJECTED: " + fake);
  }
  onRawExpression?.(finalExpression, String(parsed.answer ?? ""));
  let resolved: { answer: string; reportedAnswer: string; evaluatedValue: number };
  try { resolved = resolveVerifierExpression(finalExpression, parsed.answer); }
  catch (error) { throw new Error("VERIFIER_EXPRESSION_PARSE_FAILED: Fresh verifier expression is unsafe: " + (error instanceof Error ? error.message : String(error))); }
  // The safe deterministic expression is authoritative. The verifier model's
  // prose/answer field is retained for diagnostics but cannot override it.
  if (baseProof) {
    const proof = verifyBaseSystemProof(baseProof, resolved.answer);
    if (!proof.valid) throw new Error("VERIFIER_MATH_REJECTED: " + proof.reason);
  }
  return { ...resolved, expression: finalExpression, ...(baseProof ? { baseProof } : {}), ...responseMeta };
}

export { getGroqVerifierFallbackModels } from "./quantVerifierModels";

export type VerificationStatus = "verified" | "math_rejected" | "infra_failed" | "expression_parse_failed" | "ambiguous_rejected";
export async function verifyGeneratedQuestion(q: QuantVerificationQuestion, apiKey: string, deadlineAt = Date.now() + 30000, generatorProvider = "", onAttempt?: (provider: string, model: string) => void, onRawExpression?: (expression: string, reportedAnswer?: string) => void): Promise<{ status: VerificationStatus; verified: boolean; reason: string; provider?: string | null; model?: string | null; expression?: string; evaluatedValue?: number; reportedAnswer?: string }> {
  const isBaseSystemQuestion = /\bbase\b|\bradix\b|\bpositional numeral\b|\bbase-[0-9]+\b|\(\s*[0-9a-z]+\s*\)\s*_\s*\d+/i.test(q.question);
  if (!isBaseSystemQuestion) {
    const expected = numeric(q.verification.expected);
    if (!expected || !pythonCheckSafe(q.verification.expression, expected.primary)) {
      let parseFailed = false; try { evaluateSafeArithmetic(q.verification.expression); } catch { parseFailed = true; }
      return { status: parseFailed ? "expression_parse_failed" : "math_rejected", verified: false, reason: "Generator expression check failed." };
    }
    const fake = rejectFakeExpression(q.question, q.verification.expression, evaluateSafeArithmetic);
    if (fake) return { status: "math_rejected", verified: false, reason: fake };
  }

  let independent: { answer: string; reportedAnswer: string; evaluatedValue: number; expression: string; provider: string; model: string; baseProof?: BaseSystemProof } | null;
  try { independent = await independentSolve(q.question, apiKey, deadlineAt, generatorProvider, onAttempt, onRawExpression); }
  catch (error) {
    const reason = error instanceof Error ? error.message : "Independent verifier infrastructure failed.";
    if (reason.startsWith("VERIFIER_EXPRESSION_PARSE_FAILED:")) return { status: "expression_parse_failed", verified: false, reason };
    if (reason.startsWith("VERIFIER_AMBIGUOUS_REJECTED:")) return { status: "ambiguous_rejected", verified: false, reason };
    if (reason.startsWith("VERIFIER_MATH_REJECTED:")) return { status: "math_rejected", verified: false, reason };
    return { status: "infra_failed", verified: false, reason };
  }
  if (!independent) return { status: "math_rejected", verified: false, reason: "Independent verifier rejected the question or returned an invalid fresh calculation." };

  const solved = numeric(independent.answer);
  if (!solved) return { status: "math_rejected", verified: false, reason: "Independent answer is not numeric." };
  if (q.questionType === "TITA") {
    if (!/^-?\d+$/.test(q.titaAnswer.trim()) || !Number.isSafeInteger(Number(q.titaAnswer))) {
      return { status: "math_rejected", verified: false, reason: "TITA answer must be a safe integer." };
    }
    if (!questionAnswersEquivalent(q.question, Number(solved.primary), Number(numeric(q.titaAnswer)?.primary))) return { status: "math_rejected", verified: false, reason: "Deterministic verifier expression result does not match TITA.", expression: independent.expression, evaluatedValue: independent.evaluatedValue, reportedAnswer: independent.reportedAnswer, provider: independent.provider, model: independent.model };
    return { status: "verified", verified: true, reason: "Fresh independent deterministic expression + checks passed.", expression: independent.expression, evaluatedValue: independent.evaluatedValue, reportedAnswer: independent.reportedAnswer, provider: independent.provider, model: independent.model };
  }
  const proposed = numeric(q.options[q.correctAnswer]);
  if (!proposed) return { status: "math_rejected", verified: false, reason: "Correct MCQ option is not numeric." };
  const matches = (Object.values(q.options) as string[]).filter(option => {
    const value = numeric(option);
    return !!value && (questionAnswersEquivalent(q.question, Number(solved.primary), Number(value.primary)) || (!!value.alternate && questionAnswersEquivalent(q.question, Number(solved.primary), Number(value.alternate))));
  });
  if (matches.length !== 1 || (!questionAnswersEquivalent(q.question, Number(solved.primary), Number(proposed.primary)) && !(!!proposed.alternate && questionAnswersEquivalent(q.question, Number(solved.primary), Number(proposed.alternate))))) {
    return { status: "math_rejected", verified: false, reason: "Deterministic verifier expression result does not match exactly one correct MCQ option.", expression: independent.expression, evaluatedValue: independent.evaluatedValue, reportedAnswer: independent.reportedAnswer, provider: independent.provider, model: independent.model };
  }
  return { status: "verified", verified: true, reason: "Fresh independent deterministic expression + unique MCQ match passed.", expression: independent.expression, evaluatedValue: independent.evaluatedValue, reportedAnswer: independent.reportedAnswer, provider: independent.provider, model: independent.model };
}

function pythonCheckSafe(expression: string, expected: string): boolean {
  return verifyArithmeticPair(expression, expected);
}

export async function verifyGeneratedBatch<T extends QuantVerificationQuestion>(questions: T[], apiKey: string, concurrency = 2): Promise<Array<{ question: T; result: { status: VerificationStatus; verified: boolean; reason: string } }>> {
  const output: Array<{ question: T; result: { status: VerificationStatus; verified: boolean; reason: string } }> = [];
  let cursor = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(2, concurrency, questions.length)) }, async () => {
    while (true) {
      const index = cursor++;
      if (index >= questions.length) return;
      const question = questions[index];
      try { output[index] = { question, result: await verifyGeneratedQuestion(question, apiKey) }; }
      catch (error) { output[index] = { question, result: { status: "infra_failed", verified: false, reason: error instanceof Error ? error.message : "Verification infrastructure failed." } }; }
    }
  });
  await Promise.all(workers);
  return output;
}
