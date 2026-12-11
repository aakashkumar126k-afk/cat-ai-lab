import { GoogleGenAI } from "@google/genai";
import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";

const GEMINI_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash",
];

const OPENROUTER_MODELS = [
  "openrouter/free",
];

const SECTIONS = [
  "Arithmetic",
  "Algebra",
  "Geometry",
  "Number System",
  "Modern Mathematics",
] as const;

type SectionName = (typeof SECTIONS)[number];

export type StoredQuestion = {
  id: string;
  section: SectionName;
  topic: string;
  questionType: "MCQ" | "TITA";
  question: string;
  options: {
    A: string;
    B: string;
    C: string;
    D: string;
  };
  correctAnswer: "A" | "B" | "C" | "D";
  titaAnswer: string;
  explanation: string;
  createdAt: string;
};

const BANK_DIR = path.join(process.cwd(), "data");
const BANK_FILE = path.join(BANK_DIR, "verified_bank.json");

function readBank(): StoredQuestion[] {
  try {
    if (!fs.existsSync(BANK_FILE)) {
      return [];
    }
    const raw = fs.readFileSync(BANK_FILE, "utf-8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeBank(questions: StoredQuestion[]) {
  try {
    if (!fs.existsSync(BANK_DIR)) {
      fs.mkdirSync(BANK_DIR, { recursive: true });
    }
    fs.writeFileSync(BANK_FILE, JSON.stringify(questions, null, 2), "utf-8");
  } catch (err) {
    console.error("Failed to write verified_bank.json:", err);
  }
}

function getSectionCounts(bank: StoredQuestion[]): Record<SectionName, number> {
  const counts: Record<SectionName, number> = {
    Arithmetic: 0,
    Algebra: 0,
    Geometry: 0,
    "Number System": 0,
    "Modern Mathematics": 0,
  };
  for (const q of bank) {
    if (counts[q.section] !== undefined) {
      counts[q.section] += 1;
    }
  }
  return counts;
}

const questionSchema = {
  type: "OBJECT",
  properties: {
    questions: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          topic: { type: "STRING" },
          questionType: { type: "STRING", enum: ["MCQ", "TITA"] },
          question: { type: "STRING" },
          scratchpad_math: { type: "STRING" },
          verification: {
            type: "OBJECT",
            properties: {
              expression: { type: "STRING" },
              expected: { type: "STRING" },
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
          correctAnswer: { type: "STRING", enum: ["A", "B", "C", "D"] },
          titaAnswer: { type: "STRING" },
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

function getApiKeys(envVarName: string): string[] {
  const raw = process.env[envVarName] || "";
  return raw
    .split(",")
    .map((k) => k.trim())
    .filter((k) => k.length > 0);
}

function getSectionPrompt(section: SectionName, count: number): string {
  const blueprints: Record<SectionName, { scope: string; chapters: string; example: string }> = {
    Arithmetic: {
      scope: "STRICTLY Arithmetic (Percentages, Profit & Loss, Dishonest Dealer, SI/CI, Ratio & Proportion, Mixtures & Alligation, Averages, Time Speed & Distance, Circular Tracks, Time & Work, Pipes & Cisterns).",
      chapters: "Percentages | Profit & Loss | Simple & Compound Interest | Ratio & Proportion | Averages | Mixtures & Alligation | Time, Speed & Distance | Time & Work | Pipes & Cisterns | Partnership",
      example: `"A dishonest milkman mixes water with pure milk in the ratio 1:4 and claims to sell at cost price, but his scale dispenses 850 ml instead of 1000 ml. If he gives a 10% discount on a 25% markup over pure milk cost, what is his overall profit percentage?"`,
    },
    Algebra: {
      scope: "STRICTLY Algebra (Quadratic Equations & integer roots, Modulus & Inequalities, Logarithms, Functions & Graphs, AM-GM Maxima-Minima, Arithmetic & Geometric Progressions). NO Arithmetic word problems.",
      chapters: "Linear & Quadratic Equations | Inequalities | Functions & Graphs | Logarithms | Sequences & Series",
      example: `"The sum of the squares of the roots of x^2 - (k + 3)x + (2k + 1) = 0 is 29. If both roots are real and distinct, what is the sum of all possible integer values of k?"`,
    },
    Geometry: {
      scope: "STRICTLY Geometry & Mensuration (Similar Triangles, Area Ratios, Inradius/Circumradius, Circles, Chords, Tangents, Cyclic Quadrilaterals, Polygons, 2D & 3D Mensuration). NO Arithmetic word problems.",
      chapters: "Lines & Angles | Triangles | Circles | Quadrilaterals & Polygons | Mensuration (2D & 3D)",
      example: `"In triangle ABC, points D and E lie on sides AB and AC such that AD:DB = 2:3 and AE:EC = 3:4. If the area of triangle ADE is 36 sq cm, what is the area of quadrilateral DBCE in sq cm?"`,
    },
    "Number System": {
      scope: "STRICTLY Number System (Euler/Fermat Remainders, Divisibility Rules, Unit & Last Two Digits Cyclicity, Highest Power in Factorials, Number & Sum of Factors, HCF & LCM). NO Arithmetic word problems.",
      chapters: "Divisibility Rules | Remainders | Factors & Multiples | Unit Digit & Last Two Digits | HCF & LCM",
      example: `"How many positive integers n less than 500 leave a remainder of 4 when divided by 7, and a remainder of 3 when divided by 11?"`,
    },
    "Modern Mathematics": {
      scope: "STRICTLY Modern Mathematics (Permutations & Combinations, Distribution of Identical/Distinct Objects, Derangements, Conditional Probability, 2-Set & 3-Set Venn Diagram Maxima-Minima). NO Arithmetic word problems.",
      chapters: "Permutations & Combinations | Probability | Set Theory & Venn Diagrams",
      example: `"In how many ways can 12 identical chocolates be distributed among 4 children such that each child receives at least 2 chocolates?"`,
    },
  };

  const bp = blueprints[section];

  return `You are an IIM CAT Quantitative Aptitude paper setter. Generate ${count} original, genuine CAT 99-percentile questions strictly from ${section}.

SUBJECT: ${section}
SCOPE: ${bp.scope}
ALLOWED CHAPTER NAMES FOR "topic" FIELD: ${bp.chapters}
FORMAT MIX: Include 1 "TITA" (Type-In-The-Answer with clean integer titaAnswer) and ${Math.max(1, count - 1)} "MCQ" questions.

EXAMPLE STYLE: ${bp.example}

STRICT RULES:
1. Set "topic" to one of the exact chapter names listed above.
2. Solve concisely in "scratchpad_math" FIRST.
3. "verification.expression" must use ONLY pure numbers and + - * / ** ( ) (no sqrt, round, abs, or letters).
4. "verification.expected" must match the exact numerical value of "verification.expression" AND options[correctAnswer] (for MCQ) or titaAnswer (for TITA).
5. Never use double quotes (") inside string values. Output ONLY valid raw JSON.`;
}

function evaluateMath(expression: string, expected: string): boolean {
  try {
    let cleanedExp = expected
      .trim()
      .replace(/^(rs\.?|inr|usd)\s*/i, "")
      .replace(/[₹$,]/g, "")
      .replace(
        /\s*(years?|yrs?|months?|days?|hours?|hrs?|minutes?|mins?|seconds?|secs?|km\/hr|kmph|m\/s|km|meters?|m|sq\.?\s*cm|sq\.?\s*m|cm|mm|kg|grams?|g|litres?|liters?|l|ml|units?|ways?|integers?|solutions?|pairs?|profit|loss|discount|increase|decrease|more|less)\s*$/i,
        ""
      )
      .trim();

    let isPercent = false;
    if (cleanedExp.endsWith("%")) {
      isPercent = true;
      cleanedExp = cleanedExp.slice(0, -1).trim();
    }

    if (!/^[0-9+\-*/().\s^]+$/.test(expression) || !/^[0-9+\-*/().\s^]+$/.test(cleanedExp)) {
      return false;
    }

    const calcVal = Function(`"use strict"; return (${expression.replace(/\^/g, "**")});`)();
    const expVal = Function(`"use strict"; return (${cleanedExp.replace(/\^/g, "**")});`)();

    if (typeof calcVal !== "number" || typeof expVal !== "number" || !isFinite(calcVal) || !isFinite(expVal)) {
      return false;
    }

    if (Math.abs(calcVal - expVal) < 1e-3) return true;
    if (isPercent && Math.abs(calcVal - expVal / 100) < 1e-4) return true;
    return false;
  } catch {
    return false;
  }
}

function safeJsonParse(raw: string): any {
  const withoutThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, "");
  const cleaned = withoutThink.replace(/```json/gi, "").replace(/```/g, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start === -1 || end <= start) throw new Error("Invalid JSON");
    const slice = cleaned
      .slice(start, end + 1)
      .replace(/\\(?!["\\/bfnrtu])/g, "\\\\")
      .replace(/[\u0000-\u0019]+/g, " ");
    return JSON.parse(slice);
  }
}

async function fetchBatchFromAI(prompt: string): Promise<{ questions: any[]; provider: string }> {
  const geminiKeys = getApiKeys("GEMINI_API_KEY");
  const openRouterKeys = getApiKeys("OPENROUTER_API_KEY");
  const errors: string[] = [];

  for (let k = 0; k < geminiKeys.length; k++) {
    for (const model of GEMINI_MODELS) {
      try {
        const ai = new GoogleGenAI({ apiKey: geminiKeys[k] });
        const response = await ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            responseMimeType: "application/json",
            responseJsonSchema: questionSchema,
            temperature: 0.45,
          },
        });
        if (!response.text) throw new Error("Empty Gemini text");
        const parsed = safeJsonParse(response.text);
        if (Array.isArray(parsed?.questions) && parsed.questions.length > 0) {
          return { questions: parsed.questions, provider: `Gemini (${model})` };
        }
      } catch (e) {
        errors.push(e instanceof Error ? e.message : "Gemini error");
      }
    }
  }

  for (let k = 0; k < openRouterKeys.length; k++) {
    for (const model of OPENROUTER_MODELS) {
      try {
        const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${openRouterKeys[k]}`,
            "HTTP-Referer": "http://localhost:3000",
            "X-Title": "CAT AI LAB Harvester",
          },
          body: JSON.stringify({
            model,
            messages: [
              {
                role: "system",
                content:
                  "You are an IIM CAT Quant paper setter. Output ONLY valid raw JSON matching the requested schema.",
              },
              { role: "user", content: prompt },
            ],
            temperature: 0.4,
          }),
          signal: AbortSignal.timeout(90000),
        });

        if (!res.ok) throw new Error(`OpenRouter status ${res.status}`);
        const data = await res.json();
        const msg = data.choices?.[0]?.message;
        const text =
          (typeof msg?.content === "string" && msg.content.trim().length > 0
            ? msg.content
            : typeof msg?.reasoning === "string"
              ? msg.reasoning
              : "") || "";
        if (!text.trim()) throw new Error("Empty OpenRouter content");
        const parsed = safeJsonParse(text);
        if (Array.isArray(parsed?.questions) && parsed.questions.length > 0) {
          return {
            questions: parsed.questions,
            provider: `OpenRouter (${data.model || model})`,
          };
        }
      } catch (e) {
        errors.push(e instanceof Error ? e.message : "OpenRouter error");
      }
    }
  }

  throw new Error(errors.slice(0, 2).join(" | ") || "All AI providers busy");
}

// GET: Returns bank stats or fetches instant questions for a test
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const mode = searchParams.get("mode") || "stats";
  const bank = readBank();
  const counts = getSectionCounts(bank);

  if (mode === "stats") {
    return NextResponse.json({
      total: bank.length,
      counts,
    });
  }

  if (mode === "fetch") {
    const practice = searchParams.get("practice") || "Full Quant";
    const count = Math.min(50, Math.max(1, Number(searchParams.get("count") || 5)));
    const excludeRaw = searchParams.get("exclude") || "";
    const excludedIds = new Set(excludeRaw.split(",").filter(Boolean));

    const unseen = bank.filter((q) => !excludedIds.has(q.id));
    const pool = unseen.length >= count ? unseen : bank;

    if (practice.toLowerCase() === "full quant") {
      const weights: Array<{ section: SectionName; target: number }> =
        count === 22
          ? [
              { section: "Arithmetic", target: 8 },
              { section: "Algebra", target: 5 },
              { section: "Geometry", target: 4 },
              { section: "Number System", target: 3 },
              { section: "Modern Mathematics", target: 2 },
            ]
          : [
              { section: "Arithmetic", target: Math.max(1, Math.round(count * 0.36)) },
              { section: "Algebra", target: Math.max(1, Math.round(count * 0.23)) },
              { section: "Geometry", target: Math.max(1, Math.round(count * 0.18)) },
              { section: "Number System", target: Math.max(1, Math.round(count * 0.14)) },
              {
                section: "Modern Mathematics",
                target: Math.max(
                  1,
                  count -
                    Math.round(count * 0.36) -
                    Math.round(count * 0.23) -
                    Math.round(count * 0.18) -
                    Math.round(count * 0.14)
                ),
              },
            ];

      const selected: StoredQuestion[] = [];
      const usedIds = new Set<string>();

      for (const w of weights) {
        const secPool = pool
          .filter((q) => q.section === w.section)
          .sort(() => Math.random() - 0.5);
        for (const q of secPool.slice(0, w.target)) {
          selected.push(q);
          usedIds.add(q.id);
        }
      }

      if (selected.length < count) {
        const extras = pool
          .filter((q) => !usedIds.has(q.id))
          .sort(() => Math.random() - 0.5);
        selected.push(...extras.slice(0, count - selected.length));
      }

      return NextResponse.json({
        questions: selected.slice(0, count),
        totalInBank: bank.length,
        counts,
      });
    }

    if (practice.startsWith("Full ")) {
      const secName = practice.replace("Full ", "").trim();
      const matched = pool
        .filter((q) => q.section.toLowerCase() === secName.toLowerCase())
        .sort(() => Math.random() - 0.5);

      return NextResponse.json({
        questions: matched.slice(0, count),
        totalInBank: bank.length,
        counts,
      });
    }

    const chapterMatched = pool
      .filter((q) => q.topic.toLowerCase().includes(practice.toLowerCase()))
      .sort(() => Math.random() - 0.5);

    return NextResponse.json({
      questions: chapterMatched.slice(0, count),
      totalInBank: bank.length,
      counts,
    });
  }

  return NextResponse.json({ total: bank.length, counts });
}

// POST: Quietly harvests 3 verified questions for the section with the fewest questions
export async function POST() {
  try {
    const bank = readBank();
    const counts = getSectionCounts(bank);

    const minCount = Math.min(...SECTIONS.map((s) => counts[s]));
    if (minCount >= 50) {
      return NextResponse.json({
        status: "capped",
        message: "Verified bank has reached 250+ questions across all 5 sections.",
        total: bank.length,
        counts,
      });
    }

    const targetSection = SECTIONS.reduce(
      (lowest, curr) => (counts[curr] < counts[lowest] ? curr : lowest),
      SECTIONS[0]
    );

    const prompt = getSectionPrompt(targetSection, 3);
    const { questions: rawList, provider } = await fetchBatchFromAI(prompt);

    const existingSnippets = new Set(
      bank.map((q) => q.question.trim().toLowerCase().slice(0, 80))
    );

    let added = 0;

    for (const item of rawList) {
      const qText = String(item?.question ?? "").trim();
      const snippet = qText.toLowerCase().slice(0, 80);
      if (qText.length < 70 || existingSnippets.has(snippet)) continue;

      const qType: "MCQ" | "TITA" =
        String(item?.questionType ?? "MCQ").toUpperCase() === "TITA" ? "TITA" : "MCQ";

      const options = {
        A: String(item?.options?.A ?? "").trim(),
        B: String(item?.options?.B ?? "").trim(),
        C: String(item?.options?.C ?? "").trim(),
        D: String(item?.options?.D ?? "").trim(),
      };

      const ansLetter = String(item?.correctAnswer ?? "A").trim().toUpperCase();
      if (!["A", "B", "C", "D"].includes(ansLetter)) continue;

      const titaVal = String(item?.titaAnswer ?? item?.verification?.expected ?? "").trim();
      if (qType === "TITA" && !/^-?\d+$/.test(titaVal)) continue;

      const expr = String(item?.verification?.expression ?? "").trim();
      const exp = String(item?.verification?.expected ?? "").trim();
      const targetCheck = qType === "TITA" ? titaVal : options[ansLetter as "A" | "B" | "C" | "D"];

      if (!evaluateMath(expr, exp) || !evaluateMath(expr, targetCheck)) {
        continue;
      }

      if (qType === "MCQ") {
        const distinct = new Set([options.A, options.B, options.C, options.D]);
        if (distinct.size < 4) continue;
      }

      bank.push({
        id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        section: targetSection,
        topic: String(item?.topic ?? targetSection).trim() || targetSection,
        questionType: qType,
        question: qText,
        options,
        correctAnswer: ansLetter as "A" | "B" | "C" | "D",
        titaAnswer: titaVal,
        explanation: String(item?.explanation ?? "").trim(),
        createdAt: new Date().toISOString(),
      });

      existingSnippets.add(snippet);
      added += 1;
    }

    if (added > 0) {
      writeBank(bank);
    }

    const updatedCounts = getSectionCounts(bank);

    return NextResponse.json({
      status: "harvested",
      section: targetSection,
      added,
      provider,
      total: bank.length,
      counts: updatedCounts,
    });
  } catch (error) {
    return NextResponse.json(
      {
        status: "busy",
        message: error instanceof Error ? error.message : "Provider busy, will retry quietly.",
      },
      { status: 200 }
    );
  }
}