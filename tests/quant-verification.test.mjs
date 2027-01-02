import test from "node:test";
import assert from "node:assert/strict";
import { evaluateSafeArithmetic, verifyArithmeticPair } from "../lib/quantIndependentVerifier.ts";
import { getGroqVerifierFallbackModels } from "../lib/quantVerifierModels.ts";
import { getProviderAttemptBudgetMs, isCompleteJsonObject, extractTextContent } from "../lib/quantProviderRuntime.ts";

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

test("Groq verifier skips the unavailable legacy 70B model", () => {
  assert.deepEqual(getGroqVerifierFallbackModels(), ["openai/gpt-oss-120b"]);
});

test("provider attempt budget is capped and reserves time for later providers", () => {
  assert.equal(getProviderAttemptBudgetMs(100000, 20000, 25000, 10000), 20000);
  assert.equal(getProviderAttemptBudgetMs(40000, 20000, 25000, 20000), 0);
  assert.equal(getProviderAttemptBudgetMs(60000, 20000, 25000, 20000), 15000);
});

test("truncated or reasoning-only JSON is never accepted as complete", () => {
  assert.equal(isCompleteJsonObject("{\"questions\":[{\"question\":\"ok\"}]}"), true);
  assert.equal(isCompleteJsonObject("{\"questions\":[{\"question\":\"cut\""), false);
  assert.equal(isCompleteJsonObject("reasoning only, no JSON"), false);
  assert.equal(isCompleteJsonObject(""), false);
});

test("provider text extraction ignores reasoning-only payloads", () => {
  assert.equal(extractTextContent({ content: null, reasoning: "hidden reasoning" }), "");
  assert.equal(extractTextContent({ content: [{ text: "{\"questions\":[]}" }] }), "{\"questions\":[]}");
});
