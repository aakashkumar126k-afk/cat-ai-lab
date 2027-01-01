import test from "node:test";
import assert from "node:assert/strict";
import {
  selectRcSourcePassage,
} from "../lib/rcSourcePassage.ts";
import {
  getRcAnswerDistribution,
  makeExplanationShuffleSafe,
  recoverExactEvidenceQuote,
  validateRcTestResponse,
} from "../lib/rcTestVerifier.ts";
import { rebalanceRcAnswerOptions } from "../lib/rcAnswerBalancer.ts";
import { pickMixedUnseenEssays } from "../lib/varcSources.ts";
import { formatRcMockForClipboard } from "../lib/rcMockClipboard.ts";

const evidence = "The radio transformed how writers imagined the future of literature";
const firstParagraph = Array.from(
  { length: 11 },
  () => "The radio transformed how writers imagined the future of literature, while writers tested new forms and challenged inherited conventions."
).join(" ");
const secondParagraph = Array.from(
  { length: 11 },
  () => "A careful reading connects the author's evidence with the argument's limits, qualifications and broader implications for literary culture."
).join(" ");
const sourceText = firstParagraph + "\n\n" + secondParagraph;
const essayIds = ["essay-one", "essay-two", "essay-three", "essay-four"];
const questionTypes = ["main_idea", "inference", "critical_reasoning", "tone_or_detail"];

function makeFixture() {
  return {
    passages: essayIds.map((essayId, passageIndex) => ({
      essayId,
      title: "Test article " + passageIndex,
      category: "Literature & Culture",
      text: sourceText,
      questions: questionTypes.map((questionType, questionIndex) => ({
        questionType,
        question: "What does the passage imply in test item " + passageIndex + "-" + questionIndex + "?",
        options: {
          A: "The correct source-grounded interpretation " + passageIndex + "-" + questionIndex,
          B: "A plausible but narrower interpretation " + passageIndex + "-" + questionIndex,
          C: "An unsupported interpretation " + passageIndex + "-" + questionIndex,
          D: "A contradiction of the passage " + passageIndex + "-" + questionIndex,
        },
        correctAnswer: "A",
        evidence,
        explanation: "The passage supports this interpretation because it connects the stated evidence with the author's qualified conclusion.",
        qualityAudit: {
          reasoningPath: "Connect the stated evidence to the qualification in the concluding claim before choosing the narrowest supported inference.",
          closestDistractorText: "A plausible but narrower interpretation " + passageIndex + "-" + questionIndex,
          whyClosestDistractorFails: "It captures one premise but omits the limiting qualification, so it overstates the conclusion.",
          whyCorrectAnswerWins: "It preserves both the evidence and the qualification and follows the full reasoning.",
        },
      })),
    })),
  };
}

test("rewrites option-letter explanations to option text before shuffling", () => {
  const question = {
    explanation: "Option B is best because the answer is B, not option A.",
    options: {
      A: "An unsupported broad claim",
      B: "A qualified interpretation supported by the passage",
      C: "An unrelated conclusion",
      D: "A reversal of the author's position",
    },
  };
  const safe = makeExplanationShuffleSafe(question);
  assert.equal(
    safe.explanation,
    "the statement “A qualified interpretation supported by the passage” is best because the statement “A qualified interpretation supported by the passage”, not the statement “An unsupported broad claim”."
  );
  assert.doesNotMatch(safe.explanation, /\bthe the\b/i);
  assert.doesNotMatch(safe.explanation, /\b(?:option|choice)\s+[ABCD]\b|\banswer\s*(?:is|:)\s*[ABCD]\b/i);
});

test("recovers only contiguous verbatim evidence from the source passage", () => {
  const source = "The radio transformed how writers imagined the future of literature, while writers tested new forms and challenged inherited conventions.";
  const paraphrased = "writers imagined the future of literature and tested new forms";
  const recovered = recoverExactEvidenceQuote(source, paraphrased);
  assert.equal(recovered, "writers imagined the future of literature,");
  assert.ok(source.includes(recovered));

  const unrelated = recoverExactEvidenceQuote(source, "economic policies changed the global market entirely");
  assert.equal(unrelated, null);

  const longExact = "The radio transformed how writers imagined the future of literature, while writers tested new forms and challenged inherited conventions.";
  const clipped = recoverExactEvidenceQuote(source, longExact);
  assert.ok(clipped);
  assert.ok(clipped.split(/\s+/).length <= 24);
  assert.ok(source.includes(clipped));

  const punctuationHeavy = "An argument begins here — the author carefully qualifies the claim, and the evidence supports a narrower conclusion."; 
  const recoveredAcrossDash = recoverExactEvidenceQuote(punctuationHeavy, "the author carefully qualifies the claim and the evidence supports a narrower conclusion");
  assert.ok(recoveredAcrossDash);
  assert.ok(punctuationHeavy.includes(recoveredAcrossDash));
});

