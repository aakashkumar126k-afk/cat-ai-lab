import test from "node:test";
import assert from "node:assert/strict";
import { evaluateSafeArithmetic, verifyArithmeticPair } from "../lib/quantIndependentVerifier.ts";
import { rejectFakeExpression } from "../lib/quantExpressionGrounding.ts";
import { getGroqVerifierFallbackModels } from "../lib/quantVerifierModels.ts";
import { verifyBaseSystemProof } from "../lib/quantBaseSystemProof.ts";
import { getProviderAttemptBudgetMs, isCompleteJsonObject, extractTextContent, incrementVerifierDiagnostic, recordVerifierAttempt } from "../lib/quantProviderRuntime.ts";

test("safe evaluator supports arithmetic and modulo", () => {
  assert.equal(evaluateSafeArithmetic("17 % 5"), 2);
  assert.equal(evaluateSafeArithmetic("2 ** 5"), 32);
});
test("safe evaluator normalizes standard multiplication, minus and division symbols", () => {
  assert.equal(evaluateSafeArithmetic("  \`((12 × 52) − (12 × 48) + 3 × 31) ÷ 3\`  "), 47);
  assert.equal(evaluateSafeArithmetic("((15*72) - (14*68 - (70+73+77))) / 4"), 87);
  assert.equal(evaluateSafeArithmetic("((8*90) - 420) / 3"), 100);
  assert.equal(evaluateSafeArithmetic("40*68 + 5*80 − 40*70"), 320);
  assert.equal(evaluateSafeArithmetic("3*215 - 2*230"), 185);
  assert.equal(evaluateSafeArithmetic("2**(3**2)"), 512);
  assert.throws(() => evaluateSafeArithmetic("globalThis.process.exit()"));
});

