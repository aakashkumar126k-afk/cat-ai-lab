import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";type StoredQuestion = {
  id: string;
  section: string;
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

const BANK_PATH = path.join(process.cwd(), "data", "verified_bank.json");
const REDIS_KEY = "cat_ai_lab:verified_bank";
const MAX_VAULT_SIZE = 500;

// Official CAT QA weightage ratio (sums to 22 questions per mock)
const SECTION_WEIGHTS: Record<string, number> = {
  Arithmetic: 8,
  Algebra: 5,
  Geometry: 4,
  "Number System": 3,
  "Modern Mathematics": 2,
};

const CAT_SECTIONS = Object.keys(SECTION_WEIGHTS);

function getRedisConfig(): { url: string; token: string } | null {
  const url =
    process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "";
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "";

  if (!url || !token) return null;
  return { url: url.replace(/\/$/, ""), token };
}

function isCleanQuestion(q: any): q is StoredQuestion {
  if (!q || typeof q.question !== "string" || q.question.trim().length === 0) {
    return false;
  }
  const qType = q.questionType === "TITA" ? "TITA" : "MCQ";
  if (qType === "TITA") {
    return Boolean(String(q.titaAnswer ?? "").trim());
  }
  const opts = q.options;
  if (!opts || typeof opts !== "object") return false;
  const vals = [
    String(opts.A ?? "").trim(),
    String(opts.B ?? "").trim(),
    String(opts.C ?? "").trim(),
    String(opts.D ?? "").trim(),
  ];
  if (vals.some((v) => v.length === 0)) return false;
  if (vals.every((v) => v === "0" || v === "0.0")) return false;
  return new Set(vals.map((v) => v.toLowerCase())).size === 4;
}

function readLocalSeedBank(): StoredQuestion[] {
  try {
    if (!fs.existsSync(BANK_PATH)) {
      return [];
    }
    const raw = fs.readFileSync(BANK_PATH, "utf-8");
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isCleanQuestion);
  } catch {
    return [];
  }
}

async function readBank(): Promise<StoredQuestion[]> {
  const redis = getRedisConfig();
  const localSeed = readLocalSeedBank();

  if (!redis) {
    return localSeed;
  }

  try {
    const res = await fetch(redis.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${redis.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(["GET", REDIS_KEY]),
      cache: "no-store",
    });

    if (!res.ok) return localSeed;

    const data = await res.json();
    if (!data?.result) {
      if (localSeed.length > 0) {
        await writeBank(localSeed);
      }
      return localSeed;
    }

    let parsed: unknown = data.result;
    if (typeof parsed === "string") {
      parsed = JSON.parse(parsed);
    }
    if (typeof parsed === "string") {
      parsed = JSON.parse(parsed);
    }

    if (Array.isArray(parsed) && parsed.length > 0) {
      const cleaned = parsed.filter(isCleanQuestion);
      return cleaned.length > 0 ? cleaned : localSeed;
    }

    return localSeed;
  } catch {
    return localSeed;
  }
}