test("selects a complete source passage from the actual article opening without artificial truncation", () => {
  const selected = selectRcSourcePassage(sourceText);
  assert.ok(selected);
  const words = selected.trim().split(/\s+/).filter(Boolean).length;
  assert.ok(words >= 250 && words <= 900, "selected " + words + " words");
  assert.ok(sourceText.replace(/\s+/g, " ").startsWith(selected.replace(/\s+/g, " ")));
});


test("preserves the complete source article when it exceeds 900 words", () => {
  const longSource = [sourceText, secondParagraph, secondParagraph, secondParagraph, secondParagraph].join("\n\n");
  const selected = selectRcSourcePassage(longSource, 250);
  assert.ok(selected);
  assert.ok(selected.trim().split(/\s+/).length > 900);
  assert.equal(selected, longSource);
});

test("rejects dependent openings rather than starting mid-argument", () => {
  const cases = [
    "And yet, the archive tells a different story about the tradition.\n\n" + sourceText,
    "Whatever their motives, researchers have documented the effect.\n\n" + sourceText,
    "An important further concept is that of a condition.\n\n" + sourceText,
  ];
  for (const value of cases) assert.equal(selectRcSourcePassage(value), null);
});

test("rejects source material that is too short for a coherent RC passage", () => {
  assert.equal(selectRcSourcePassage("A complete but short article begins here.\n\n" + "This sentence adds context. ".repeat(20)), null);
});

test("balances sixteen all-A answers while preserving each correct option text", () => {
  const fixture = makeFixture();
  assert.deepEqual(validateRcTestResponse(fixture, essayIds), []);

  for (let run = 0; run < 50; run += 1) {
    const balanced = rebalanceRcAnswerOptions(fixture);
    assert.deepEqual(validateRcTestResponse(balanced, essayIds, true), []);
    assert.deepEqual(getRcAnswerDistribution(balanced), { A: 4, B: 4, C: 4, D: 4 });

    for (let passageIndex = 0; passageIndex < 4; passageIndex += 1) {
      const passageDistribution = { A: 0, B: 0, C: 0, D: 0 };
      for (const question of balanced.passages[passageIndex].questions) {
        passageDistribution[question.correctAnswer] += 1;
      }
      assert.deepEqual(passageDistribution, { A: 1, B: 1, C: 1, D: 1 });
      for (let questionIndex = 0; questionIndex < 4; questionIndex += 1) {
        const original = fixture.passages[passageIndex].questions[questionIndex];
        const reordered = balanced.passages[passageIndex].questions[questionIndex];
        assert.equal(
          reordered.options[reordered.correctAnswer],
          original.options[original.correctAnswer],
          "correct answer text must remain mapped to the new answer key"
        );
        assert.equal(new Set(Object.values(reordered.options)).size, 4);
      }
    }
  }
});

test("rejects missing evidence, repeated question types and letter-dependent explanations", () => {
  const badEvidence = makeFixture();
  badEvidence.passages[0].questions[0].evidence = "This quotation is not present in the source passage.";
  assert.ok(validateRcTestResponse(badEvidence, essayIds).some((error) => error.includes("exact quotation")));

  const badType = makeFixture();
  badType.passages[0].questions[2].questionType = "inference";
  assert.ok(validateRcTestResponse(badType, essayIds).some((error) => error.includes("required question order")));

  const badExplanation = makeFixture();
  badExplanation.passages[0].questions[0].explanation = "Option A is correct because of the text.";
  assert.ok(validateRcTestResponse(badExplanation, essayIds).some((error) => error.includes("option letter")));
});


test("rejects a closest-distractor audit that does not match a wrong option", () => {
  const invalid = makeFixture();
  invalid.passages[0].questions[0].qualityAudit.closestDistractorText = "B";
  assert.ok(validateRcTestResponse(invalid, essayIds).some((error) => error.includes("must exactly match")));
});

test("rejects superficial question-quality audits", () => {
  const missingAudit = makeFixture();
  delete missingAudit.passages[0].questions[0].qualityAudit;
  assert.ok(validateRcTestResponse(missingAudit, essayIds).some((error) => error.includes("independent difficulty")));

  const shallowAudit = makeFixture();
  shallowAudit.passages[0].questions[0].qualityAudit.reasoningPath = "The answer follows.";
  shallowAudit.passages[0].questions[0].qualityAudit.whyClosestDistractorFails = "It is wrong.";
  assert.ok(validateRcTestResponse(shallowAudit, essayIds).some((error) => error.includes("too superficial")));
});

test("rejects a correct-answer audit that is too short", () => {
  const invalid = makeFixture();
  invalid.passages[0].questions[0].qualityAudit.whyCorrectAnswerWins = "Because this is supported.";
  assert.ok(
    validateRcTestResponse(invalid, essayIds).some((error) =>
      error.includes("correct-answer justification 10 words")
    )
  );
});

