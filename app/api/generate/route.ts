import { GoogleGenAI } from "@google/genai";
import { NextResponse } from "next/server";
import path from "path";const GEMINI_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash",
];

const OPENROUTER_MODELS = [
  "openrouter/free",
];

type Question = {
  question: string;
  scratchpad_math: string;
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
        ],
      },
    },
  },
  required: ["questions"],
};

const wait = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));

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

type UnknownRecord = Record<string, unknown>;

function asRecord(value: unknown): UnknownRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as UnknownRecord
    : {};
}

function asText(value: unknown): string {
  return typeof value === "string" || typeof value === "number"
    ? String(value).trim()
    : "";
}

function normalizeQuestion(input: unknown, fallbackTopic: string): Question {
  const q = asRecord(input);
  const rawOptions = asRecord(q.options);
  const verification = asRecord(q.verification);
  const options = {
    A: String(rawOptions.A ?? "").replace(/^Option\s*A\s*[:.)-]\s*/i, "").trim(),
    B: String(rawOptions.B ?? "").replace(/^Option\s*B\s*[:.)-]\s*/i, "").trim(),
    C: String(rawOptions.C ?? "").replace(/^Option\s*C\s*[:.)-]\s*/i, "").trim(),
    D: String(rawOptions.D ?? "").replace(/^Option\s*D\s*[:.)-]\s*/i, "").trim(),
  };

  const rawAnswer = String(
    q.correctAnswer ?? q.answer ?? ""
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

  const rawType = String(q.questionType ?? "MCQ").trim().toUpperCase();
  const questionType: "MCQ" | "TITA" = rawType === "TITA" ? "TITA" : "MCQ";

  const expectedStr =
    verification.expected === undefined ||
    verification.expected === null
      ? ""
      : asText(verification.expected).trim();

  const rawTita = String(q.titaAnswer ?? "").trim();
  const titaAnswer =
    rawTita ||
    expectedStr ||
    (answer && options[answer as "A" | "B" | "C" | "D"]
      ? options[answer as "A" | "B" | "C" | "D"]
      : "");

  return {
    question: String(q.question ?? "").trim(),
    scratchpad_math: String(q.scratchpad_math ?? "").trim(),
    questionType,
    options,
    correctAnswer: (["A", "B", "C", "D"].includes(answer)
      ? answer
      : "") as Question["correctAnswer"],
    titaAnswer,
    explanation: String(q.explanation ?? "").trim(),
    topic: String(q.topic ?? fallbackTopic).trim() || fallbackTopic,
    verification: {
      expression: String(verification.expression ?? "").trim(),
      expected: expectedStr,
    },
  };
}

function safeJsonParse(raw: string): unknown {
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

  let parsed: unknown;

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

  const parsedRecord = asRecord(parsed);
  const questions = Array.isArray(parsed) ? parsed : parsedRecord.questions;

  if (!Array.isArray(questions)) {
    throw new Error("AI response does not contain a questions array.");
  }

  return questions.map((item: unknown) => normalizeQuestion(item, fallbackTopic));
}