async function writeBank(questions: StoredQuestion[]): Promise<boolean> {
  if (!Array.isArray(questions)) return false;

  const cleaned = questions.filter(isCleanQuestion);
  const redis = getRedisConfig();
  let redisSaved = false;

  if (redis) {
    try {
      const res = await fetch(redis.url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${redis.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(["SET", REDIS_KEY, JSON.stringify(cleaned)]),
      });
      if (res.ok) {
        const data = await res.json();
        redisSaved = data?.result === "OK";
      }
    } catch (err) {
      console.error("Redis write failed:", err);
    }
  }

  try {
    const dir = path.dirname(BANK_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(BANK_PATH, JSON.stringify(cleaned, null, 2), "utf-8");
  } catch {
    // Read-only filesystem fallback
  }

  return redisSaved;
}

function detectSection(sectionOrTopic: string): string {
  const t = String(sectionOrTopic || "").toLowerCase();
  if (t.includes("algebra")) return "Algebra";
  if (t.includes("geometry")) return "Geometry";
  if (t.includes("number")) return "Number System";
  if (t.includes("modern")) return "Modern Mathematics";
  return "Arithmetic";
}

function getBankStats(bank: StoredQuestion[]) {
  const counts: Record<string, number> = {
    Arithmetic: 0,
    Algebra: 0,
    Geometry: 0,
    "Number System": 0,
    "Modern Mathematics": 0,
  };

  for (const q of bank) {
    const sec = detectSection(q.section || q.topic || "");
    counts[sec] = (counts[sec] || 0) + 1;
  }

  return {
    total: bank.length,
    counts,
    readyForMock: bank.length >= 22,
  };
}

function sampleBalancedMock(bank: StoredQuestion[]): StoredQuestion[] {
  const bySection: Record<string, StoredQuestion[]> = {
    Arithmetic: [],
    Algebra: [],
    Geometry: [],
    "Number System": [],
    "Modern Mathematics": [],
  };

  const shuffled = [...bank].sort(() => Math.random() - 0.5);

  for (const q of shuffled) {
    const sec = detectSection(q.section || q.topic || "");
    bySection[sec].push(q);
  }

  const selected: StoredQuestion[] = [];
  const usedIds = new Set<string>();

  for (const [sec, needed] of Object.entries(SECTION_WEIGHTS)) {
    const pool = bySection[sec] || [];
    for (const q of pool.slice(0, needed)) {
      selected.push(q);
      usedIds.add(q.id);
    }
  }

  if (selected.length < 22) {
    for (const q of shuffled) {
      if (selected.length >= 22) break;
      if (!usedIds.has(q.id)) {
        selected.push(q);
        usedIds.add(q.id);
      }
    }
  }

  return selected.slice(0, 22);
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const mode = searchParams.get("mode") || "stats";
  const bank = await readBank();
  const stats = getBankStats(bank);

  if (mode === "mock") {
    if (bank.length < 22) {
      return NextResponse.json(
        {
          error: `Vault currently has ${bank.length}/22 verified questions. Keep harvesting or generate live.`,
          total: stats.total,
          counts: stats.counts,
          stats,
        },
        { status: 400 }
      );
    }

    const mockQuestions = sampleBalancedMock(bank);
    return NextResponse.json({
      questions: mockQuestions,
      provider: "Verified Question Vault (Cloud Synced)",
      total: stats.total,
      counts: stats.counts,
      stats,
    });
  }

  if (mode === "fetch") {
    const practice = (searchParams.get("practice") || "").toLowerCase().trim();
    const count = Math.min(500, Math.max(1, Number(searchParams.get("count") || 5)));
    const excludeRaw = searchParams.get("exclude") || "";
    const excluded = new Set(
      excludeRaw
        .split(/\|\||,/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    );

    const shuffled = [...bank].sort(() => Math.random() - 0.5);
    const filtered = shuffled.filter((q) => {
      const prefix = q.question.toLowerCase().replace(/\s+/g, " ").slice(0, 75);
      if (excluded.has(prefix)) return false;
      if (
        !practice ||
        practice.includes("full quant") ||
        practice.includes("full cat") ||
        practice.includes("mixed")
      ) {
        return true;
      }
      const normalizedPractice = practice.replace(/^full\s+/i, "").trim();
      const sec = detectSection(q.section || q.topic || "").toLowerCase();
      const top = String(q.topic || "").toLowerCase();
      const rawSec = String(q.section || "").toLowerCase();
      return (
        normalizedPractice === sec ||
        top.includes(normalizedPractice) ||
        rawSec.includes(normalizedPractice)
      );
    });

    return NextResponse.json({
      questions: filtered.slice(0, count),
      total: stats.total,
      counts: stats.counts,
      stats,
    });
  }

  return NextResponse.json({
    total: stats.total,
    counts: stats.counts,
    readyForMock: stats.readyForMock,
    stats,
    cloudConnected: Boolean(getRedisConfig()),
  });
}

export async function POST(request: Request) {
  try {
    let body: {
      mode?: string;
      ids?: string[];
      questions?: Array<{ id?: string; question?: string }>;
    } = {};
    try {
      body = await request.json();
    } catch {
      body = {};
    }

    if (body?.mode === "consume") {
      const currentBank = await readBank();
      const usedIds = new Set(Array.isArray(body.ids) ? body.ids.filter(Boolean).map(String) : []);
      const usedPrefixes = new Set(
        Array.isArray(body.questions)
          ? body.questions
              .map((q) =>
                String(q?.question || "")
                  .toLowerCase()
                  .replace(/\s+/g, " ")
                  .slice(0, 75)
              )
              .filter(Boolean)
          : []
      );

      const remainingBank = currentBank.filter((q) => {
        if (usedIds.has(String(q.id))) return false;
        const prefix = q.question.toLowerCase().replace(/\s+/g, " ").slice(0, 75);
        if (prefix && usedPrefixes.has(prefix)) return false;
        return true;
      });

      const removedCount = currentBank.length - remainingBank.length;
      if (removedCount > 0) {
        await writeBank(remainingBank);
      }

      const updatedStats = getBankStats(remainingBank);
      return NextResponse.json({
        status: "consumed",
        removed: removedCount,
        total: updatedStats.total,
        counts: updatedStats.counts,
        stats: updatedStats,
      });
    }

    const bank = await readBank();
    const stats = getBankStats(bank);

    if (bank.length >= MAX_VAULT_SIZE) {
      return NextResponse.json({
        status: "capped",
        harvested: 0,
        total: stats.total,
        counts: stats.counts,
        stats,
      });
    }

    let prioritySection = CAT_SECTIONS[0];
    let lowestFillRatio = Infinity;
    for (const sec of CAT_SECTIONS) {
      const currentCount = stats.counts[sec] ?? 0;
      const weight = SECTION_WEIGHTS[sec] ?? 1;
      const fillRatio = currentCount / weight;
      if (fillRatio < lowestFillRatio) {
        lowestFillRatio = fillRatio;
        prioritySection = sec;
      }
    }

    const origin = new URL(request.url).origin;
    const genRes = await fetch(`${origin}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        topic: prioritySection,
        difficulty: "CAT Level",
        count: 1,
      }),
    });

    const genData = await genRes.json();

    if (!genRes.ok || !Array.isArray(genData.questions) || genData.questions.length === 0) {
      return NextResponse.json(
        {
          status: "busy",
          harvested: 0,
          message: genData.error || "Batch skipped during verification.",
          total: stats.total,
          counts: stats.counts,
          stats,
        },
        { status: 200 }
      );
    }

    const existingPrefixes = new Set(
      bank.map((q) => q.question.toLowerCase().replace(/\s+/g, " ").slice(0, 75))
    );

    let added = 0;
    for (const q of genData.questions) {
      const prefix = String(q.question || "")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .slice(0, 75);

      if (!prefix || existingPrefixes.has(prefix)) continue;

      const candidate: StoredQuestion = {
        id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        section: prioritySection,
        topic: q.topic || prioritySection,
        questionType: q.questionType === "TITA" ? "TITA" : "MCQ",
        question: q.question,
        options: q.options,
        correctAnswer: q.correctAnswer,
        titaAnswer: q.titaAnswer,
        explanation: q.explanation,
        createdAt: new Date().toISOString(),
      };

      if (!isCleanQuestion(candidate)) continue;

      existingPrefixes.add(prefix);
      bank.push(candidate);
      added += 1;
    }

    let persisted = false;
    if (added > 0) {
      persisted = await writeBank(bank);
    }

    const updatedStats = getBankStats(bank);
    return NextResponse.json({
      status: added > 0 ? "harvested" : "busy",
      harvested: added,
      persisted,
      section: prioritySection,
      total: updatedStats.total,
      counts: updatedStats.counts,
      stats: updatedStats,
    });
  } catch (error) {
    return NextResponse.json(
      {
        status: "error",
        harvested: 0,
        error: error instanceof Error ? error.message : "Harvest cycle failed.",
      },
      { status: 500 }
    );
  }
}