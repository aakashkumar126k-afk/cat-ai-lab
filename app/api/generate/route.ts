import { GoogleGenAI } from "@google/genai";
import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { allocateWeightedCounts, classifyQuantPillar, getQuantChapterLabel } from "../../../lib/quantTaxonomy";
import { checkQuestionDuplicate } from "../../../lib/quantDuplicateChecker";
import { verifyGeneratedQuestion } from "../../../lib/quantVerificationPipeline";
import { validateQuantQuestion } from "../../../lib/quantQuestionValidator";
import { appendQuantRejectedEntries, createQuantRejectedEntry } from "../../../lib/quantQualityLogger";
import { runPacedGeminiRequest, isTransientProviderError, parseRetryAfterMs, getGroq429RetryDelayMs } from "../../../lib/quantAiRateLimiter";
import { getProviderAttemptBudgetMs, isCompleteJsonObject, extractTextContent, incrementVerifierDiagnostic, recordVerifierAttempt, getReplacementRequestSize, shouldContinueReplacementRounds } from "../../../lib/quantProviderRuntime";const GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash"];
const GROQ_MODELS = ["openai/gpt-oss-120b"];
const OPENROUTER_MODELS = ["openai/gpt-oss-120b", "qwen/qwen3.8-27b"];
export const maxDuration = 120;

type Question = {
  question: string;
  questionType: "MCQ" | "TITA";
  options: {
    A: string;
    B: string;
    C: string;
    D: string;
  };
  correctAnswer: "A" | "B" | "C" | "D";
  titaAnswer: string;
  explanation: string;
  topic: string;
  verification: {
    expression: string;
    expected: string;
  };
  cat_relevance?: "High" | "Medium" | "Low";
};

type GeneratedSet = {
  questions: Question[];
  provider: string;
};

const questionSchema = {
  type: "OBJECT",
  properties: {
    questions: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          topic: { type: "STRING" },
          questionType: {
            type: "STRING",
            enum: ["MCQ", "TITA"],
          },
          question: { type: "STRING" },
          scratchpad_math: {
            type: "STRING",
            description:
              "Concise step-by-step math solving the exact numbers in 'question'. Do NOT use double quotes inside this text.",
          },
          verification: {
            type: "OBJECT",
            properties: {
              expression: {
                type: "STRING",
                description:
                  "Pure arithmetic expression (ONLY numbers and + - * / ** ( )) computing the EXACT numerical value of the correct answer.",
              },
              expected: {
                type: "STRING",
                description:
                  "Exact numerical value matching BOTH 'expression' AND the number in options[correctAnswer] / titaAnswer.",
              },
            },
            required: ["expression", "expected"],
          },
          options: {
            type: "OBJECT",
            properties: {
              A: { type: "STRING" },
              B: { type: "STRING" },
              C: { type: "STRING" },
              D: { type: "STRING" },
            },
            required: ["A", "B", "C", "D"],
          },
          correctAnswer: {
            type: "STRING",
            enum: ["A", "B", "C", "D"],
          },
          titaAnswer: {
            type: "STRING",
            description:
              "Exact clean integer for TITA questions, or exact numerical value of the correct option for MCQ questions.",
          },
          explanation: { type: "STRING" },
          cat_relevance: { type: "STRING", enum: ["High", "Medium", "Low"] },
        },
        required: [
          "topic",
          "questionType",
          "question",
          "scratchpad_math",
          "verification",
          "options",
          "correctAnswer",
          "titaAnswer",
          "explanation",
          "cat_relevance",
        ],
      },
    },
  },
  required: ["questions"],
};


const wait = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));

type ExistingQuestion = { question: string; topic?: string; chapter?: string; options?: Record<string,string>; verification?: { expression?: string } };