function isValidQuestion(value: unknown): value is Question {
  const q = asRecord(value);
  const options = asRecord(q.options);
  const verification = asRecord(q.verification);
  if (
    typeof q.question !== "string" ||
    q.question.trim().length === 0 ||
    typeof q.scratchpad_math !== "string" ||
    q.scratchpad_math.trim().length < 25 ||
    typeof q.explanation !== "string" ||
    q.explanation.trim().length === 0 ||
    typeof verification.expression !== "string" ||
    String(verification.expression).trim().length === 0 ||
    typeof verification.expected !== "string" ||
    String(verification.expected).trim().length === 0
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
    typeof options.A !== "string" ||
    String(options.A).trim().length === 0 ||
    typeof options.B !== "string" ||
    String(options.B).trim().length === 0 ||
    typeof options.C !== "string" ||
    String(options.C).trim().length === 0 ||
    typeof options.D !== "string" ||
    String(options.D).trim().length === 0 ||
    (typeof q.correctAnswer !== "string" || !["A", "B", "C", "D"].includes(q.correctAnswer))
  ) {
    return false;
  }

  const rawOpts = [
    String(options.A).trim(),
    String(options.B).trim(),
    String(options.C).trim(),
    String(options.D).trim(),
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

function evaluateArithmeticExpression(source: string): number | null {
  // Deliberately support only numeric arithmetic; never execute model-provided code.
  const tokens = source.match(/(?:\d+(?:\.\d*)?|\.\d+)|\*\*|[()+\-*/^]/g) ?? [];
  const compact = source.replace(/\s+/g, "");
  if (!tokens.length || tokens.join("") !== compact) return null;

  let index = 0;
  const peek = () => tokens[index];
  const consume = (token?: string) => {
    const current = tokens[index];
    if (token && current !== token) throw new Error("Unexpected token");
    index += 1;
    return current;
  };

  const primary = (): number => {
    if (peek() === "+") { consume("+"); return primary(); }
    if (peek() === "-") { consume("-"); return -primary(); }
    if (peek() === "(") {
      consume("(");
      const value = addSub();
      consume(")");
      return value;
    }
    const token = consume();
    if (!token || !/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(token)) {
      throw new Error("Expected a number");
    }
    return Number(token);
  };

  const power = (): number => {
    const left = primary();
    if (peek() === "**" || peek() === "^") {
      consume();
      const right = unary();
      return left ** right;
    }
    return left;
  };

  const unary = (): number => {
    if (peek() === "+") { consume("+"); return unary(); }
    if (peek() === "-") { consume("-"); return -unary(); }
    return power();
  };

  const multiplyDivide = (): number => {
    let value = unary();
    while (peek() === "*" || peek() === "/") {
      const op = consume();
      const right = unary();
      value = op === "*" ? value * right : value / right;
    }
    return value;
  };

  function addSub(): number {
    let value = multiplyDivide();
    while (peek() === "+" || peek() === "-") {
      const op = consume();
      const right = multiplyDivide();
      value = op === "+" ? value + right : value - right;
    }
    return value;
  }

  try {
    const result = addSub();
    if (index !== tokens.length || !Number.isFinite(result)) return null;
    return result;
  } catch {
    return null;
  }
}

async function checkArithmeticConsistency(
  expression: string,
  expected: string
): Promise<{ verified: boolean }> {
  const calcVal = evaluateArithmeticExpression(expression);
  const expectedVal = evaluateArithmeticExpression(expected);
  if (calcVal === null || expectedVal === null) return { verified: false };
  return {
    verified: Math.abs(calcVal - expectedVal) <= 1e-8 * Math.max(1, Math.abs(expectedVal)),
  };
}

async function generateWithGemini(
  prompt: string,
  modelName: string,
  apiKey: string
): Promise<string> {
  const ai = new GoogleGenAI({ apiKey });

  const response = await ai.models.generateContent({
    model: modelName,
    contents: prompt,
    config: {
      responseMimeType: "application/json",
      responseJsonSchema: questionSchema,
      temperature: 0.4,
    },
  });

  if (!response.text) {
    throw new Error("Gemini returned an empty response.");
  }

  return response.text;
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
        max_tokens: 3500,
      }),
      signal: AbortSignal.timeout(180000),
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
  const content = data.choices?.[0]?.message?.content;
  const usedModel = data.model || modelName;

  if (!content || typeof content !== "string" || content.trim().length === 0) {
    throw new Error(`OpenRouter (${modelName}) returned empty content.`);
  }

  return { content, usedModel };
}

