import { GoogleGenAI } from "@google/genai";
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

function rejectFakeExpression(question: string, expression: string): string | null {
  const raw = expression.trim();
  if (!raw || !/[+*/%()-]/.test(raw)) return "Verification expression is a constant or empty.";
  const numericTokens = raw.match(/\d+(?:\.\d+)?/g) ?? [];
  if (numericTokens.length < 3) return "Verification expression is trivial and does not independently demonstrate the calculation.";
  const questionNumbers = new Set((question.match(/\d+(?:\.\d+)?/g) ?? []).map(v => String(Number(v))));\n  for (const match of question.matchAll(/(\\d+(?:\\.\\d+)?)\\s*%/g)) questionNumbers.add(String(Number(match[1]) / 100));
  const grounded = numericTokens.some(v => questionNumbers.has(String(Number(v))));
  if (!grounded) return "Verification expression is not grounded in the question's numerical data.";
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

async function independentSolve(question: string, apiKey: string): Promise<{ answer: string; expression: string } | null> {
  if (!apiKey) throw new Error("Independent verifier API key is missing; fail-closed.");
  const ai = new GoogleGenAI({ apiKey });
  const prompt = [
    "Independently solve this CAT Quant question from scratch.",
    "You must use only the question text. Do not assume any proposed answer, answer option, supplied expression, or explanation exists.",
    "Check every condition for consistency, including integer/count constraints and base-digit validity.",
    "If the question is ambiguous, contradictory, impossible, or has no unique answer, return valid=false.",
    'Return JSON only: {"valid":true,"answer":"exact numeric answer","expression":"fresh arithmetic expression using the question data","reason":"brief"}',
    "The expression must be a genuine multi-step calculation from the question, not a constant, placeholder, or arithmetic using invented numbers.",
    "Question: " + question,
  ].join("\n");
  const response = await withTimeout(
    ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: prompt,
      config: { responseMimeType: "application/json", temperature: 0 },
    }),
    15000,
  );
  if (!response.text) throw new Error("Independent verifier returned an empty response.");
  let parsed: any;
  try { parsed = JSON.parse(response.text); }
  catch { throw new Error("Independent verifier returned invalid JSON."); }
  if (parsed?.valid !== true || typeof parsed.answer !== "string" || typeof parsed.expression !== "string") return null;
  const fake = rejectFakeExpression(question, parsed.expression);
  if (fake) return null;
  const evaluated = evaluateSafeArithmetic(parsed.expression);
  const parsedAnswer = numeric(parsed.answer);
  if (!parsedAnswer || !equalNumeric(String(evaluated), parsedAnswer.primary)) return null;
  return { answer: parsed.answer, expression: parsed.expression };
}

export async function verifyGeneratedQuestion(q: QuantVerificationQuestion, apiKey: string): Promise<{ verified: boolean; reason: string }> {
  const expected = numeric(q.verification.expected);
  if (!expected || !pythonCheckSafe(q.verification.expression, expected.primary)) {
    return { verified: false, reason: "Generator expression check failed." };
  }
  const fake = rejectFakeExpression(q.question, q.verification.expression);
  if (fake) return { verified: false, reason: fake };

  let independent: { answer: string; expression: string } | null;
  try { independent = await independentSolve(q.question, apiKey); }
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
    return { verified: true, reason: "Fresh independent calculation + deterministic checks passed." };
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
  return { verified: true, reason: "Fresh independent calculation + unique MCQ match passed." };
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