async function readExistingQuantQuestions(): Promise<ExistingQuestion[]> {
  const localPath = path.join(process.cwd(), "data", "verified_bank.json");
  let local: ExistingQuestion[] = [];
  try {
    const parsed = JSON.parse(fs.readFileSync(localPath, "utf8"));
    if (Array.isArray(parsed)) local = parsed.filter(q => typeof q?.question === "string");
  } catch {}
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "";
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "";
  if (!url || !token) return local;
  const response = await fetch(url.replace(/\/$/, ""), {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(["MGET", "cat_ai_lab:verified_bank_v2", "cat_ai_lab:harvesting_pool_v1"]),
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("Duplicate protection could not read the active Quant Redis pools; generation stopped.");
  const payload = await response.json();
  if (payload?.error) throw new Error("Duplicate protection Redis read failed; generation stopped.");
  const values = Array.isArray(payload?.result) ? payload.result : [];
  const redisQuestions: ExistingQuestion[] = [];
  for (const raw of values) {
    if (!raw) continue;
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (Array.isArray(parsed)) redisQuestions.push(...parsed.filter(q => typeof q?.question === "string"));
  }
  return [...local, ...redisQuestions];
}


function getApiKeys(envVarName: string): string[] {
  const raw = process.env[envVarName] || "";
  return raw
    .split(",")
    .map((k) => k.trim())
    .filter((k) => k.length > 0);
}

function getTopicBlueprints(topic: string): {
  sectionLabel: string;
  scopeRule: string;
  forbiddenRule: string;
  examples: string;
} {
  const t = topic.toLowerCase();

  if (t.includes("average")) {
    return {
      sectionLabel: "Arithmetic",
      scopeRule: "STRICTLY Averages ONLY: weighted averages, replacement, combined averages, successive averages, innings and group averages with consistent integer constraints.",
      forbiddenRule: "Do not substitute percentages, mixtures, or unrelated arithmetic chapters.",
      examples: `- Example 1 (Averages/TITA): "The average score of 30 students is 52. Five new students join and the combined average becomes 53. What is the average score of the five newcomers?" -> Answer: "59"; verification.expression: "((30 + 5) * 53 - 30 * 52) / 5"; expected: "59".
- Example 2 (Averages/MCQ): "A group of 18 students has an average score of 24. Three students join and the combined average becomes 27. What is the average score of the newcomers?" -> Correct Option: "45"; verification.expression: "((18 + 3) * 27 - 18 * 24) / 3"; expected: "45".`,
    };
  }

  if (t.includes("base system")) {
    return {
      sectionLabel: "Number System",
      scopeRule: "STRICTLY Base Systems ONLY: positional notation, valid digits, conversion between bases, equality of representations and variable-base constraints.",
      forbiddenRule: "Do not generate remainder, divisibility, factorial or other Number System chapters.",
      examples: `- Example 1 (Base Systems/TITA): "The numeral 132 in base 5 is converted to decimal. Find its value." -> Answer: "42"; verification.expression: "1 * 5 ** 2 + 3 * 5 + 2"; expected: "42". Every digit is valid in base 5.
- Example 2 (Base Systems/MCQ): "The same integer is represented as 132 in base 5 and 110 in base 6. What is the decimal value?" -> Correct Option: "42"; verification.expression: "1 * 5 ** 2 + 3 * 5 + 2"; expected: "42". Both representations have valid digits and independently convert to 42.`,
    };
  }

  if (
    t.includes("algebra") ||
    t.includes("equation") ||
    t.includes("inequalit") ||
    t.includes("function") ||
    t.includes("logarithm") ||
    t.includes("sequence")
  ) {
    return {
      sectionLabel: "Algebra",
      scopeRule:
        "STRICTLY Algebra ONLY: Quadratic Equations (roots, discriminant, integer constraints), Modulus & Inequalities, Logarithms (base change, domain), Functions & Graphs, Maxima-Minima (AM-GM), Arithmetic & Geometric Progressions.",
      forbiddenRule:
        "ABSOLUTELY FORBIDDEN: Do NOT generate Arithmetic word problems (Profit & Loss, Percentages, Speed/Distance, Time & Work, Mixtures, Milkman, Shopkeeper).",
      examples: `- Example 1 (Quadratic Equations/MCQ): "The sum of the squares of the roots of x^2 - (k + 3)x + (2k + 1) = 0 is 29. If both roots are real and distinct, what is the sum of all possible integer values of k?" -> Correct Option: "2"
- Example 2 (Logarithms/TITA): "If log_2(x - 3) + log_2(x + 1) = 5 for a real number x, find the value of x^2 + 3x." -> TITA Answer: "70"
- Example 3 (Sequences & Series/MCQ): "In an arithmetic progression of 25 terms, the sum of the first 10 terms is 210 and the sum of the last 10 terms is 810. What is the 13th term of this progression?" -> Correct Option: "51"`,
    };
  }

  if (
    t.includes("number") ||
    t.includes("divisib") ||
    t.includes("remainder") ||
    t.includes("factor") ||
    t.includes("digit") ||
    t.includes("hcf")
  ) {
    return {
      sectionLabel: "Number System",
      scopeRule:
        "STRICTLY Number System ONLY: Remainders (Euler/Fermat/Binomial), Divisibility Rules, Cyclicity of Unit & Last Two Digits, Highest Power in Factorials, Number & Sum of Factors, HCF & LCM models.",
      forbiddenRule:
        "ABSOLUTELY FORBIDDEN: Do NOT generate Profit & Loss, Mixtures, Speed/Distance, Time & Work, Geometry, or Shopkeeper questions.",
      examples: `- Example 1 (Remainders/TITA): "How many positive integers n less than 500 leave a remainder of 4 when divided by 7, and a remainder of 3 when divided by 11?" -> TITA Answer: "7"
- Example 2 (Factorials/MCQ): "What is the highest power of 12 that completely divides 60!?" -> Correct Option: "28"
- Example 3 (Last Two Digits/TITA): "Find the remainder when 7^82 is divided by 100." -> TITA Answer: "49"`,
    };
  }

  if (
    t.includes("geometry") ||
    t.includes("triangle") ||
    t.includes("circle") ||
    t.includes("quadrilateral") ||
    t.includes("mensuration") ||
    t.includes("angle")
  ) {
    return {
      sectionLabel: "Geometry",
      scopeRule:
        "STRICTLY Geometry & Mensuration ONLY: Similar & Congruent Triangles, Area Ratios, Inradius/Circumradius, Circles, Chords, Tangents, Cyclic Quadrilaterals, Polygons, 2D & 3D Mensuration (cones, cylinders, spheres).",
      forbiddenRule:
        "ABSOLUTELY FORBIDDEN: Do NOT generate Profit & Loss, Percentages, Speed/Distance, Time & Work, or Shopkeeper questions.",
      examples: `- Example 1 (Triangles/MCQ): "In triangle ABC, points D and E lie on sides AB and AC such that AD:DB = 2:3 and AE:EC = 3:4. If the area of triangle ADE is 36 sq cm, what is the area of quadrilateral DBCE in sq cm?" -> Correct Option: "174 sq cm"
- Example 2 (Circles/TITA): "Two chords AB and CD of a circle intersect at an internal point P. If AP = 6 cm, PB = 8 cm, and CP = 4 cm, find the length of chord CD in cm." -> TITA Answer: "16"
- Example 3 (Mensuration/MCQ): "A solid metallic sphere of radius 6 cm is melted and recast into a hollow cylinder of outer radius 5 cm and height 16 cm. What is the inner radius of the cylinder in cm?" -> Correct Option: "4 cm"`,
    };
  }

  if (
    t.includes("modern") ||
    t.includes("permutation") ||
    t.includes("probabilit") ||
    t.includes("set theory") ||
    t.includes("venn")
  ) {
    return {
      sectionLabel: "Modern Mathematics",
      scopeRule:
        "STRICTLY Modern Mathematics ONLY: Permutations & Combinations, Distribution of Identical/Distinct Objects, Derangements, Conditional Probability, 2-Set & 3-Set Venn Diagram Maxima-Minima.",
      forbiddenRule:
        "ABSOLUTELY FORBIDDEN: Do NOT generate Profit & Loss, Speed/Distance, Time & Work, Geometry, or Shopkeeper questions.",
      examples: `- Example 1 (Permutations & Combinations/TITA): "In how many ways can 12 identical chocolates be distributed among 4 children such that each child receives at least 2 chocolates?" -> TITA Answer: "35"
- Example 2 (Set Theory & Venn Diagrams/MCQ): "In a survey of 200 students, 120 like Mathematics, 110 like Physics, and 90 like Chemistry. If every student likes at least one subject and 25 like all three, what is the maximum number of students who like only one subject?" -> Correct Option: "130"
- Example 3 (Probability/MCQ): "A bag contains 5 red, 4 blue, and 3 green balls. Three balls are drawn one by one without replacement. What is the probability that they are drawn in the exact order Red, Blue, Green?" -> Correct Option: "1/22"`,
    };
  }

  return {
    sectionLabel: "Arithmetic",
    scopeRule: topic.toLowerCase().includes("arithmetic")
      ? "STRICTLY Arithmetic ONLY: Percentages, Profit & Loss, Dishonest Dealer, SI/CI, Ratio & Proportion, Mixtures & Alligation, Averages, Time Speed & Distance, Circular Tracks, Boats & Streams, Time & Work, Pipes & Cisterns."
      : `STRICTLY stay within the chapter/topic: "${topic}".`,
    forbiddenRule:
      "ABSOLUTELY FORBIDDEN: Do NOT generate Number System primes/remainders, Geometry triangles/circles, or pure quadratic equations.",
    examples: `- Example 1 (Mixtures + Profit & Loss/MCQ): "A dishonest milkman mixes water with pure milk in the ratio 1:4 and claims to sell at cost price, but his scale dispenses 850 ml instead of 1000 ml. If he gives a 10% discount on a 25% markup over pure milk cost, what is his overall profit percentage?" -> Correct Option: "32.35%"
- Example 2 (Time & Work/MCQ): "Pipes A and B can fill a tank in 12 hours and 16 hours respectively, while outlet pipe C can empty it in 24 hours. All three are opened at 8:00 AM, and C is closed after 4 hours. At what time will the tank be completely filled?" -> Correct Option: "4:00 PM"`,
  };
}

function normalizeQuestion(q: any, fallbackTopic: string): Question {
  const options = {
    A: String(q?.options?.A ?? "").replace(/^Option\s*A\s*[:.)-]\s*/i, "").trim(),
    B: String(q?.options?.B ?? "").replace(/^Option\s*B\s*[:.)-]\s*/i, "").trim(),
    C: String(q?.options?.C ?? "").replace(/^Option\s*C\s*[:.)-]\s*/i, "").trim(),
    D: String(q?.options?.D ?? "").replace(/^Option\s*D\s*[:.)-]\s*/i, "").trim(),
  };

  const rawAnswer = String(
    q?.correctAnswer ?? q?.answer ?? ""
  ).trim().toUpperCase();

  let answer = rawAnswer;

  if (!["A", "B", "C", "D"].includes(answer)) {
    const letterMatch = answer.match(/(?:OPTION\s*)?([ABCD])$/);
    answer = letterMatch?.[1] ?? "";
  }

  if (!["A", "B", "C", "D"].includes(answer)) {
    const matchingOption = (
      Object.entries(options) as [string, string][]
    ).find(
      ([, value]) =>
        value.trim().toLowerCase() === rawAnswer.toLowerCase()
    );

    answer = matchingOption?.[0] ?? "";
  }

  const rawType = String(q?.questionType ?? "").trim().toUpperCase();
  // Preserve invalid/missing types so validation rejects them instead of silently
  // converting malformed provider output into an MCQ.
  const questionType = (rawType === "TITA" ? "TITA" : rawType === "MCQ" ? "MCQ" : "INVALID") as "MCQ" | "TITA";

  const expectedStr =
    q?.verification?.expected === undefined ||
    q?.verification?.expected === null
      ? ""
      : String(q.verification.expected).trim();

  const rawTita = String(q?.titaAnswer ?? "").trim();
  const titaAnswer =
    rawTita ||
    expectedStr ||
    (answer && options[answer as "A" | "B" | "C" | "D"]
      ? options[answer as "A" | "B" | "C" | "D"]
      : "");

  return {
    question: String(q?.question ?? "").trim(),
    questionType,
    options,
    // Never invent option A when the provider omits or corrupts its answer key.
    // The existing validity gate will reject an empty answer for MCQs.
    correctAnswer: (["A", "B", "C", "D"].includes(answer)
      ? answer
      : "") as Question["correctAnswer"],
    titaAnswer,
    explanation: String(q?.explanation ?? "").trim(),
    topic: String(q?.topic ?? fallbackTopic).trim() || fallbackTopic,
    cat_relevance: (["High", "Medium", "Low"].includes(q?.cat_relevance) ? q.cat_relevance : undefined),
    verification: {
      expression: String(q?.verification?.expression ?? "").trim(),
      expected: expectedStr,
    },
  };
}

