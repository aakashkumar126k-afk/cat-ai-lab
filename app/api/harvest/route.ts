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
  chapter?: string;
};

const BANK_PATH = path.join(process.cwd(), "data", "verified_bank.json");
const REDIS_KEY = "cat_ai_lab:verified_bank_v2";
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

// Compare the complete normalized stem, not an arbitrary 75-character prefix.
function normalizeQuestionText(value: unknown): string {
  return String(value ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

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
  if (q.questionType === "TITA") {
    return Boolean(String(q.titaAnswer ?? "").trim());
  }
  if (q.questionType !== "MCQ" || !["A", "B", "C", "D"].includes(q.correctAnswer)) {
    return false;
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

  // Local JSON is a development seed only. In a deployed environment with Redis
  // configured, never silently substitute a stale local snapshot for cloud data.
  if (!redis) return localSeed;

  const res = await fetch(redis.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${redis.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(["GET", REDIS_KEY]),
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`Vault cloud read failed (HTTP ${res.status}). No local fallback was used.`);
  }

  const data = await res.json();
  if (data?.result === null || data?.result === undefined) {
    if (localSeed.length > 0) {
      const migrated = await writeBank(localSeed);
      if (!migrated) throw new Error("Vault seed migration could not be persisted to Redis.");
    }
    return localSeed;
  }

  let parsed: unknown = data.result;
  if (typeof parsed === "string") parsed = JSON.parse(parsed);
  if (typeof parsed === "string") parsed = JSON.parse(parsed);
  if (!Array.isArray(parsed)) throw new Error("Vault cloud data has an invalid format.");

  // An intentionally empty cloud bank is valid and must not resurrect stale seed data.
  return parsed.filter(isCleanQuestion);
}

async function writeBank(questions: StoredQuestion[]): Promise<boolean> {
  if (!Array.isArray(questions)) return false;
  const cleaned = questions.filter(isCleanQuestion);
  const redis = getRedisConfig();

  if (redis) {
    try {
      const res = await fetch(redis.url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${redis.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(["SET", REDIS_KEY, JSON.stringify(cleaned)]),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return false;
      const data = await res.json();
      return data?.result === "OK";
    } catch (err) {
      console.error("Redis write failed:", err);
      return false;
    }
  }

  // Local persistence is supported only for local development. Vercel's
  // filesystem is ephemeral/read-only and must never be reported as durable.
  if (process.env.VERCEL) return false;
  try {
    const dir = path.dirname(BANK_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(BANK_PATH, JSON.stringify(cleaned, null, 2), "utf-8");
    return true;
  } catch (err) {
    console.error("Local Vault write failed:", err);
    return false;
  }
}

function detectSection(sectionOrTopic: string): string {
  const t = String(sectionOrTopic || "").toLowerCase();
  if (t.includes("algebra") || t.includes("equation") || t.includes("logarithm") || t.includes("function")) return "Algebra";
  if (t.includes("geometry") || t.includes("mensuration") || t.includes("triangle") || t.includes("circle")) return "Geometry";
  if (t.includes("number system") || t.includes("number properties") || t.includes("divisib") || t.includes("remainder") || t.includes("factor") || t.includes("hcf") || t.includes("lcm") || t.includes("base system")) return "Number System";
  if (t.includes("modern") || t.includes("permutation") || t.includes("combination") || t.includes("probability") || t.includes("venn") || t.includes("set theory")) return "Modern Mathematics";
  if (t.includes("arithmetic") || t.includes("percentage") || t.includes("profit") || t.includes("loss") || t.includes("average") || t.includes("ratio") || t.includes("mixture") || t.includes("time & work") || t.includes("speed") || t.includes("interest")) return "Arithmetic";
  return "Unclassified";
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
    if (Object.prototype.hasOwnProperty.call(counts, sec)) counts[sec] += 1;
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
    if (bySection[sec]) bySection[sec].push(q);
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
      const prefix = normalizeQuestionText(q.question);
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


function getNextPlannedChapter(): { pillar: string; chapter: string; deficit: number } | null {
  try {
    const fsSync = require("fs");
    const pathMod = require("path");
    const planFile = pathMod.join(process.cwd(), "data", "harvest_plan.json");
    if (!fsSync.existsSync(planFile)) return null;
    const list = JSON.parse(fsSync.readFileSync(planFile, "utf8"));
    if (Array.isArray(list) && list.length > 0) return list[0];
  } catch {}
  return null;
}

function getHarvestPlanTargetChapter(section?: string): string {
  try {
    const fsSync = require("fs");
    const pathMod = require("path");
    const planFile = pathMod.join(process.cwd(), "data", "harvest_plan.json");
    if (!fsSync.existsSync(planFile)) return "Percentages";
    const list = JSON.parse(fsSync.readFileSync(planFile, "utf8"));
    if (!Array.isArray(list) || list.length === 0) return "Percentages";
    if (section) {
      const secMatch = list.find((item: any) =>
        detectSection(String(item?.pillar || "")) === detectSection(section)
      );
      if (secMatch?.chapter) return String(secMatch.chapter);
    }
    return String(list[0]?.chapter || "Percentages");
  } catch {
    return "Percentages";
  }
}

export async function POST(request: Request) {
const body = await request.json().catch(() => ({} as Record<string, unknown>));
    if (body?.action === "import" && Array.isArray(body?.questions)) {
      const bank = await readBank();
      const seen = new Set(bank.map((q) => normalizeQuestionText(q.question)));
      let added = 0;
      let rejected = 0;
      let duplicates = 0;
      const newItems: StoredQuestion[] = [];

      for (let i = 0; i < body.questions.length; i++) {
        const rawQ = body.questions[i];
        const question = String(rawQ?.question || "").trim();
        const key = normalizeQuestionText(question);
        if (!key) {
          rejected += 1;
          continue;
        }
        if (seen.has(key)) {
          duplicates += 1;
          continue;
        }

        const questionType = String(rawQ?.questionType || "MCQ").trim().toUpperCase();
        const section = detectSection(String(rawQ?.section || rawQ?.topic || ""));
        const options = rawQ?.options && typeof rawQ.options === "object"
          ? {
              A: String(rawQ.options.A ?? "").trim(),
              B: String(rawQ.options.B ?? "").trim(),
              C: String(rawQ.options.C ?? "").trim(),
              D: String(rawQ.options.D ?? "").trim(),
            }
          : { A: "", B: "", C: "", D: "" };
        const correctAnswer = String(rawQ?.correctAnswer ?? "").trim().toUpperCase();
        const candidate: StoredQuestion = {
          id: String(rawQ?.id || `book_${Date.now()}_${i}`),
          section,
          topic: String(rawQ?.topic || rawQ?.section || "Book Practice").trim(),
          questionType: questionType === "TITA" ? "TITA" : "MCQ",
          question,
          options,
          correctAnswer: correctAnswer as "A" | "B" | "C" | "D",
          titaAnswer: String(rawQ?.titaAnswer || "").trim(),
          explanation: String(rawQ?.explanation || "").trim(),
          createdAt: new Date().toISOString(),
          chapter: String(rawQ?.chapter || rawQ?.topic || "").trim() || undefined,
        };

        if (
          (questionType !== "TITA" && questionType !== "MCQ") ||
          section === "Unclassified" ||
          !isCleanQuestion(candidate)
        ) {
          rejected += 1;
          continue;
        }

        seen.add(key);
        newItems.push(candidate);
        added += 1;
      }

      const merged = [...newItems, ...bank];
      const persisted = added === 0 ? true : await writeBank(merged);
      if (!persisted) {
        return NextResponse.json(
          { ok: false, error: "Vault import was validated but could not be durably saved. No success was reported.", added: 0, rejected, duplicates, persisted: false },
          { status: 503 }
        );
      }
      return NextResponse.json({
        ok: true,
        added,
        rejected,
        duplicates,
        total: merged.length,
        persisted,
      });
    }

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
                  .trim()
              )
              .filter(Boolean)
          : []
      );

      const remainingBank = currentBank.filter((q) => {
        if (usedIds.has(String(q.id))) return false;
      const prefix = normalizeQuestionText(q.question);
        if (prefix && usedPrefixes.has(prefix)) return false;
        return true;
      });

      const removedCount = currentBank.length - remainingBank.length;
      if (removedCount > 0) {
        const persisted = await writeBank(remainingBank);
        if (!persisted) {
          return NextResponse.json(
            { status: "not_persisted", error: "Vault consumption could not be saved; no questions were confirmed as consumed.", removed: 0 },
            { status: 503 }
          );
        }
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
    const targetChapter = getHarvestPlanTargetChapter(prioritySection);
    const genRes = await fetch(`${origin}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        topic: `${prioritySection} - ${targetChapter}`,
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

    const existingPrefixes = new Set(bank.map((item) => normalizeQuestionText(item.question)));

    let added = 0;
    for (const q of genData.questions) {
      const prefix = normalizeQuestionText(q.question);

      if (!prefix || existingPrefixes.has(prefix)) continue;

      const candidate: StoredQuestion = {
        id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        section: prioritySection,
        topic: (q.topic && q.topic !== prioritySection) ? q.topic : targetChapter,
        chapter: targetChapter,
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

    if (added > 0 && !persisted) {
      return NextResponse.json(
        { status: "not_persisted", harvested: 0, persisted: false, message: "Generated question could not be durably saved to the Vault." },
        { status: 503 }
      );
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
      { error: error instanceof Error ? error.message : "Harvest POST failed." },
      { status: 500 }
    );
  }
}

export async function DELETE() {
  try {
    const fsSync = require("fs");
    const pathMod = require("path");
    const dataDir = pathMod.join(process.cwd(), "data");
    const bankFile = pathMod.join(dataDir, "verified_bank.json");

    if (fsSync.existsSync(bankFile)) {
      const ts = new Date().toISOString().replace(/[:.]/g, "-");
      fsSync.copyFileSync(bankFile, pathMod.join(dataDir, `verified_bank.backup_${ts}.json`));
    }

    fsSync.writeFileSync(bankFile, "[]", "utf8");

    // Reset harvest_plan.json back to full deficit if syllabus exists
    const syllabusFile = pathMod.join(dataDir, "syllabus_chapters.json");
    if (fsSync.existsSync(syllabusFile)) {
      const syllabus = JSON.parse(fsSync.readFileSync(syllabusFile, "utf8"));
      const PILLAR_TARGETS: Record<string, number> = {
        "Arithmetic": 180,
        "Algebra": 120,
        "Geometry & Mensuration": 72,
        "Number System & Speed Math": 60,
        "Modern Maths & Trigonometry": 40,
        "Data Interpretation & Data Sufficiency": 28,
      };
      const queue: any[] = [];
      for (const p of syllabus) {
        const perChapter = Math.ceil((PILLAR_TARGETS[p.pillar] || 24) / p.chapters.length);
        for (const ch of p.chapters) {
          queue.push({ pillar: p.pillar, chapter: ch, current: 0, target: perChapter, deficit: perChapter });
        }
      }
      queue.sort((a, b) => b.deficit - a.deficit);
      fsSync.writeFileSync(pathMod.join(dataDir, "harvest_plan.json"), JSON.stringify(queue, null, 2), "utf8");
    }

    return new Response(JSON.stringify({ ok: true, total: 0, message: "Vault reset to 0" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ ok: false, error: err?.message || "Reset failed" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}
