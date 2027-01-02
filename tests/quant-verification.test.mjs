import test from "node:test";
import assert from "node:assert/strict";
import { evaluateSafeArithmetic, verifyArithmeticPair } from "../lib/quantIndependentVerifier.ts";
import { getGeminiQuotaCooldownMs, parseRetryAfterMs, providerCooldownForFailure, openProviderCircuit, providerCooldownRemaining } from "../lib/quantAiRateLimiter.ts";

test("safe evaluator supports arithmetic and modulo", () => {
  assert.equal(evaluateSafeArithmetic("17 % 5"), 2);
  assert.equal(evaluateSafeArithmetic("2 ** 5"), 32);
});
test("safe evaluator supports approved math functions", () => {
  assert.equal(evaluateSafeArithmetic("sqrt(81)"), 9);
  assert.equal(evaluateSafeArithmetic("abs(-7)"), 7);
  assert.equal(evaluateSafeArithmetic("log(1)"), 0);
  assert.equal(evaluateSafeArithmetic("log10(1000)"), 3);
  assert.equal(evaluateSafeArithmetic("floor(4.9)"), 4);
  assert.equal(evaluateSafeArithmetic("ceil(4.1)"), 5);
});
test("safe evaluator rejects unsafe syntax and invalid domains", () => {
  assert.throws(() => evaluateSafeArithmetic("process.exit()"));
  assert.throws(() => evaluateSafeArithmetic("sqrt(-1)"));
  assert.throws(() => evaluateSafeArithmetic("5 / 0"));
});
test("pair verifier compares evaluated values", () => {
  assert.equal(verifyArithmeticPair("sqrt(144) + 2", "14"), true);
  assert.equal(verifyArithmeticPair("sqrt(144)", "13"), false);
});

test("opens long cooldown for Gemini daily quota and retry delays over 60 seconds",()=>{
 assert.equal(getGeminiQuotaCooldownMs(new Error("GenerateRequestsPerDay limit exceeded")),24*60*60*1000);
 assert.equal(getGeminiQuotaCooldownMs(new Error('retryDelay: "55002s"')),55002*1000);
 assert.equal(getGeminiQuotaCooldownMs(new Error("retry in 90s")),90000);
 assert.equal(getGeminiQuotaCooldownMs(new Error("retry in 20s")),0);
});

test("evaluates expanded Base Systems positional polynomial with exponent operator",()=>{
 assert.equal(evaluateSafeArithmetic("3 * 8 ** 2 + 4 * 8 + 5"), 229);
 assert.equal(verifyArithmeticPair("3 * 8 ** 2 + 4 * 8 + 5", "229"), true);
});

test("parses Groq Retry-After seconds and opens provider-specific cooldowns", () => {
  const headers = new Headers({ "retry-after": "12" });
  assert.equal(parseRetryAfterMs(headers), 12000);
  assert.equal(providerCooldownForFailure("Groq", 429, 12000), 12000);
  assert.equal(providerCooldownForFailure("Groq", 429, 45000), 45000);
  assert.equal(providerCooldownForFailure("Gemini", 503), 20000);
  assert.equal(providerCooldownForFailure("OpenRouter", 0), 15000);
  openProviderCircuit("Groq", "openai/gpt-oss-120b", 5000);
  assert.ok(providerCooldownRemaining("Groq", "openai/gpt-oss-120b") > 0);
  assert.equal(providerCooldownRemaining("Groq", "llama-3.3-70b-versatile"), 0);
});
test("parses HTTP-date Retry-After without inventing a delay", () => {
  const now = Date.now();
  const headers = new Headers({ "retry-after": new Date(now + 8000).toUTCString() });
  assert.ok(parseRetryAfterMs(headers, now) > 0);
  assert.equal(parseRetryAfterMs(new Headers()), 0);
});

test("verifier distinguishes a deterministic math rejection from provider infrastructure", async () => {
  const { verifyGeneratedQuestion } = await import("../lib/quantVerificationPipeline.ts");
  const q = { question:"The value is 2 plus 3. Find the result.", questionType:"TITA", options:{A:"1",B:"2",C:"3",D:"4"}, correctAnswer:"A", titaAnswer:"5", explanation:"2 plus 3 equals 5.", verification:{expression:"2 + 3",expected:"6"} };
  const result = await verifyGeneratedQuestion(q, "");
  assert.equal(result.status, "math_rejected");
  assert.equal(result.verified, false);
});

test("Groq verifier fallback tries 120B before the 70B fallback", async () => {
  const { getGroqVerifierFallbackModels } = await import("../lib/quantVerificationPipeline.ts");
  assert.deepEqual(getGroqVerifierFallbackModels(), ["openai/gpt-oss-120b", "llama-3.3-70b-versatile"]);
});