async function generateRawBatch(
  prompt: string,
  expectedCount: number,
  fallbackTopic: string
): Promise<GeneratedSet> {
  const geminiKeys = getApiKeys("GEMINI_API_KEY");
  const openRouterKeys = getApiKeys("OPENROUTER_API_KEY");

  const providers: Array<{
    name: string;
    generate: (p: string) => Promise<{ content: string; actualName?: string }>;
    attempts: number;
  }> = [];

  for (let k = 0; k < geminiKeys.length; k++) {
    for (const model of GEMINI_MODELS) {
      providers.push({
        name: `Gemini (${model} #${k + 1})`,
        generate: async (p: string) => ({
          content: await generateWithGemini(p, model, geminiKeys[k]),
        }),
        attempts: 2,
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
        attempts: 3,
      });
    }
  }

  const errors: string[] = [];

  for (const provider of providers) {
    for (let attempt = 0; attempt < provider.attempts; attempt++) {
      try {
        console.log(`Trying ${provider.name}, attempt ${attempt + 1}.`);

        const result = await provider.generate(prompt);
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

        if (attempt < provider.attempts - 1) {
          await wait(message.includes("503") ? 2500 : 1200);
        }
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

function buildPrompt(
  topic: string,
  difficulty: string,
  count: number
): string {
  const calibration = getDifficultyGuidelines(difficulty);
  const { sectionLabel, scopeRule, forbiddenRule, examples } =
    getTopicBlueprints(topic);
  const titaTarget = count === 1 ? 0 : Math.max(1, Math.round(count * 0.3));

  return `You are an IIM CAT Quantitative Aptitude paper setter designing questions for 99+ percentile aspirants. Generate ${count} original, genuine CAT-level questions strictly from ${sectionLabel} (${topic}).

SUBJECT SECTION: ${sectionLabel}
TOPIC BOUNDARY: ${scopeRule}
${forbiddenRule}
DIFFICULTY: ${difficulty} — ${calibration}
FORMAT MIX: Include ${titaTarget} "TITA" (Type-In-The-Answer non-MCQ questions whose exact answer is a clean integer, e.g. "24") and ${count - titaTarget} "MCQ" questions.

BENCHMARK EXAMPLES FOR ${sectionLabel.toUpperCase()} (MATCH THIS SUBJECT & DEPTH, DO NOT COPY NUMBERS):
${examples}

CRITICAL ACCURACY RULES:
1. Every single question MUST test ${sectionLabel} (${topic}). Set "topic" to "${sectionLabel} - <Chapter Name>".
2. SINGLE NUMERICAL ANSWER ONLY: Ask for ONE exact value, NEVER a pair of values. For TITA questions, the final answer MUST be a clean integer!
3. STEP-BY-STEP CONSISTENCY:
  - First solve the problem concisely in "scratchpad_math".
  - Write "verification.expression" using ONLY pure numbers and + - * / ** ( ) (NEVER use round(), abs(), sqrt(), or variable letters).
  - Set "verification.expected" to the exact result of "verification.expression".
  - For MCQ: Put that EXACT same numerical value into ONE option (say "B"), set "correctAnswer": "B", and put 3 DIFFERENT wrong distractor values in A, C, D.
  - For TITA: Put that exact integer in "titaAnswer", and fill A, B, C, D with 4 distinct dummy numbers.
4. Never use double quotes (") inside string values.
5. Write a clear 3-sentence plain-text "explanation" (no LaTeX backslashes).
6. Return ONLY valid JSON matching this structure:

{
  "questions": [
    {
      "topic": "${sectionLabel} - Chapter",
      "questionType": "MCQ",
      "question": "Full CAT-level question text",
      "scratchpad_math": "Step-by-step algebraic solution",
      "verification": {
        "expression": "25 * 4 + 10",
        "expected": "110"
      },
      "options": {
        "A": "100",
        "B": "110",
        "C": "115",
        "D": "120"
      },
      "correctAnswer": "B",
      "titaAnswer": "110",
      "explanation": "Detailed step-by-step solution"
    }
  ]
}`;
}

async function verifyQuestion(q: Question): Promise<boolean> {
  const targetAnswerText =
    q.questionType === "TITA"
      ? q.titaAnswer
      : q.options[q.correctAnswer];

  const expectedParsed = parseNumericOption(q.verification.expected);
  const optionParsed = parseNumericOption(targetAnswerText);

  if (expectedParsed === null || optionParsed === null) {
    return false;
  }

  if (q.questionType === "TITA" && !/^-?\d+$/.test(q.titaAnswer.trim())) {
    return false;
  }

  const expectedCheck = await checkArithmeticConsistency(
    q.verification.expression,
    expectedParsed.primary
  );

  if (expectedCheck?.verified !== true) {
    return false;
  }

  const primaryOptionCheck = await checkArithmeticConsistency(
    q.verification.expression,
    optionParsed.primary
  );

  if (primaryOptionCheck?.verified === true) {
    return true;
  }

  if (optionParsed.altPercent) {
    const altOptionCheck = await checkArithmeticConsistency(
      q.verification.expression,
      optionParsed.altPercent
    );
    if (altOptionCheck?.verified === true) {
      return true;
    }
  }

  return false;
}

function passesDifficultyGate(
  q: Question,
  difficulty: string,
  requestedTopic: string
): { passed: boolean; reason?: string } {
  const text = q.question.trim();
  const lower = text.toLowerCase();
  if (q.scratchpad_math.trim().length < 40) {
    return { passed: false, reason: "Missing or insufficient scratchpad solution." };
  }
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
    const numCues = /(remainder|divisible|divided by|factorial|!|digit|digits|factor|factors|multiple|hcf|lcm|prime|co-prime|coprime|base|cyclicity|unit digit)/i;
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

  if (!isFoundation && (words.length < 18 || text.length < 95)) {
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

async function generateExactTopicQuestions(
  topic: string,
  difficulty: string,
  targetCount: number
): Promise<{ questions: Question[]; providers: string[] }> {
  const verified: Question[] = [];
  const providersUsed = new Set<string>();
  const seenQuestions = new Set<string>();
  const { sectionLabel } = getTopicBlueprints(topic);
  let safetyRounds = 0;

  while (verified.length < targetCount && safetyRounds < 4) {
    safetyRounds += 1;
    const needed = targetCount - verified.length;
    const requestSize = Math.min(needed + 1, 8);
    const prompt = buildPrompt(topic, difficulty, requestSize);

    const batch = await generateRawBatch(prompt, requestSize, sectionLabel);
    providersUsed.add(batch.provider);

    for (const candidate of batch.questions) {
      if (verified.length >= targetCount) break;

      const normText = candidate.question
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
      if (seenQuestions.has(normText)) continue;

      if (!isValidQuestion(candidate)) continue;

      const quality = passesDifficultyGate(candidate, difficulty, topic);
      if (!quality.passed) {
        console.warn(`Rejected (${sectionLabel}):`, quality.reason);
        continue;
      }

      try {
        const mathOk = await verifyQuestion(candidate);
        if (!mathOk) {
          console.warn(`Math rejected (${sectionLabel}):`, {
            question: candidate.question,
            expression: candidate.verification.expression,
            expected: candidate.verification.expected,
          });
          continue;
        }
      } catch (err) {
        console.error("Math verification error:", err);
        continue;
      }

      seenQuestions.add(normText);
      const cleanTopic = candidate.topic.toLowerCase().includes(sectionLabel.toLowerCase())
        ? candidate.topic
        : `${sectionLabel} · ${candidate.topic || topic}`;

      verified.push({
        ...candidate,
        topic: cleanTopic,
      });
    }
  }

  return {
    questions: verified,
    providers: Array.from(providersUsed),
  };
}

export async function POST(request: Request) {
  try {
    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid request body." },
        { status: 400 }
      );
    }

    const requestBody = asRecord(body);
    const topic = String(requestBody.topic || "Arithmetic")
      .trim()
      .slice(0, 150);

    const requestedCount = Number(requestBody.count ?? 5);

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

    const difficulty = String(requestBody.difficulty || "CAT Level").slice(0, 80);

    const geminiKeys = getApiKeys("GEMINI_API_KEY");
    const openRouterKeys = getApiKeys("OPENROUTER_API_KEY");

    if (geminiKeys.length === 0 && openRouterKeys.length === 0) {
      return NextResponse.json(
        {
          error:
            "No AI provider configured. Check GEMINI_API_KEY or OPENROUTER_API_KEY in .env.local.",
        },
        { status: 500 }
      );
    }

    if (topic.toLowerCase() === "full quant") {
      const blueprint =
        requestedCount === 22
          ? [
              { section: "Arithmetic", count: 8 },
              { section: "Algebra", count: 5 },
              { section: "Geometry", count: 4 },
              { section: "Number System", count: 3 },
              { section: "Modern Mathematics", count: 2 },
            ]
          : [
              { section: "Arithmetic", count: Math.max(1, Math.round(requestedCount * 0.36)) },
              { section: "Algebra", count: Math.max(1, Math.round(requestedCount * 0.23)) },
              { section: "Geometry", count: Math.max(1, Math.round(requestedCount * 0.18)) },
              { section: "Number System", count: Math.max(1, Math.round(requestedCount * 0.14)) },
              {
                section: "Modern Mathematics",
                count: Math.max(
                  1,
                  requestedCount -
                    Math.round(requestedCount * 0.36) -
                    Math.round(requestedCount * 0.23) -
                    Math.round(requestedCount * 0.18) -
                    Math.round(requestedCount * 0.14)
                ),
              },
            ].filter((b) => b.count > 0);

      const bandSchedule22: Array<{ section: string; bandDifficulty: string }> = [
        { section: "Arithmetic", bandDifficulty: "Intermediate (Moderate)" },
        { section: "Arithmetic", bandDifficulty: "Intermediate (Moderate)" },
        { section: "Arithmetic", bandDifficulty: "Intermediate (Moderate)" },
        { section: "Algebra", bandDifficulty: "Intermediate (Moderate)" },
        { section: "Algebra", bandDifficulty: "Intermediate (Moderate)" },
        { section: "Geometry", bandDifficulty: "Intermediate (Moderate)" },
        { section: "Geometry", bandDifficulty: "Intermediate (Moderate)" },
        { section: "Number System", bandDifficulty: "Intermediate (Moderate)" },
        { section: "Arithmetic", bandDifficulty: "Moderate-Difficult" },
        { section: "Arithmetic", bandDifficulty: "Moderate-Difficult" },
        { section: "Algebra", bandDifficulty: "Moderate-Difficult" },
        { section: "Geometry", bandDifficulty: "Moderate-Difficult" },
        { section: "Number System", bandDifficulty: "Moderate-Difficult" },
        { section: "Modern Mathematics", bandDifficulty: "Moderate-Difficult" },
        { section: "Arithmetic", bandDifficulty: "Hard (Difficult)" },
        { section: "Arithmetic", bandDifficulty: "Hard (Difficult)" },
        { section: "Algebra", bandDifficulty: "Hard (Difficult)" },
        { section: "Geometry", bandDifficulty: "Hard (Difficult)" },
        { section: "Number System", bandDifficulty: "Hard (Difficult)" },
        { section: "Arithmetic", bandDifficulty: "Advanced (Very Difficult)" },
        { section: "Algebra", bandDifficulty: "Advanced (Very Difficult)" },
        { section: "Modern Mathematics", bandDifficulty: "Advanced (Very Difficult)" },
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
                generateExactTopicQuestions(slot.section, slot.difficulty, slot.count)
              )
            )
          : await Promise.all(
              blueprint.map((b) =>
                generateExactTopicQuestions(b.section, difficulty, b.count)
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
          `Full Quant generation incomplete: verified ${allQuestions.length}/${requestedCount} questions. No partial mock was returned.`
        );
      }

      return NextResponse.json({
        questions: allQuestions,
        provider: Array.from(allProviders).join(" + "),
        verification: "Arithmetic consistency PASS + All-5-Chapters CAT Blueprint PASS",
        verifiedCount: allQuestions.length,
        requestedCount,
      });
    }

    const result = await generateExactTopicQuestions(
      topic,
      difficulty,
      requestedCount
    );

    if (result.questions.length !== requestedCount) {
      throw new Error(
        `Question generation incomplete: verified ${result.questions.length}/${requestedCount}. Please retry rather than using a partial set.`
      );
    }

    return NextResponse.json({
      questions: result.questions,
      provider: result.providers.join(" + "),
      verification: "Arithmetic consistency PASS + CAT Quality Gate PASS",
      verifiedCount: result.questions.length,
      requestedCount,
    });
  } catch (error) {
    console.error("Question generation error:", error);

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Question generation failed.",
      },
      { status: 500 }
    );
  }
}