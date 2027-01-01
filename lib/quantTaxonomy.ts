export const QUANT_PILLAR_WEIGHTS = {
  Arithmetic: 8,
  Algebra: 6,
  "Number System": 3,
  Geometry: 3,
  "Modern Mathematics": 2,
} as const;

export type QuantPillar = keyof typeof QUANT_PILLAR_WEIGHTS;
export type QuantClassification =
  | QuantPillar
  | "Data Interpretation & Data Sufficiency"
  | "Needs Review";

const chapterPillars: Record<string, QuantClassification> = {
  "percentages": "Arithmetic",
  "ratio & proportion": "Arithmetic",
  "averages": "Arithmetic",
  "profit, loss & discount": "Arithmetic",
  "simple & compound interest (si & ci)": "Arithmetic",
  "si & ci": "Arithmetic",
  "time, speed & distance (tsd)": "Arithmetic",
  "time & speed & distance": "Arithmetic",
  "time & work": "Arithmetic",
  "mixtures & alligation": "Arithmetic",

  "linear & quadratic equations": "Algebra",
  "inequalities": "Algebra",
  "functions & graphs": "Algebra",
  "progressions & series (ap, gp, hp)": "Algebra",
  "ap, gp, hp": "Algebra",
  "surds & indices": "Algebra",
  "logarithms": "Algebra",
  "modulus": "Algebra",
  "polynomials & identities": "Algebra",

  "number properties": "Number System",
  "divisibility & factors": "Number System",
  "hcf & lcm": "Number System",
  "remainders & digits": "Number System",
  "base systems": "Number System",
  "simplification": "Number System",
  "simplification & series": "Needs Review",

  "plane geometry": "Geometry",
  "coordinate geometry": "Geometry",
  "mensuration 2d": "Geometry",
  "mensuration 3d": "Geometry",

  "permutations & combinations": "Modern Mathematics",
  "probability": "Modern Mathematics",
  "set theory (venn diagrams)": "Modern Mathematics",
  "set theory": "Modern Mathematics",
  "trigonometry": "Modern Mathematics",
  "binomial theorem": "Modern Mathematics",

  "caselets": "Needs Review",
  "tables & graphs": "Needs Review",
  "data sufficiency": "Needs Review",
};

function normalize(value: unknown): string {
  return String(value ?? "")
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

function classifyChapter(value: unknown): QuantClassification | null {
  const normalized = normalize(value);
  if (!normalized) return null;
  if (chapterPillars[normalized]) return chapterPillars[normalized];

  // Generated topics sometimes prefix a chapter with its broad pillar.
  const parts = normalized.split(/[-·|:]/).map((part) => part.trim());
  for (const part of parts.reverse()) {
    if (chapterPillars[part]) return chapterPillars[part];
  }
  return null;
}

/**
 * The actual chapter is authoritative. A broad/legacy section is only a
 * fallback when no chapter or topic classification can be established.
 */
export function classifyQuantPillar(input: {
  chapter?: unknown;
  topic?: unknown;
  section?: unknown;
}): QuantClassification {
  const chapterResult = classifyChapter(input.chapter);
  if (chapterResult && chapterResult !== "Needs Review") return chapterResult;

  const topicResult = classifyChapter(input.topic);
  if (topicResult && topicResult !== "Needs Review") return topicResult;
  if (chapterResult === "Needs Review" || topicResult === "Needs Review") {
    return "Needs Review";
  }

  const section = normalize(input.section);
  if (section === "arithmetic") return "Arithmetic";
  if (section === "algebra") return "Algebra";
  if (section === "number system" || section === "number system & speed math") return "Number System";
  if (section === "geometry" || section === "geometry & mensuration") return "Geometry";
  if (section === "modern mathematics" || section === "modern maths & trigonometry") return "Modern Mathematics";
  if (section === "data interpretation & data sufficiency") return "Data Interpretation & Data Sufficiency";
  return "Needs Review";
}

export function getQuantChapterLabel(input: {
  chapter?: unknown;
  topic?: unknown;
}): string {
  const candidates = [input.chapter, input.topic];
  for (const candidate of candidates) {
    const raw = String(candidate ?? "").trim();
    if (!raw) continue;
    const normalized = normalize(raw);
    if (chapterPillars[normalized] && chapterPillars[normalized] !== "Needs Review") {
      return raw;
    }
    const parts = normalized.split(/[-·|:]/).map((part) => part.trim()).filter(Boolean);
    for (const part of parts.reverse()) {
      if (chapterPillars[part] && chapterPillars[part] !== "Needs Review") {
        return part.replace(/\b\w/g, (letter) => letter.toUpperCase());
      }
    }
  }
  return "Needs Review";
}

export function allocateWeightedCounts(
  total: number,
  weights: Record<string, number> = QUANT_PILLAR_WEIGHTS
): Record<string, number> {
  const entries = Object.entries(weights);
  const weightTotal = entries.reduce((sum, [, weight]) => sum + weight, 0);
  if (!Number.isInteger(total) || total < 0 || weightTotal <= 0) {
    throw new Error("A non-negative integer total and positive weights are required.");
  }

  const allocations = entries.map(([name, weight], index) => {
    const exact = (total * weight) / weightTotal;
    const floor = Math.floor(exact);
    return { name, count: floor, remainder: exact - floor, index };
  });
  let remaining = total - allocations.reduce((sum, item) => sum + item.count, 0);
  allocations
    .slice()
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index)
    .slice(0, remaining)
    .forEach((item) => {
      const target = allocations.find((candidate) => candidate.name === item.name);
      if (target) target.count += 1;
    });

  return Object.fromEntries(allocations.map(({ name, count }) => [name, count]));
}