test("copies every RC passage and question without exposing the answer key", () => {
  const passages = Array.from({ length: 4 }, (_, passageIndex) => ({
    title: "Passage title " + (passageIndex + 1),
    category: "Literature & Culture",
    text: "Complete source passage text " + (passageIndex + 1),
    questions: Array.from({ length: 4 }, (_, questionIndex) => ({
      question: "Question " + (passageIndex * 4 + questionIndex + 1),
      options: {
        A: "Option A text",
        B: "Option B text",
        C: "Option C text",
        D: "Option D text",
      },
      correctAnswer: "A",
      explanation: "Private answer explanation",
    })),
  }));

  const copied = formatRcMockForClipboard(passages, { 0: "B", 15: "D" });
  assert.match(copied, /PASSAGE 1 OF 4/);
  assert.match(copied, /PASSAGE 4 OF 4/);
  assert.match(copied, /QUESTION 1 OF 16/);
  assert.match(copied, /QUESTION 16 OF 16/);
  assert.match(copied, /\(A\) Option A text/);
  assert.match(copied, /\(D\) Option D text/);
  assert.match(copied, /Your response: \(B\)/);
  assert.match(copied, /Your response: \(D\)/);
  assert.doesNotMatch(copied, /Private answer explanation/);
  assert.doesNotMatch(copied, /correctAnswer/);
});


test("server feed ledger expires served articles after the rolling 48-hour window", async () => {
  const { getRecentlyServedIds, VARC_SERVED_ROTATION_WINDOW_MS } = await import("../lib/varcServedLedger.ts");
  const now = Date.parse("2026-12-31T12:00:00.000Z");
  const ids = ["fresh", "old", "missing", "malformed", "future"];
  const records = [
    JSON.stringify({ servedAt: new Date(now - 2 * 60 * 60 * 1000).toISOString() }),
    JSON.stringify({ servedAt: new Date(now - VARC_SERVED_ROTATION_WINDOW_MS - 1).toISOString() }),
    null,
    "{not-json",
    JSON.stringify({ servedAt: new Date(now + 60_000).toISOString() }),
  ];
  assert.deepEqual([...getRecentlyServedIds(ids, records, now)], ["fresh"]);
});


test("rejects BBC Audio and Front Row programme listings as non-article sources", async () => {
  const { verifyCatEssay } = await import("../lib/catEssayVerifier.ts");
  const result = verifyCatEssay({
    id: "bbc-audio-front-row",
    title: "BBC Audio | Front Row | Mad Musicals, Eric Whitacre and the Women's Prize",
    source: "BBC",
    url: "https://www.bbc.co.uk/programmes/example",
    excerpt: sourceText,
    provenance: "publisher_article",
  });
  assert.equal(result.passed, false);
  assert.ok(result.reasons.some((reason) => reason.includes("Listicle/roundup/digest title")));
});

test("Stanford entry extraction preserves the preamble before the numbered article body", async () => {
  const { combineStanfordEntrySections } = await import("../lib/varcSourceAdapters.ts");
  const result = combineStanfordEntrySections("Opening overview.", "1. Main argument.");
  assert.equal(result, "Opening overview.\n\n1. Main argument.");
});

test("Marginalian RSS article extraction removes the donation and newsletter footer", async () => {
  const { cleanMarginalianFeedBody } = await import("../lib/varcSourceAdapters.ts");
  const result = cleanMarginalianFeedBody([
    "The essay begins with an argument.",
    "The author develops the argument carefully.",
    "The essay concludes with a complete final thought.",
    "Card from the archive. donating = loving. For seventeen years, I have been spending hundreds of hours.",
    "Newsletter. The Marginalian has a free weekly newsletter.",
  ].join("\n\n"));
  assert.equal(result, [
    "The essay begins with an argument.",
    "The author develops the argument carefully.",
    "The essay concludes with a complete final thought.",
  ].join("\n\n"));
});

test("prioritizes six distinct publications before considering any repeat source", () => {
  const candidates = [
    ...Array.from({ length: 3 }, (_, index) => ({ id: "aeon-" + index, source: "Aeon", title: "Aeon essay " + index })),
    ...Array.from({ length: 3 }, (_, index) => ({ id: "psyche-" + index, source: "Psyche", title: "Psyche essay " + index })),
    ...["The Conversation", "Quanta Magazine", "JSTOR Daily", "BBC Future"].map((source, index) => ({
      id: "source-" + index, source, title: source + " essay",
    })),
  ];
  const picked = pickMixedUnseenEssays(candidates, new Set(), 6);
  assert.equal(picked.length, 6);
  assert.equal(new Set(picked.map((item) => item.source.trim().toLowerCase())).size, 6);
});