function safeJsonParse(raw: string): any {
  try {
    return JSON.parse(raw);
  } catch {
    const repaired = raw
      .replace(/\\(?!["\\/bfnrtu])/g, "\\\\")
      .replace(/[\u0000-\u0019]+/g, " ");
    return JSON.parse(repaired);
  }
}

function parseQuestions(raw: string, fallbackTopic: string): Question[] {
  const withoutThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, "");

  const cleaned = withoutThink
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();

  let parsed: any;

  try {
    parsed = safeJsonParse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");

    if (start === -1 || end <= start) {
      throw new Error("AI returned invalid JSON.");
    }

    parsed = safeJsonParse(cleaned.slice(start, end + 1));
  }

  const questions = Array.isArray(parsed)
    ? parsed
    : parsed.questions;

  if (!Array.isArray(questions)) {
    throw new Error("AI response does not contain a questions array.");
  }

  return questions.map((item: any) => normalizeQuestion(item, fallbackTopic));
}

function isValidQuestion(q: any): q is Question {
  if (
    !["MCQ", "TITA"].includes(q?.questionType) ||
    typeof q?.question !== "string" ||
    q.question.trim().length === 0 ||
    typeof q?.explanation !== "string" ||
    q.explanation.trim().length === 0 ||
    typeof q?.verification?.expression !== "string" ||
    q.verification.expression.trim().length === 0 ||
    typeof q?.verification?.expected !== "string" ||
    q.verification.expected.trim().length === 0
  ) {
    return false;
  }

  if (q.questionType === "TITA") {
    return (
      typeof q?.titaAnswer === "string" &&
      q.titaAnswer.trim().length > 0
    );
  }

  if (
    typeof q?.options?.A !== "string" ||
    q.options.A.trim().length === 0 ||
    typeof q?.options?.B !== "string" ||
    q.options.B.trim().length === 0 ||
    typeof q?.options?.C !== "string" ||
    q.options.C.trim().length === 0 ||
    typeof q?.options?.D !== "string" ||
    q.options.D.trim().length === 0 ||
    !["A", "B", "C", "D"].includes(q?.correctAnswer)
  ) {
    return false;
  }

  const rawOpts = [
    q.options.A.trim(),
    q.options.B.trim(),
    q.options.C.trim(),
    q.options.D.trim(),
  ];

  // Reject blank or all-zero placeholder options like {"A":"0","B":"0","C":"0","D":"0"}
  if (rawOpts.every((o) => o === "0" || o === "0.0" || o === "")) {
    return false;
  }

  const normalizedOptions = rawOpts.map((o) => o.toLowerCase());

  if (normalizedOptions.some((o) => o.startsWith("tita") || o.startsWith("option "))) {
    return false;
  }

  return new Set(normalizedOptions).size === 4;
}

type ParsedOption = {
  primary: string;
  altPercent?: string;
};

function parseNumericOption(value: string): ParsedOption | null {
  let cleaned = value
    .trim()
    .replace(/^(rs\.?|inr|usd)\s*/i, "")
    .replace(/[₹$]/g, "")
    .replace(/,/g, "")
    .trim();

  const timeMatch = cleaned.match(/^(\d{1,2}):(\d{2})\s*(am|pm)$/i);
  if (timeMatch) {
    let hour = Number(timeMatch[1]);
    const mins = Number(timeMatch[2]);
    const period = timeMatch[3].toLowerCase();
    if (hour >= 1 && hour <= 12 && mins >= 0 && mins < 60) {
      if (period === "pm" && hour !== 12) hour += 12;
      if (period === "am" && hour === 12) hour = 0;
      const totalHours = hour + mins / 60;
      return { primary: String(totalHours) };
    }
  }

  cleaned = cleaned
    .replace(
      /\s*(years?|yrs?|months?|days?|hours?|hrs?|minutes?|mins?|seconds?|secs?|km\/hr|kmph|m\/s|km|meters?|m|sq\.?\s*cm|sq\.?\s*m|cm|mm|kg|grams?|g|litres?|liters?|l|ml|units?|ways?|integers?|solutions?|pairs?|profit|loss|discount|increase|decrease|more|less)\s*$/i,
      ""
    )
    .trim();

  const ratioMatch = cleaned.match(
    /^(-?\d+(?:\.\d+)?)\s*:\s*(-?\d+(?:\.\d+)?)$/
  );

  if (ratioMatch) {
    if (Number(ratioMatch[2]) === 0) return null;
    return { primary: `(${ratioMatch[1]})/(${ratioMatch[2]})` };
  }

  const isPercent = cleaned.endsWith("%");

  if (isPercent) {
    cleaned = cleaned.slice(0, -1).trim();
  }

  const fractionMatch = cleaned.match(
    /^(-?\d+(?:\.\d+)?)\s*\/\s*(-?\d+(?:\.\d+)?)$/
  );

  if (fractionMatch) {
    if (Number(fractionMatch[2]) === 0) return null;

    const fraction = `(${fractionMatch[1]})/(${fractionMatch[2]})`;

    if (isPercent) {
      return {
        primary: `((${fraction})/100)`,
        altPercent: fraction,
      };
    }

    return { primary: fraction };
  }

  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) {
    return null;
  }

  if (isPercent) {
    return {
      primary: `((${cleaned})/100)`,
      altPercent: cleaned,
    };
  }

  return { primary: cleaned };
}


function passesDifficultyGate(
  q: Question,
  difficulty: string,
  requestedTopic: string
): { passed: boolean; reason?: string } {
  const text = q.question.trim();
  const lower = text.toLowerCase();
  const { sectionLabel } = getTopicBlueprints(requestedTopic);
  const words = text.match(/[a-zA-Z]+/g) ?? [];
  const numbers = text.match(/\d+(?:\.\d+)?%?/g) ?? [];
  const isFoundation = difficulty.toLowerCase().includes("foundation");

  if (sectionLabel !== "Arithmetic") {
    const arithmeticLeakPatterns = [
      /dishonest (milkman|dealer|shopkeeper|trader)/i,
      /\bcost price\b/i,
      /\bselling price\b/i,
      /\bmarked price\b/i,
      /\bcompound interest\b/i,
      /\bsimple interest\b/i,
      /\bpipes?\s+[a-z]\s+and\s+[a-z]\b/i,
      /\bcistern\b/i,
      /\bboats?\s+and\s+streams?\b/i,
      /\bupstream\b/i,
      /\bdownstream\b/i,
    ];
    if (arithmeticLeakPatterns.some((rx) => rx.test(lower))) {
      return {
        passed: false,
        reason: `Topic drift: Arithmetic problem leaked into ${sectionLabel}.`,
      };
    }
  }

  if (sectionLabel === "Geometry") {
    const geoCues = /(triangle|circle|chord|tangent|radius|diameter|polygon|quadrilateral|rectangle|square|cylinder|cone|sphere|cube|cuboid|angle|perimeter|area|volume|hypotenuse|diagonal)/i;
    if (!geoCues.test(lower)) {
      return {
        passed: false,
        reason: "Topic drift: Missing Geometry keywords.",
      };
    }
  }

  if (sectionLabel === "Algebra") {
    const algCues = /(equation|root|roots|quadratic|polynomial|log|logarithm|inequality|modulus|function|f\(|g\(|progression|sequence|series|term|terms|minimum|maximum|real number|integer values of)/i;
    if (!algCues.test(lower)) {
      return {
        passed: false,
        reason: "Topic drift: Missing Algebra keywords.",
      };
    }
  }

  if (sectionLabel === "Number System") {
    const numCues = /(remainder|divisible|divided by|factorial|!|digit|digits|factor|factors|multiple|hcf|lcm|prime|co-prime|coprime|base|radix|cyclicity|unit digit|positional numeral|\(\s*[0-9a-z]+\s*\)\s*_\s*\d+|base[- ]\d+)/i;
    if (!numCues.test(lower)) {
      return {
        passed: false,
        reason: "Topic drift: Missing Number System keywords.",
      };
    }
  }

  if (sectionLabel === "Modern Mathematics") {
    const modCues = /(ways|arrange|arrangements|selection|select|choose|committee|distribute|distributed|identical|probability|dice|die|coin|cards|balls|survey|students|like|venn|set|sets|subset)/i;
    if (!modCues.test(lower)) {
      return {
        passed: false,
        reason: "Topic drift: Missing Modern Mathematics keywords.",
      };
    }
  }

  if (sectionLabel === "Arithmetic") {
    if (
      /\bprime number\b/i.test(lower) ||
      (/divisible by \d+/i.test(lower) && /integer n/i.test(lower))
    ) {
      return {
        passed: false,
        reason: "Topic drift: Number System question generated inside Arithmetic.",
      };
    }
  }

  const baseNumeralCount = [...lower.matchAll(/\\?\(\s*[0-9a-z\s]+\s*\\?\)\s*_\s*(?:[a-z][a-z0-9]*|\d+)/gi)].length;
  const conciseBaseSystemMultiStep = sectionLabel === "Number System" && (
    (baseNumeralCount >= 2 && /(?:=|\bequals\b|\bsame integer\b|\bsame decimal value\b|\bequal(?:s)?\s+to\b|\bconversion\b|\bconverted\b|\bproduct\b|\bmultiply\b|\bsum\b|\badded\b|\baddition\b|\bdifference\b|\bsubtract\b)/i.test(lower)) ||
    (baseNumeralCount >= 1 && /\b(?:if|given that|such that|provided|condition|find the base|determine the base|unknown base|what is the value of [a-z]|find the value of [a-z]|determine [a-z]|solve for [a-z]|in base [a-z])\b/i.test(lower) && /(?:=|\bequals\b)/i.test(lower))
  );
  if (!isFoundation && !conciseBaseSystemMultiStep && (words.length < 18 || text.length < 95)) {
    return {
      passed: false,
      reason: "Question is too short/simple for CAT level.",
    };
  }

  if (numbers.length < 2) {
    return {
      passed: false,
      reason: "Insufficient quantitative parameters.",
    };
  }

  if (!isFoundation && q.explanation.trim().length < 75) {
    return {
      passed: false,
      reason: "Explanation is too brief.",
    };
  }

  return { passed: true };
}

async function generateWithGemini(
  prompt: string,
  modelName: string,
  apiKey: string
): Promise<string> {
  const ai = new GoogleGenAI({ apiKey });

  const response = await runPacedGeminiRequest(modelName, apiKey, () => ai.models.generateContent({
    model: modelName,
    contents: prompt,
    config: {
      responseMimeType: "application/json",
      responseJsonSchema: questionSchema,
      temperature: 0.4,
    },
  }));

  if (!response.text) {
    throw new Error("Gemini returned an empty response.");
  }

  return response.text;
}

async function generateWithGroq(prompt:string,modelName:string,apiKey:string,expectedCount:number):Promise<{content:string;usedModel:string}>{
 const groqCount=Math.min(expectedCount,2);
 const groqTitaTarget=groqCount===1?0:Math.max(1,Math.round(groqCount*0.3));
 const groqPrompt=prompt.replace(/^Create \d+ original IIM CAT Quant questions/m,`Create ${groqCount} original IIM CAT Quant questions`).replace(/FORMAT: \d+ TITA with clean integer answer; \d+ MCQ\./,`FORMAT: ${groqTitaTarget} TITA with clean integer answer; ${groqCount-groqTitaTarget} MCQ.`);
 const response=await fetch("https://api.groq.com/openai/v1/chat/completions",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+apiKey},body:JSON.stringify({model:modelName,messages:[{role:"system",content:"You are a senior CAT Quant paper setter. Return only one valid JSON object with a questions array. Do not emit chain-of-thought or reasoning outside JSON."},{role:"user",content:groqPrompt}],response_format:{type:"json_object"},temperature:0.25,reasoning_effort:"low",max_completion_tokens:1800}),signal:AbortSignal.timeout(16000)});
 if(!response.ok){const details=(await response.text()).slice(0,500);const bodyRetry=details.match(/(?:try again in|retry in)\s*([\d.]+)\s*s/i);const retryAfterMs=parseRetryAfterMs(response.headers)||(bodyRetry?Number(bodyRetry[1])*1000:0);throw Object.assign(new Error("Groq ("+modelName+") failed with status "+response.status+": "+details),{status:response.status,retryAfterMs});}
 const data=await response.json(),message=data?.choices?.[0]?.message,raw=message?.content;
 const content=typeof raw==="string"?raw:Array.isArray(raw)?raw.map((part:any)=>part?.text||"").join(""):"";
 const cleaned=content.replace(/<think>[\s\S]*?<\/think>/gi,"").trim();
 if(!isCompleteJsonObject(cleaned))throw new Error("Groq ("+modelName+") returned empty, reasoning-only, or truncated JSON content; finish_reason="+String(data?.choices?.[0]?.finish_reason||"unknown"));
 return {content:cleaned,usedModel:data.model||modelName};
}

async function generateWithOpenRouter(
  prompt: string,
  modelName: string,
  apiKey: string
): Promise<{ content: string; usedModel: string }> {
  const response = await fetch(
    "https://openrouter.ai/api/v1/chat/completions",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        "HTTP-Referer": "http://localhost:3000",
        "X-Title": "CAT AI LAB",
      },
      body: JSON.stringify({
        model: modelName,
        provider: { require_parameters: true },
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              "You are a senior IIM CAT Quantitative Aptitude paper setter. Stay 100% inside the requested chapter/subject. Solve concisely in scratchpad_math FIRST, compute the exact numerical value, and ensure options[correctAnswer] matches that exact value. Never use double quotes inside string values. Output ONLY valid raw JSON.",
          },
          {
            role: "user",
            content: prompt,
          },
        ],
        temperature: 0.35,
        reasoning: { effort: "low" },
        max_tokens: 6000,
      }),
      signal: AbortSignal.timeout(16000),
    }
  );

  if (!response.ok) {
    const details = await response.text();
    console.error(`OpenRouter (${modelName}) error:`, details);
    throw new Error(
      `OpenRouter (${modelName}) failed with status ${response.status}.`
    );
  }

  const data = await response.json();
  const message = data.choices?.[0]?.message;
  const content = extractTextContent(message);
  const usedModel = data.model || modelName;

  if (!isCompleteJsonObject(content)) {
    throw new Error(`OpenRouter (${modelName}) returned empty, reasoning-only, or truncated JSON content; finish_reason=${String(data?.choices?.[0]?.finish_reason || "unknown")}.`);
  }

  return { content, usedModel };
}