test("safe evaluator supports the exact nested Averages and Base Systems retest expressions", () => {
  const cases = [
    ["((12*48) - (12*45) + 90)/3", 42],
    ["((20*33) - (16*31))/4", 41],
    ["((12*48) - (12*45) + (4*30))", 156],
    ["2*8**2 + 0*8 + 5", 133],
    ["1*5**2 + 0*5 + 1", 26],
  ];
  for (const [expression, expected] of cases) assert.equal(evaluateSafeArithmetic(expression), expected, expression);
});
test("safe evaluator trims only outer whitespace and harmless backtick fences", () => {
  assert.equal(evaluateSafeArithmetic("  `((12*48)-(12*45)+90)/3`  "), 42);
  assert.throws(() => evaluateSafeArithmetic("12*3 = 36"));
  assert.throws(() => evaluateSafeArithmetic("$12*3$"));
  assert.throws(() => evaluateSafeArithmetic("answer: 36"));
});
test("pure verifier expression contract rejects equals, LaTeX and explanatory text", () => {
  assert.throws(() => evaluateSafeArithmetic("12*3 = 36"));
  assert.throws(() => evaluateSafeArithmetic("$12*3$"));
  assert.throws(() => evaluateSafeArithmetic("answer: 36"));
  assert.equal(evaluateSafeArithmetic("  ((12*48) - (12*45) + 90)/3  "), 42);
  assert.equal(evaluateSafeArithmetic("`2*8**2 + 0*8 + 5`"), 133);
});
test("verifier diagnostic counters classify each failure separately", () => {
  const counters = { verifierInfraFailures: 0, verifierExpressionParseFailures: 0, verifierMathRejections: 0, verifierAmbiguousRejections: 0 };
  incrementVerifierDiagnostic(counters, "infra_failed");
  incrementVerifierDiagnostic(counters, "expression_parse_failed");
  incrementVerifierDiagnostic(counters, "math_rejected");
  incrementVerifierDiagnostic(counters, "ambiguous_rejected");
  incrementVerifierDiagnostic(counters, "verified");
  assert.deepEqual(counters, { verifierInfraFailures: 1, verifierExpressionParseFailures: 1, verifierMathRejections: 1, verifierAmbiguousRejections: 1 });
});
test("verifier provider/model attempts aggregate primary and OpenRouter fallback", () => {
  const providers = new Set(), models = new Set();
  recordVerifierAttempt(providers, models, "Gemini", "gemini-3.5-flash-lite");
  recordVerifierAttempt(providers, models, "OpenRouter", "openai/gpt-oss-120b");
  recordVerifierAttempt(providers, models, "OpenRouter", "openai/gpt-oss-120b");
  assert.deepEqual([...providers], ["Gemini", "OpenRouter"]);
  assert.deepEqual([...models], ["gemini-3.5-flash-lite", "openai/gpt-oss-120b"]);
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

test("Averages verifier grounding accepts the three mathematically grounded retest calculations", () => {
  const cases = [
    ["A class has 24 students with an average score of 78. Three students leave with average 70. Five join and the final average is 82. Find the new students average.", "((26*82)-(24*78-3*70))/5", 94],
    ["A team played four matches. First two average 45, third score 60, and overall average 50. Find fourth score.", "4*50-(2*45+60)", 50],
    ["Group A has 12 workers averaging 30 units. Group B workers average 45 units. Combined average is 36. Find number in Group B.", "(12*36-12*30)/(45-36)", 8]
  ];
  for (const [question, expression, expected] of cases) {
    assert.equal(rejectFakeExpression(question, expression, evaluateSafeArithmetic), null);
    assert.equal(evaluateSafeArithmetic(expression), expected);
  }
});

test("genuine wrong Averages results remain rejected by deterministic arithmetic", () => {
  assert.equal(verifyArithmeticPair("-640", "60"), false);
  assert.equal(verifyArithmeticPair("(20*(112/4+2)+112+88)/25", "40"), false);
});

test("Averages retest false-rejection cases have correct final-state arithmetic", () => {
  const cases = [
    ["((19*78)-(15*74))/4", "93"],
    ["((18*36)-(14*38))/4", "29"]
  ];
  for (const [expression, answer] of cases) {
    assert.equal(evaluateSafeArithmetic(expression), Number(answer));
    assert.equal(verifyArithmeticPair(expression, answer), true);
  }
});
test("Base Systems retest arithmetic preserves valid answers and rejects wrong conversion output", () => {
  assert.equal(evaluateSafeArithmetic("1*4**2 + 2*4 + 3 + 2*5 + 1"), 38);
  assert.equal(evaluateSafeArithmetic("4*100 + 4*10 + 4"), 444);
  assert.equal(evaluateSafeArithmetic("10 + 1"), 11);
  const conversion = { lhsExpression:"1*5**3+2*5**2+3*5+4", rhsExpression:"3*7**2+5*7+2", answerExpression:"3*100+5*10+2" };
  assert.equal(verifyBaseSystemProof(conversion,"352").valid,true);
  assert.equal(verifyBaseSystemProof({...conversion,answerExpression:"3*100+6*10+5"},"352").valid,false);
  const baseFive = { lhsExpression:"2*7**2+3*7+5", rhsExpression:"4*5**2+4*5+4", answerExpression:"4*100+4*10+4" };
  assert.equal(verifyBaseSystemProof(baseFive,"444").valid,true);
  const unknownBase = { lhsExpression:"1*11**2+1*11+2", rhsExpression:"3*6**2+4*6+2", answerExpression:"10+1", baseAssignments:{b:11}, digitAssignments:{x:{value:1,base:11}} };
  assert.equal(verifyBaseSystemProof(unknownBase,"11").valid,true);
});

test("Base Systems equality proof verifies both sides and the requested target", () => {
  const cases = [
    { lhsExpression:"1*7+5", rhsExpression:"2*5+2", answerExpression:"12", digitAssignments:{x:{value:5,base:7},y:{value:2,base:5,leading:true}} },
    { lhsExpression:"3*5+1", rhsExpression:"1*4**2", answerExpression:"5", baseAssignments:{b:5} },
    { lhsExpression:"1*7**2+3*7+2", rhsExpression:"2*5**2+4*5+2", answerExpression:"7", baseAssignments:{b:7} },
    { lhsExpression:"3*4+1", rhsExpression:"2*5+3", answerExpression:"3", digitAssignments:{A:{value:3,base:4,leading:true},B:{value:3,base:5}} }
  ];
  const answers = ["12","5","7","3"];
  for (let i=0;i<cases.length;i++) assert.equal(verifyBaseSystemProof(cases[i],answers[i]).valid,true);
});
test("Base Systems proof rejects unequal values, wrong target, invalid digits and zero leading digits", () => {
  assert.equal(verifyBaseSystemProof({lhsExpression:"3*4+1",rhsExpression:"2*5+2",answerExpression:"3",digitAssignments:{A:{value:3,base:4,leading:true},B:{value:3,base:5}}},"3").valid,false);
  assert.equal(verifyBaseSystemProof({lhsExpression:"3*4+1",rhsExpression:"2*5+3",answerExpression:"13",digitAssignments:{A:{value:3,base:4,leading:true},B:{value:3,base:5}}},"3").valid,false);
  assert.equal(verifyBaseSystemProof({lhsExpression:"1*9**2+9*9+0",rhsExpression:"1*6**2+3*6+1",answerExpression:"199",digitAssignments:{a:{value:9,base:9,leading:true}}},"199").valid,false);
  assert.equal(verifyBaseSystemProof({lhsExpression:"1*4+1",rhsExpression:"2*5+3",answerExpression:"1",digitAssignments:{A:{value:0,base:4,leading:true}}},"1").valid,false);
});
