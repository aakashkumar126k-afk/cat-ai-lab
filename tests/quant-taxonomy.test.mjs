import test from "node:test";
import assert from "node:assert/strict";
import {
  allocateWeightedCounts,
  classifyQuantPillar,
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

test("keeps question formats outside the five CAT Quant topic buckets", () => {
  assert.equal(
    classifyQuantPillar({ section: "Arithmetic", topic: "Caselets", chapter: "Caselets" }),
    "Data Interpretation & Data Sufficiency"
  );
  assert.equal(
    classifyQuantPillar({ section: "Arithmetic", topic: "Tables & Graphs", chapter: "Tables & Graphs" }),
    "Data Interpretation & Data Sufficiency"
  );
});

test("flags a mixed legacy chapter rather than silently assigning it", () => {
  assert.equal(
    classifyQuantPillar({ section: "Number System", chapter: "Simplification & Series" }),
    "Needs Review"
  );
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