async function generateRawBatch(
  prompt: string,
  expectedCount: number,
  fallbackTopic: string,
  deadlineAt = Date.now() + 105000
): Promise<GeneratedSet> {
  const geminiKeys = getApiKeys("GEMINI_API_KEY");
  const openRouterKeys = getApiKeys("OPENROUTER_API_KEY");
  const groqKeys = getApiKeys("GROQ_API_KEY");

  const providers: Array<{
    name: string;
    generate: (p: string) => Promise<{ content: string; actualName?: string }>;
    attempts: number;
  }> = [];

  for(let k=0;k<groqKeys.length;k++)for(const model of GROQ_MODELS){providers.push({name:`Groq (${model} #${k+1})`,generate:async(p:string)=>{const res=await generateWithGroq(p,model,groqKeys[k],expectedCount);return {content:res.content,actualName:`Groq (${res.usedModel} #${k+1})`};},attempts:fallbackTopic.toLowerCase().includes("number system")?2:1});}

  for (let k = 0; k < geminiKeys.length; k++) {
    for (const model of GEMINI_MODELS) {
      providers.push({
        name: `Gemini (${model} #${k + 1})`,
        generate: async (p: string) => ({
          content: await generateWithGemini(p, model, geminiKeys[k]),
        }),
        attempts: 1,
      });
    }
  }

  for (let k = 0; k < openRouterKeys.length; k++) {
    for (const model of OPENROUTER_MODELS) {
      providers.push({
        name: `OpenRouter (${model} #${k + 1})`,
        generate: async (p: string) => {
          const res = await generateWithOpenRouter(p, model, openRouterKeys[k]);
          return {
            content: res.content,
            actualName: `OpenRouter (${res.usedModel} #${k + 1})`,
          };
        },
        attempts: 1,
      });
    }
  }

  const errors: string[] = [];

  for (const provider of providers) {
    if (Date.now() >= deadlineAt - 25000) break;
    for (let attempt = 0; attempt < provider.attempts; attempt++) {
      if (Date.now() >= deadlineAt - 25000) break;
      try {
        console.log(`Trying ${provider.name}, attempt ${attempt + 1}.`);

        const attemptBudget = getProviderAttemptBudgetMs(deadlineAt, 20000, 25000);
        if (attemptBudget < 1000) throw new Error("Provider attempt skipped to preserve the next provider budget.");
        const result = await Promise.race([provider.generate(prompt), new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Provider attempt exceeded its 20-second provider budget.")), attemptBudget))]);
        const questions = parseQuestions(result.content, fallbackTopic);

        if (questions.length < 1) {
          throw new Error("Received 0 questions.");
        }

        const validOnes = questions.filter(isValidQuestion);
        if (validOnes.length === 0) {
          throw new Error(
            "AI returned invalid question format or duplicate options."
          );
        }

        return {
          questions: validOnes.slice(0, expectedCount),
          provider: result.actualName || provider.name,
        };
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Unknown error";

        console.error(`${provider.name} failed:`, message);
        errors.push(`${provider.name}: ${message}`);

        const providerError = error as Error & { status?: number; retryAfterMs?: number };
        if (fallbackTopic.toLowerCase().includes("number system") && provider.name.startsWith("Groq") && providerError.status === 429 && getGroq429RetryDelayMs(Number(providerError.retryAfterMs)) !== null && attempt < provider.attempts - 1) {
          const retryDelay = getGroq429RetryDelayMs(Number(providerError.retryAfterMs))!;
          console.warn("Groq 429 short reset window; retrying same model after", retryDelay, "ms.");
          await wait(retryDelay);
          continue;
        }
        if (isTransientProviderError(error)) {
          console.warn("Transient provider failure; switching to next configured model/provider.");
          await wait(300 + Math.floor(Math.random() * 900));
          break;
        }
        if (attempt < provider.attempts - 1) await wait(1000 + Math.floor(Math.random() * 750));
      }
    }
  }

  throw new Error(`All AI providers failed. ${errors.join(" | ")}`);
}

function getDifficultyGuidelines(difficulty: string): string {
  const d = difficulty.toLowerCase();

  if (d.includes("easy-moderate") || d.includes("easy moderate")) {
    return "CAT Easy-Moderate: 2-step problem with unit/condition care and one subtle trap—still slightly above basic formula recall.";
  }
  if (d.includes("foundation") || d === "easy") {
    return "CAT Moderate-Warmup (never trivial): requires at least 2-3 linked deductions, ratio/constraint tracking, and non-obvious trap options.";
  }
  if (d.includes("moderate-difficult") || d.includes("moderate difficult")) {
    return `CAT Moderate-Difficult: Multi-step reasoning requiring 2 linked equations, case-splitting, or non-obvious substitution. Reject single-formula or direct textbook problems.

- STRICT 9.2+/10 CAT QUALITY & ZERO-DUPLICATION RULES:
  - NEVER generate two questions in the same 22-question mock using the same starting equation, algebraic seed, or template.
  - Every Difficult and Very Difficult problem MUST fuse at least two concepts.
  - Avoid textbook single-theorem questions.

- MANDATORY CAT 99+ PERCENTILE ALGEBRA & QUANT ARCHETYPES:
  1. Variable-base logarithms with strict domain traps.
  2. Nested polynomial & symmetric substitution.
  3. Range/extrema of rational quadratic functions using discriminant and hole/cancellation points.
  4. Multi-variable prime-exponent matching with natural number constraints.
  5. Digit-sum of large power expressions.
  6. Non-routine Geometry angle-chasing & similarity.
`;
  }
  if (d.includes("intermediate")) {
    return "CAT Moderate-High (95+ percentile): 3-4 analytical steps combining two conditions, boundary cases, or casework—no direct formula plug-ins.";
  }
  if (d.includes("advanced")) {
    return "CAT 99.5+ Percentile Slot-Stopper: 4-5 deep analytical steps with coupled variables, constraint optimization, and realistic trap distractors.";
  }
  if (d.includes("hard")) {
    return "CAT 99+ Percentile High-Difficulty: 4 multi-step deductions requiring case analysis, constraint checking, and careful reading.";
  }
  return "Genuine IIM CAT 99+ Percentile standard: requires 3-4 multi-step logical/algebraic deductions with coupled constraints and zero direct formula substitution.";
}

function buildPrompt(topic: string, difficulty: string, count: number): string {
 const calibration=getDifficultyGuidelines(difficulty);
 const {sectionLabel,scopeRule,forbiddenRule,examples}=getTopicBlueprints(topic);
 const titaTarget=count===1?0:Math.max(1,Math.round(count*0.3));
 const chapterGate=topic.toLowerCase().includes("average")
 ? "AVERAGES: Build backwards from consistent integer totals; use at least two linked conditions; recompute all totals and averages. Every question must be uniquely solvable. Never omit group/unit counts; never give a combined total when asking for one individual member score unless another condition uniquely determines it. Expression derives answer from >=2 stated values, never a constant."
 : topic.toLowerCase().includes("base system")
 ? "BASE SYSTEMS: Prefer concrete base conversions, base arithmetic, and clean single-unknown integer equations. Mark every numeral unambiguously (e.g. (234)_6). Pre-output sanity checks: (a) every literal digit must be strictly less than its stated base; never write digit b in base b, e.g. (1b2)_b; (b) check the target numeral's digit count is mathematically possible for the converted value, and reject impossible forms such as (321)_7 = (AB)_5; (c) if solving unknown base x, verify x is an exact integer >= 2 and strictly greater than every digit in its numeral, rejecting fractional or invalid bases such as x=46/3. Never loosen digit checks. For variable puzzles, allow at most ONE unknown base or ONE unknown digit and require exactly one valid integer solution. Do NOT generate two unknown bases such as (123)_p = (21)_q, or three/four unknown digits such as (abc)_7 = (1d2)_9. Do not rely on a long custom proof format; independently verify the arithmetic, digit constraints and uniqueness. Ordinary decimal counts/years/options are not base numerals unless explicitly marked. For a non-decimal-base TITA answer, store the clean target-base digit string only (e.g. 444), with base notation only in the explanation."
 : "";
 return `Create ${count} original IIM CAT Quant questions for 99+ percentile aspirants. Section ${sectionLabel}; exact topic/chapter ${topic}.
SCOPE: ${scopeRule}
FORBIDDEN: ${forbiddenRule}
DIFFICULTY: ${difficulty}. ${calibration}
${chapterGate}
FORMAT: ${titaTarget} TITA with clean integer answer; ${count-titaTarget} MCQ.
REFERENCE STYLE ONLY (do not copy): ${examples}
ACCURACY:
- Every question stays in exact requested chapter; topic label "${sectionLabel} - <Exact Chapter Name>".
- Every question must have exactly one mathematically valid answer from the stated information alone. Reject underdetermined/ambiguous cases, missing group counts, combined totals that cannot determine an individual item, and multi-solution digit/base puzzles.
- Ask for one exact value. Solve in scratchpad_math.
- verification.expression uses only numbers and + - * / ** ( ); no variables/functions. expected equals its evaluated result.
- MCQ: exactly one option equals expected; correctAnswer identifies it; other options distinct wrong values. TITA: titaAnswer equals expected and is a safe integer; options are four distinct placeholders.
- Multi-step CAT reasoning, coherent constraints, plausible distractors, no duplicates or invented assumptions. Independently recompute; reject contradictions and non-unique solutions.
- Verification expression must show a non-trivial calculation path using at least two distinct grounded question values; do not use a shortcut such as "7**2" alone when the question requires deriving the base first.
- Verifier must independently test uniqueness and reject underdetermined/ambiguous questions with reason code question_ambiguous.
- Output strict JSON only matching schema: {"questions":[{"topic":"...","questionType":"MCQ|TITA","question":"...","scratchpad_math":"...","verification":{"expression":"...","expected":"..."},"options":{"A":"...","B":"...","C":"...","D":"..."},"correctAnswer":"A|B|C|D","titaAnswer":"...","explanation":"...","cat_relevance":"High|Medium|Low"}]}.
`;
}


async function generateExactTopicQuestions(
  topic: string,
  difficulty: string,
  targetCount: number,
  deadlineAt = Date.now() + 105000
): Promise<{ questions: Question[]; providers: string[]; diagnostics: { rejectedByStage: Record<string, number>; topReasons: Array<{ reason: string; count: number }>; rejectedSamples: Array<{ questionText: string; correctAnswer: string; verificationExpression: string; rejectionStage: string; reason: string; verifierRawReason: string; verifierRawExpression: string; verifierEvaluatedValue: number | null; verifierReportedAnswer: string; rejectionReason: string; verifierAttempts: Array<{ provider: string; model: string }>; verifierOutcome: string }>; verifierInfraFailures: number; verifierExpressionParseFailures: number; verifierMathRejections: number; verifierAmbiguousRejections: number; validationFailures: number; generatorProviders: string[]; verifierProviders: string[]; verifierModels: string[]; passedCount: number; replacementRoundsAttempted: number; retainedVerifiedCount: number; remainingSlots: number; replacementStopReason: string } }> {
  const verified: Question[] = [];
  const providersUsed = new Set<string>();
  const verifierProvidersUsed = new Set<string>();
  const verifierModelsUsed = new Set<string>();
  const seenQuestions = new Set<string>();
  const existingQuestions = await readExistingQuantQuestions();
  const rejectionCounts: Record<string, number> = {};
  const reasonCounts: Record<string, number> = {};
  const rejectedSamples: Array<{ questionText: string; correctAnswer: string; verificationExpression: string; rejectionStage: string; reason: string; verifierRawReason: string; verifierRawExpression: string; verifierEvaluatedValue: number | null; verifierReportedAnswer: string; rejectionReason: string; verifierAttempts: Array<{ provider: string; model: string }>; verifierOutcome: string }> = [];
  let verifierInfraFailures = 0;
  let verifierExpressionParseFailures = 0;
  let verifierMathRejections = 0;
  let verifierAmbiguousRejections = 0;
  let validationFailures = 0;
  let safetyRounds = 0;
  let replacementRoundsAttempted = 0;
  let replacementStopReason = "not_started";
  const sectionLabel = getTopicBlueprints(topic).sectionLabel;
  const expectedPillar = classifyQuantPillar({ section: sectionLabel });
  const logRejected = async (question: Question, failureStage: "validation" | "verification" | "duplicate", reason: string, provider: string, verifierRawReason = "", verifierRawExpression = "", verifierDetails: { evaluatedValue?: number; reportedAnswer?: string; attempts?: Array<{ provider: string; model: string }> } = {}) => {
    rejectionCounts[failureStage] = (rejectionCounts[failureStage] || 0) + 1;
    if (failureStage === "validation") validationFailures += 1;
    reasonCounts[reason] = (reasonCounts[reason] || 0) + 1;
    if (rejectedSamples.length < 10) rejectedSamples.push({ questionText: String(question.question || ""), correctAnswer: question.questionType === "TITA" ? String(question.titaAnswer || "") : String(question.options?.[question.correctAnswer] || ""), verificationExpression: String(question.verification?.expression || "").slice(0, 180), rejectionStage: failureStage, reason, verifierRawReason: String(verifierRawReason || reason), verifierRawExpression: String(verifierRawExpression || ""), verifierEvaluatedValue: Number.isFinite(verifierDetails.evaluatedValue) ? Number(verifierDetails.evaluatedValue) : null, verifierReportedAnswer: String(verifierDetails.reportedAnswer || ""), rejectionReason: reason, verifierAttempts: verifierDetails.attempts || [], verifierOutcome: failureStage === "verification" ? (reason.toLowerCase().includes("infra") || /429|503|timeout|empty|circuit-open/i.test(reason) ? "infra_failed" : "math_rejected") : "not_run" });
    try { await appendQuantRejectedEntries([createQuantRejectedEntry({ question: question.question, failureStage, reason, topic: question.topic || topic, provider, model: provider })]); }
    catch (error) { console.error("Could not append Quant rejection log:", error); }
  };

  const maxReplacementRounds = topic.toLowerCase().includes("base system") ? 3 : 2;
  while (shouldContinueReplacementRounds(verified.length, targetCount, safetyRounds, maxReplacementRounds, deadlineAt)) {
    if (safetyRounds > 0) replacementRoundsAttempted += 1;
    safetyRounds += 1;
    const needed = targetCount - verified.length;
    const requestSize = topic.toLowerCase().includes("base system") ? getReplacementRequestSize(needed, 5) : Math.min(needed + 2, 5);
    const basePrompt = buildPrompt(topic, difficulty, requestSize);
    const retryContext = safetyRounds > 1 && rejectedSamples.length
      ? "\nTARGETED RETRY: Generate only the missing " + needed + " question(s). Correct these exact prior failure modes: " + rejectedSamples.map(item => item.rejectionStage + ": " + item.reason + " | rejected expression: " + (item.verificationExpression || "(empty)")).join(" || ") + ". Do not repeat those mistakes; keep every mathematical and digit-validity rule strict."
      : "";
    const prompt = basePrompt + retryContext;

    let batch: GeneratedSet;
    try {
      batch = await generateRawBatch(prompt, requestSize, sectionLabel, deadlineAt);
    } catch (error) {
      replacementStopReason = "provider_failure: " + (error instanceof Error ? error.message : String(error));
      break;
    }
    providersUsed.add(batch.provider);

    for (const candidate of batch.questions) {
      if (verified.length >= targetCount || Date.now() >= deadlineAt - 12000) break;

      const normText = candidate.question
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
      if (seenQuestions.has(normText)) { await logRejected(candidate, "duplicate", "Duplicate question within generated batch.", batch.provider); continue; }

      if (!isValidQuestion(candidate)) { await logRejected(candidate, "validation", "Generated question failed structural validation (question/options/answer/explanation/verification fields).", batch.provider); continue; }

      const candidatePillar = classifyQuantPillar({ topic: candidate.topic, questionText: candidate.question });
      const normalizedRequest = topic.toLowerCase().trim();
      const isPillarRequest = normalizedRequest === sectionLabel.toLowerCase();
      const inferredChapter = getQuantChapterLabel({ topic: candidate.topic, questionText: candidate.question }).toLowerCase();
      const normalizedRequestedChapter = normalizedRequest.includes(" - ")
        ? normalizedRequest.split(" - ").slice(1).join(" - ").trim()
        : normalizedRequest;
      const strictChapterMismatch = !isPillarRequest && inferredChapter !== normalizedRequestedChapter;
      if (strictChapterMismatch) {
        await logRejected(candidate, "validation", `Strict chapter mismatch: expected ${normalizedRequestedChapter}, inferred ${inferredChapter || "unknown"}.`, batch.provider);
        continue;
      }
      const duplicateMatch = checkQuestionDuplicate(candidate, [existingQuestions]);
      if (duplicateMatch.duplicate) {
        await logRejected(candidate, "duplicate", `Existing active-bank/pool duplicate: ${duplicateMatch.reason}`, batch.provider);
        continue;
      }
      const requestedChapter = normalizedRequestedChapter;
      const generatedTopic = candidate.topic.toLowerCase();
      const chapterMatches = isPillarRequest || generatedTopic.includes(requestedChapter);

      if (candidatePillar !== expectedPillar || !chapterMatches) {
        console.warn("Rejected (" + sectionLabel + "): generated topic/chapter classification mismatch", {
          generatedTopic: candidate.topic,
          requestedTopic: topic,
          expectedPillar,
          candidatePillar,
          chapterMatches,
        });
        await logRejected(candidate, "validation", "Topic/chapter mismatch: " + JSON.stringify({ generatedTopic: candidate.topic, requestedTopic: topic, expectedPillar, candidatePillar, chapterMatches }), batch.provider);
        continue;
      }
      const quality = passesDifficultyGate(candidate, difficulty, topic);
      if (!quality.passed) {
        console.warn(`Rejected (${sectionLabel}):`, quality.reason);
        await logRejected(candidate, "validation", quality.reason || "CAT difficulty gate failed.", batch.provider);
        continue;
      }
      const deterministic = validateQuantQuestion(candidate);
      if (!deterministic.valid || deterministic.cat_relevance === "Low") {
        console.warn("Deterministic Quant validator rejected:", deterministic.reasons, deterministic.cat_relevance);
        await logRejected(candidate, "validation", [...deterministic.reasons, "CAT relevance: " + deterministic.cat_relevance].join("; "), batch.provider);
        continue;
      }

      let verifierRawExpression = "";
      let verifierReportedAnswer = "";
      const verifierAttempts: Array<{ provider: string; model: string }> = [];
      try {
        const verification = await verifyGeneratedQuestion(candidate, getApiKeys("GEMINI_API_KEY")[0] || "", deadlineAt - 5000, batch.provider, (provider, model) => { verifierAttempts.push({ provider, model }); recordVerifierAttempt(verifierProvidersUsed, verifierModelsUsed, provider, model); }, (expression, reportedAnswer) => { verifierRawExpression = expression; verifierReportedAnswer = reportedAnswer || ""; });
        if (verification.provider) recordVerifierAttempt(verifierProvidersUsed, verifierModelsUsed, verification.provider, verification.model || "");
        if (!verification.verified) {
          const verifierCounters = { verifierInfraFailures, verifierExpressionParseFailures, verifierMathRejections, verifierAmbiguousRejections };
          incrementVerifierDiagnostic(verifierCounters, verification.status);
          verifierInfraFailures = verifierCounters.verifierInfraFailures;
          verifierExpressionParseFailures = verifierCounters.verifierExpressionParseFailures;
          verifierMathRejections = verifierCounters.verifierMathRejections;
          verifierAmbiguousRejections = verifierCounters.verifierAmbiguousRejections;
          console.warn("Quant verification rejected (" + sectionLabel + "):", verification.reason);
          await logRejected(candidate, "verification", verification.reason || "Independent mathematical verification failed.", batch.provider, verification.reason || "No verifier reason returned.", verification.expression || verifierRawExpression, { evaluatedValue: verification.evaluatedValue, reportedAnswer: verification.reportedAnswer || verifierReportedAnswer, attempts: verifierAttempts });
          continue;
        }
      } catch (err) {
        console.error("Math verification error:", err);
        verifierInfraFailures += 1;
        await logRejected(candidate, "verification", err instanceof Error ? err.message : "Math verification threw an unknown error.", batch.provider, err instanceof Error ? err.message : "Unknown verifier exception.", verifierRawExpression, { reportedAnswer: verifierReportedAnswer, attempts: verifierAttempts });
        continue;
      }

      seenQuestions.add(normText);
      const cleanTopic = candidate.topic.toLowerCase().includes(sectionLabel.toLowerCase())
        ? candidate.topic
        : `${sectionLabel} · ${candidate.topic || topic}`;

      verified.push({
        ...candidate,
        topic: cleanTopic,
        cat_relevance: deterministic.cat_relevance,
      });
    }
  }

  if (verified.length >= targetCount) replacementStopReason = "target_filled";
  else if (replacementStopReason === "not_started" && Date.now() >= deadlineAt - 15_000) replacementStopReason = "deadline_guard";
  else if (replacementStopReason === "not_started" && safetyRounds > maxReplacementRounds) replacementStopReason = "max_replacement_rounds";
  else if (replacementStopReason === "not_started") replacementStopReason = "loop_stopped";
  return {
    questions: verified,
    providers: Array.from(providersUsed),
    diagnostics: { rejectedByStage: rejectionCounts, topReasons: Object.entries(reasonCounts).sort((a,b)=>b[1]-a[1]).slice(0,5).map(([reason,count])=>({reason,count})), rejectedSamples, verifierInfraFailures, verifierExpressionParseFailures, verifierMathRejections, verifierAmbiguousRejections, validationFailures, generatorProviders: Array.from(providersUsed), verifierProviders: Array.from(verifierProvidersUsed), verifierModels: Array.from(verifierModelsUsed), passedCount: verified.length, replacementRoundsAttempted, retainedVerifiedCount: verified.length, remainingSlots: Math.max(0, targetCount - verified.length), replacementStopReason },
  };
}

export async function POST(request: Request) {
  const deadlineAt = Date.now() + 105000;
  try {
    const declaredLength = Number(request.headers.get("content-length") || 0);
    if (declaredLength > 100_000) {
      return NextResponse.json({ error: "Question generation request is too large." }, { status: 413 });
    }
    const rawBody = await request.text();
    if (rawBody.length > 100_000) {
      return NextResponse.json({ error: "Question generation request is too large." }, { status: 413 });
    }
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(rawBody);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Expected an object.");
      body = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
    }
    if (body.topic !== undefined && typeof body.topic !== "string") {
      return NextResponse.json({ error: "Topic must be text." }, { status: 400 });
    }
    if (body.difficulty !== undefined && typeof body.difficulty !== "string") {
      return NextResponse.json({ error: "Difficulty must be text." }, { status: 400 });
    }

    const topic = (body.topic || "Arithmetic").trim().slice(0, 150);
    if (!topic) return NextResponse.json({ error: "Topic is required." }, { status: 400 });

    const requestedCount = Number(body.count ?? 5);

    if (
      !Number.isInteger(requestedCount) ||
      requestedCount < 1 ||
      requestedCount > 50
    ) {
      return NextResponse.json(
        { error: "Question count must be between 1 and 50." },
        { status: 400 }
      );
    }

    const difficulty = (body.difficulty || "CAT Level").trim().slice(0, 80);
    if (!difficulty) return NextResponse.json({ error: "Difficulty is required." }, { status: 400 });

    const geminiKeys = getApiKeys("GEMINI_API_KEY");
    const openRouterKeys = getApiKeys("OPENROUTER_API_KEY");

    const groqKeys = getApiKeys("GROQ_API_KEY");

    if (geminiKeys.length === 0 && groqKeys.length === 0 && openRouterKeys.length === 0) {
      return NextResponse.json(
        {
          error:
            "No AI provider configured. Check GEMINI_API_KEY or OPENROUTER_API_KEY in .env.local.",
        },
        { status: 500 }
      );
    }

    if (topic.toLowerCase() === "full quant") {
      const allocated = allocateWeightedCounts(requestedCount);
      const blueprint = Object.entries(allocated)
        .map(([section, count]) => ({ section, count }))
        .filter((item) => item.count > 0);

      const bandSchedule22: Array<{ section: string; bandDifficulty: string }> = [
        { section: "Arithmetic", bandDifficulty: "Intermediate (Moderate)" },
        { section: "Arithmetic", bandDifficulty: "Intermediate (Moderate)" },
        { section: "Arithmetic", bandDifficulty: "Intermediate (Moderate)" },
        { section: "Algebra", bandDifficulty: "Intermediate (Moderate)" },
        { section: "Algebra", bandDifficulty: "Intermediate (Moderate)" },
        { section: "Geometry", bandDifficulty: "Intermediate (Moderate)" },
        { section: "Number System", bandDifficulty: "Intermediate (Moderate)" },
        { section: "Arithmetic", bandDifficulty: "Moderate-Difficult" },
        { section: "Arithmetic", bandDifficulty: "Moderate-Difficult" },
        { section: "Algebra", bandDifficulty: "Moderate-Difficult" },
        { section: "Algebra", bandDifficulty: "Moderate-Difficult" },
        { section: "Geometry", bandDifficulty: "Moderate-Difficult" },
        { section: "Number System", bandDifficulty: "Moderate-Difficult" },
        { section: "Modern Mathematics", bandDifficulty: "Moderate-Difficult" },
        { section: "Arithmetic", bandDifficulty: "Hard (Difficult)" },
        { section: "Arithmetic", bandDifficulty: "Hard (Difficult)" },
        { section: "Algebra", bandDifficulty: "Hard (Difficult)" },
        { section: "Geometry", bandDifficulty: "Hard (Difficult)" },
        { section: "Number System", bandDifficulty: "Hard (Difficult)" },
        { section: "Modern Mathematics", bandDifficulty: "Hard (Difficult)" },
        { section: "Arithmetic", bandDifficulty: "Advanced (Very Difficult)" },
        { section: "Algebra", bandDifficulty: "Advanced (Very Difficult)" },
      ];

      const results =
        requestedCount === 22
          ? await Promise.all(
              Object.values(
                bandSchedule22.reduce<Record<string, { section: string; difficulty: string; count: number }>>(
                  (acc, item) => {
                    const key = `${item.section}||${item.bandDifficulty}`;
                    if (!acc[key]) {
                      acc[key] = {
                        section: item.section,
                        difficulty: item.bandDifficulty,
                        count: 0,
                      };
                    }
                    acc[key].count += 1;
                    return acc;
                  },
                  {}
                )
              ).map((slot) =>
                generateExactTopicQuestions(slot.section, slot.difficulty, slot.count, deadlineAt)
              )
            )
          : await Promise.all(
              blueprint.map((b) =>
                generateExactTopicQuestions(b.section, difficulty, b.count, deadlineAt)
              )
            );

      const allQuestions: Question[] = [];
      const allProviders = new Set<string>();

      results.forEach((res) => {
        allQuestions.push(...res.questions);
        res.providers.forEach((p) => allProviders.add(p));
      });

      if (allQuestions.length !== requestedCount) {
        throw new Error(
          `Only ${allQuestions.length}/${requestedCount} questions passed topic, CAT-quality and mathematical verification. No incomplete batch was returned; please retry.`
        );
      }

      return NextResponse.json({
        questions: allQuestions,
        provider: Array.from(allProviders).join(" + "),
        verification: "Math PASS + All-5-Chapters CAT Blueprint PASS",
        verifiedCount: allQuestions.length,
        requestedCount,
      });
    }

    const result = await generateExactTopicQuestions(
      topic,
      difficulty,
      requestedCount,
      deadlineAt
    );

    if (result.questions.length !== requestedCount) {
      throw Object.assign(new Error(`Only ${result.questions.length}/${requestedCount} questions passed topic, CAT-quality and mathematical verification. No incomplete batch was returned; please retry.`), { diagnostics: result.diagnostics, generatorProviders: result.providers, passedCount: result.questions.length });
    }

    return NextResponse.json({
      questions: result.questions,
      provider: result.providers.map(value => value.split(" (")[0]).join(" + "),
      model: result.providers.map(value => value.match(/\((.*?) #\d+\)/)?.[1] || value).join(" + "),
      generator: { provider: result.providers.map(value => value.split(" (")[0]).join(" + "), model: result.providers.map(value => value.match(/\((.*?) #\d+\)/)?.[1] || value).join(" + ") },
      verifier: { provider: result.diagnostics.verifierProviders.join(" + "), model: result.diagnostics.verifierModels.join(" + ") },
      diagnostics: result.diagnostics,
      passedCount: result.questions.length,
      verification: "Math PASS + CAT Quality Gate PASS",
      verifiedCount: result.questions.length,
      requestedCount,
    });;
  } catch (error) {
    console.error("Question generation error:", error);

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Question generation failed.",
        diagnostics: error && typeof error === "object" && "diagnostics" in error ? (error as { diagnostics?: unknown }).diagnostics : undefined,
        generator: { provider: error && typeof error === "object" && "generatorProviders" in error && Array.isArray((error as any).generatorProviders) ? (error as any).generatorProviders.map((value: string) => value.split(" (")[0]) : null, model: error && typeof error === "object" && "generatorProviders" in error && Array.isArray((error as any).generatorProviders) ? (error as any).generatorProviders.map((value: string) => value.match(/\((.*?) #\d+\)/)?.[1] || value) : null },
        passedCount: error && typeof error === "object" && "passedCount" in error ? (error as { passedCount?: unknown }).passedCount : 0,
      },
      { status: 500 }
    );
  }
}