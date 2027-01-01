import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  allocateWeightedCounts,
  classifyQuantPillar,
  getQuantChapterLabel,
  QUANT_PILLAR_WEIGHTS,
} from "../lib/quantTaxonomy.ts";

test("uses the actual chapter instead of a conflicting legacy section", () => {
  assert.equal(
    classifyQuantPillar({
      section: "Arithmetic",
      topic: "Logarithms",
      chapter: "Logarithms",
    }),
    "Algebra"
  );
});

test("rejects format-only labels without assigning a non-CAT taxonomy", () => {
  assert.equal(
    classifyQuantPillar({ topic: "Caselets", chapter: "Caselets" }),
    null
  );
  assert.equal(
    classifyQuantPillar({ topic: "Tables & Graphs", chapter: "Tables & Graphs" }),
    null
  );
});

test("uses the underlying concept when the legacy chapter is only a caselet format", () => {
  assert.equal(
    classifyQuantPillar({ chapter: "Caselets", topic: "Probability" }),
    "Modern Mathematics"
  );
});

test("recognizes a chapter when the generator prefixes its pillar", () => {
  assert.equal(
    classifyQuantPillar({ topic: "Arithmetic - Percentages" }),
    "Arithmetic"
  );
});

test("rejects mixed legacy chapters rather than silently assigning them", () => {
  assert.equal(
    classifyQuantPillar({ chapter: "Simplification & Series" }),
    null
  );
});

test("question content overrides incorrect legacy chapter labels", () => {
  assert.equal(
    classifyQuantPillar({ chapter: "Averages", topic: "Averages", questionText: "What is the probability that two balls are red?" }),
    "Modern Mathematics"
  );
  assert.equal(
    getQuantChapterLabel({ chapter: "Functions & Graphs", questionText: "In an arithmetic progression of 25 terms, find the 13th term." }),
    "Progressions & Series (AP, GP, HP)"
  );
  assert.equal(
    getQuantChapterLabel({ chapter: "Tables & Graphs", questionText: "If f(x) + 2f(1 - x) = 6x, find f(2)." }),
    "Functions & Graphs"
  );
  assert.equal(
    getQuantChapterLabel({ chapter: "Functions & Graphs", questionText: "How many integer values satisfy |x - 2| + |x + 3| <= 9?" }),
    "Modulus"
  );
  assert.equal(
    getQuantChapterLabel({ chapter: "Caselets", questionText: "In a survey of students, exactly two modules were selected by each student." }),
    "Set Theory (Venn Diagrams)"
  );
});

test("resolves underlying chapters and rejects format-only labels", () => {
  assert.equal(getQuantChapterLabel({ chapter: "Caselets", topic: "Probability" }), "Probability");
  assert.equal(getQuantChapterLabel({ topic: "Arithmetic - Percentages" }), "Percentages");
  assert.equal(getQuantChapterLabel({ chapter: "Caselets", topic: "Caselets" }), "");
  assert.equal(getQuantChapterLabel({ chapter: "Simplification & Series" }), "");
});

test("uses the required 8:6:3:3:2 distribution for a 22-question mock", () => {
  assert.deepEqual(QUANT_PILLAR_WEIGHTS, {
    Arithmetic: 8,
    Algebra: 6,
    "Number System": 3,
    Geometry: 3,
    "Modern Mathematics": 2,
  });
  assert.deepEqual(allocateWeightedCounts(22), {
    Arithmetic: 8,
    Algebra: 6,
    "Number System": 3,
    Geometry: 3,
    "Modern Mathematics": 2,
  });
});

test("allocates every custom question count without losing or adding questions", () => {
  for (let count = 1; count <= 50; count += 1) {
    const allocation = allocateWeightedCounts(count);
    assert.equal(Object.values(allocation).reduce((sum, value) => sum + value, 0), count);
    assert.ok(Object.values(allocation).every((value) => Number.isInteger(value) && value >= 0));
  }
});


test("harvest plan covers all 31 configured chapters with the intended pillar totals", () => {
  const plan = JSON.parse(readFileSync(new URL("../data/harvest_plan.json", import.meta.url), "utf8"));
  assert.equal(plan.length, 31);
  const expected = {
    Arithmetic: 184,
    Algebra: 136,
    "Number System": 68,
    Geometry: 68,
    "Modern Mathematics": 45,
  };
  const actual = Object.fromEntries(Object.keys(expected).map((pillar) => [pillar, 0]));
  const seen = new Set();

  for (const item of plan) {
    const pillar = classifyQuantPillar({ section: item.pillar });
    assert.ok(Object.hasOwn(expected, pillar), `Unexpected harvest pillar: ${item.pillar}`);
    assert.ok(item.chapter && Number.isInteger(item.target) && item.target > 0);
    const key = `${pillar}::${getQuantChapterLabel({ chapter: item.chapter })}`.toLowerCase();
    assert.ok(!seen.has(key), `Duplicate harvest chapter: ${key}`);
    seen.add(key);
    actual[pillar] += item.target;
  }

  assert.deepEqual(actual, expected);
});

test("prioritizes mixtures and 3D mensuration keywords", () => { assert.equal(getQuantChapterLabel({ questionText: "A milk and acid mixture is poured into a cylindrical tank; find the volume." }), "Mixtures & Alligation"); assert.equal(getQuantChapterLabel({ questionText: "A cylinder has radius 7 cm and height 10 cm. Find its volume." }), "Mensuration 3D"); });
test("returns null for non-standard taxonomy labels", () => { assert.equal(classifyQuantPillar({ topic: "Caselets" }), null); assert.equal(classifyQuantPillar({ topic: "Tables & Graphs" }), null); });
