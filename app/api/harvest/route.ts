import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { allocateWeightedCounts, classifyQuantPillar, QUANT_PILLAR_WEIGHTS } from "../../../lib/quantTaxonomy";type StoredQuestion = {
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
const MAX_VAULT_SIZE = Math.max(500, Number(process.env.MAX_VAULT_SIZE || 5000));

// Required Full Quant composition: Arithmetic:Algebra:Number System:Geometry:Modern Maths = 8:6:3:3:2.
const SECTION_WEIGHTS: Record<string, number> = { ...QUANT_PILLAR_WEIGHTS };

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

    if (Array.isArray(parsed)) {
      const cleaned = parsed.filter(isCleanQuestion);
      if (cleaned.length > 0) return cleaned;
      if (localSeed.length > 0) {
        await writeBank(localSeed);
        return localSeed;
      }
      return [];
    }

    return localSeed;
  } catch {
    return localSeed;
  }
}

const CONSUMED_REDIS_KEY = "cat_ai_lab:consumed_questions_v1";
const CONSUMED_FINGERPRINTS_KEY = "cat_ai_lab:consumed_question_fingerprints_v1";
const CONSUMED_IDS_KEY = "cat_ai_lab:consumed_question_ids_v1";

const MERGE_BANK_SCRIPT = `
local raw = redis.call("GET", KEYS[1])
local bank = {}
if raw then bank = cjson.decode(raw) end
local incoming = cjson.decode(ARGV[1])
local seen = {}
for _, q in ipairs(bank) do
  if q.id then seen[tostring(q.id)] = true end
end
local added = 0
for _, q in ipairs(incoming) do
  local id = tostring(q.id or "")
  local fingerprint = string.lower((q.question or ""):gsub("%s+", " "))
  local wasConsumed = redis.call("SISMEMBER", KEYS[2], fingerprint) == 1
    or redis.call("SISMEMBER", KEYS[3], id) == 1
  if id ~= "" and not seen[id] and not wasConsumed then
    table.insert(bank, q)
    seen[id] = true
    added = added + 1
  end
end
redis.call("SET", KEYS[1], cjson.encode(bank))
return cjson.encode({ ok = true, total = #bank, added = added })
`;

const CONSUME_BANK_SCRIPT = `
local raw = redis.call("GET", KEYS[1])
if not raw then return cjson.encode({ ok = false, reason = "bank_missing" }) end
local bank = cjson.decode(raw)
local requested = cjson.decode(ARGV[1])
local wanted = {}
for _, id in ipairs(requested) do wanted[tostring(id)] = true end
local selected = {}
local remaining = {}
for _, q in ipairs(bank) do
  local id = tostring(q.id or "")
  if wanted[id] then
    table.insert(selected, q)
    wanted[id] = nil
  else
    table.insert(remaining, q)
  end
end
for _, stillWanted in pairs(wanted) do
  if stillWanted then return cjson.encode({ ok = false, reason = "stale_selection" }) end
end
if #selected ~= #requested then
  return cjson.encode({ ok = false, reason = "duplicate_or_missing_id" })
end
redis.call("SET", KEYS[1], cjson.encode(remaining))
for _, q in ipairs(selected) do
  local fingerprint = string.lower((q.question or ""):gsub("%s+", " "))
  redis.call("SADD", KEYS[3], fingerprint)
  redis.call("SADD", KEYS[4], tostring(q.id or ""))
  redis.call("RPUSH", KEYS[2], cjson.encode({
    id = q.id,
    testId = ARGV[3],
    consumedAt = ARGV[2],
    fingerprint = fingerprint,
    question = q.question,
    chapter = q.chapter,
    topic = q.topic,
    section = q.section,
    record = q
  }))
end
return cjson.encode({ ok = true, questions = selected, total = #remaining })
`;

async function runRedisEval(
  script: string,
  keys: string[],
  args: string[]
): Promise<any> {
  const redis = getRedisConfig();
  if (!redis) throw new Error("Atomic Vault operations require Redis.");
  const command = ["EVAL", script, String(keys.length), ...keys, ...args];
  const res = await fetch(redis.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${redis.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(command),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Redis command failed with HTTP ${res.status}.`);
  const data = await res.json();
  if (typeof data?.result !== "string") {
    throw new Error("Redis returned an unexpected atomic-operation response.");
  }
  return JSON.parse(data.result);
}

async function consumeBankAtomically(
  ids: string[],
  testId: string
): Promise<{ ok: boolean; reason?: string; questions?: StoredQuestion[]; total?: number }> {
  const uniqueIds = Array.from(new Set(ids.map(String).filter(Boolean)));
  if (uniqueIds.length !== ids.length || uniqueIds.length === 0) {
    return { ok: false, reason: "invalid_selection" };
  }
  return runRedisEval(
    CONSUME_BANK_SCRIPT,
    [REDIS_KEY, CONSUMED_REDIS_KEY, CONSUMED_FINGERPRINTS_KEY, CONSUMED_IDS_KEY],
    [JSON.stringify(uniqueIds), new Date().toISOString(), testId]
  );
}

async function writeBank(questions: StoredQuestion[]): Promise<boolean> {
  if (!Array.isArray(questions)) return false;

  const cleaned = questions.filter(isCleanQuestion);
  const redis = getRedisConfig();
  let redisSaved = false;

  if (redis) {
    try {
      const result = await runRedisEval(
        MERGE_BANK_SCRIPT,
        [REDIS_KEY, CONSUMED_FINGERPRINTS_KEY, CONSUMED_IDS_KEY],
        [JSON.stringify(cleaned)]
      );
      redisSaved = Boolean(result?.ok);
    } catch (err) {
      console.error("Redis atomic merge failed:", err);
    }
  }

  try {
    const dir = path.dirname(BANK_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(BANK_PATH, JSON.stringify(cleaned, null, 2), "utf-8");
  } catch {
    // Read-only filesystem fallback.
  }

  return redisSaved;
}

function detectSection(sectionOrTopic: string, chapter?: string): string {
  return classifyQuantPillar({ chapter, topic: sectionOrTopic, section: sectionOrTopic });
}

function getStoredChapterName(q: StoredQuestion): string {
  const chapterClassification = classifyQuantPillar({ chapter: q.chapter });
  const topicClassification = classifyQuantPillar({ topic: q.topic });
  const raw =
    chapterClassification !== "Needs Review"
      ? String(q.chapter || "")
      : topicClassification !== "Needs Review"
        ? String(q.topic || "")
        : String(q.chapter || q.topic || "Needs Review");
  const parts = raw.split(/[-·|:]/).map((part) => part.trim()).filter(Boolean);
  return parts.length > 1 ? parts[parts.length - 1] : raw.trim() || "Needs Review";
}

function getBankStats(bank: StoredQuestion[]) {
  const counts: Record<string, number> = {
    Arithmetic: 0,
    Algebra: 0,
    "Number System": 0,
    Geometry: 0,
    "Modern Mathematics": 0,
    "Data Interpretation & Data Sufficiency": 0,
    "Needs Review": 0,
  };

  const chapterCounts: Record<string, number> = {};
  for (const q of bank) {
    const sec = detectSection(q.topic || q.section || "", q.chapter);
    counts[sec] = (counts[sec] || 0) + 1;

    const chapter = getStoredChapterName(q);
    chapterCounts[chapter] = (chapterCounts[chapter] || 0) + 1;
  }

  const readyForMock = Object.entries(SECTION_WEIGHTS).every(
    ([section, required]) => (counts[section] || 0) >= required
  );

  return {
    total: bank.length,
    counts,
    chapterCounts,
    needsReviewCount: counts["Needs Review"] || 0,
    readyForMock,
  };
}

function sampleBalancedMock(bank: StoredQuestion[], count = 22): StoredQuestion[] {
  const bySection: Record<string, StoredQuestion[]> = {
    Arithmetic: [],
    Algebra: [],
    Geometry: [],
    "Number System": [],
    "Modern Mathematics": [],
  };

  const shuffled = [...bank];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }

  for (const q of shuffled) {
    const sec = detectSection(q.topic || q.section || "", q.chapter);
    if (bySection[sec]) bySection[sec].push(q);
  }

  const requiredCounts = allocateWeightedCounts(count, SECTION_WEIGHTS);
  const selected: StoredQuestion[] = [];
  for (const [section, needed] of Object.entries(requiredCounts)) {
    const pool = bySection[section] || [];
    if (pool.length < needed) return [];
    selected.push(...pool.slice(0, needed));
  }

  return selected.length === count ? selected : [];
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const mode = searchParams.get("mode") || "stats";
  const bank = await readBank();
  const stats = getBankStats(bank);

  if (mode === "mock") {
    if (!stats.readyForMock) {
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
    if (mockQuestions.length !== 22) {
      return NextResponse.json(
        { error: "Vault does not yet have enough correctly classified questions for the required 8:6:3:3:2 Full Quant mix.", total: stats.total, counts: stats.counts, stats },
        { status: 400 }
      );
    }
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
      if (!practice) return true;

      const isFullQuant =
        practice.includes("full quant") ||
        practice.includes("full cat") ||
        practice.includes("mixed");

      const sec = detectSection(q.topic || q.section || "", q.chapter).toLowerCase();
      if (isFullQuant) return CAT_SECTIONS.some((pillar) => pillar.toLowerCase() === sec);

      const normalizedPractice = practice.replace(/^full\s+/i, "").trim();
      const chapter = String(q.chapter || "").toLowerCase();
      const top = String(q.topic || "").toLowerCase();
      return (
        normalizedPractice === sec ||
        normalizedPractice === chapter ||
        top.includes(normalizedPractice) ||
        chapter.includes(normalizedPractice)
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
    chapterCounts: stats.chapterCounts,
    needsReviewCount: stats.needsReviewCount,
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

function getHarvestPlanTargetChapter(
  section: string,
  bank: StoredQuestion[]
): string | null {
  try {
    const planFile = path.join(process.cwd(), "data", "harvest_plan.json");
    if (!fs.existsSync(planFile)) return null;
    const list = JSON.parse(fs.readFileSync(planFile, "utf8"));
    if (!Array.isArray(list)) return null;

    const normalizeChapter = (value: unknown) =>
      String(value || "")
        .toLowerCase()
        .replace(/[–—]/g, "-")
        .replace(/\s+/g, " ")
        .replace(/^(arithmetic|algebra|geometry|number system|modern mathematics)\s*[-·|:]\s*/, "")
        .trim();

    const candidates = list
      .filter((item: any) => classifyQuantPillar({ section: item?.pillar }) === section)
      .map((item: any, index: number) => {
        const chapter = String(item?.chapter || "").trim();
        const key = normalizeChapter(chapter);
        const current = bank.filter((q) => {
          const stored = normalizeChapter(getStoredChapterName(q));
          return stored === key;
        }).length;
        const target = Math.max(1, Number(item?.target || 1));
        return {
          chapter,
          current,
          target,
          deficit: Math.max(0, target - current),
          fillRatio: current / target,
          index,
        };
      })
      .filter((item: any) => item.chapter && item.deficit > 0)
      .sort((a: any, b: any) => a.fillRatio - b.fillRatio || a.current - b.current || a.index - b.index);

    return candidates[0]?.chapter || null;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
const body = await request.json().catch(() => ({} as Record<string, unknown>));
    if (body?.mode === "claim") {
      if (!getRedisConfig()) {
        return NextResponse.json(
          { error: "One-time Vault claims require the connected Redis store." },
          { status: 503 }
        );
      }

      const practice = String(body.practice || "Full Quant").toLowerCase().trim();
      const count = Number(body.count ?? 5);
      if (!Number.isInteger(count) || count < 1 || count > 50) {
        return NextResponse.json({ error: "Question count must be between 1 and 50." }, { status: 400 });
      }

      const bank = await readBank();
      const stats = getBankStats(bank);
      const excludedIds = new Set(Array.isArray(body.excludeIds) ? body.excludeIds.map(String) : []);
      const excludedPrefixes = new Set(
        Array.isArray(body.excludePrefixes)
          ? body.excludePrefixes.map((value: unknown) => String(value).toLowerCase().replace(/\s+/g, " ").slice(0, 75))
          : []
      );

      const seenQuestions = new Set<string>();
      const available = bank.filter((q) => {
        if (excludedIds.has(String(q.id))) return false;
        const prefix = q.question.toLowerCase().replace(/\s+/g, " ").slice(0, 75);
        if (prefix && excludedPrefixes.has(prefix)) return false;
        if (prefix && seenQuestions.has(prefix)) return false;
        if (prefix) seenQuestions.add(prefix);

        const section = detectSection(q.topic || q.section || "", q.chapter).toLowerCase();
        const isFullQuant =
          practice.includes("full quant") ||
          practice.includes("full cat") ||
          practice.includes("mixed");
        if (isFullQuant) return CAT_SECTIONS.some((item) => item.toLowerCase() === section);

        const normalizedPractice = practice.replace(/^full\s+/i, "").trim();
        const chapter = String(q.chapter || "").toLowerCase();
        const topic = String(q.topic || "").toLowerCase();
        return (
          normalizedPractice === section ||
          normalizedPractice === chapter ||
          topic.includes(normalizedPractice) ||
          chapter.includes(normalizedPractice)
        );
      });

      const isFullQuant =
        practice.includes("full quant") ||
        practice.includes("full cat") ||
        practice.includes("mixed");
      let selected: StoredQuestion[];
      if (isFullQuant) {
        selected = sampleBalancedMock(available, count);
      } else {
        const shuffled = [...available];
        for (let i = shuffled.length - 1; i > 0; i -= 1) {
          const j = Math.floor(Math.random() * (i + 1));
          [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
        }
        selected = shuffled.slice(0, count);
      }

      if (selected.length !== count) {
        return NextResponse.json(
          {
            error: "Not enough unused, correctly classified questions are available for this practice configuration.",
            requested: count,
            available: available.length,
            counts: stats.counts,
            chapterCounts: stats.chapterCounts,
          },
          { status: 409 }
        );
      }

      const testId = String(body.testId || `test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
      const consumed = await consumeBankAtomically(selected.map((q) => q.id), testId);
      if (!consumed.ok || !Array.isArray(consumed.questions) || consumed.questions.length !== count) {
        return NextResponse.json(
          { error: "Vault changed during test assembly. No questions were reserved; please retry." },
          { status: 409 }
        );
      }

      const remainingBank = await readBank();
      const updatedStats = getBankStats(remainingBank);
      return NextResponse.json({
        questions: consumed.questions,
        testId,
        provider: "Verified Question Vault (Atomic One-Time Claim)",
        total: updatedStats.total,
        counts: updatedStats.counts,
        chapterCounts: updatedStats.chapterCounts,
        stats: updatedStats,
      });
    }

    if (body?.action === "import" && Array.isArray(body?.questions)) {
      const bank = await readBank();
      const seen = new Set(
        bank.map((q) => String(q.question || "").toLowerCase().replace(/\s+/g, " ").slice(0, 75))
      );
      let added = 0;
      const newItems: StoredQuestion[] = [];
      for (let i = 0; i < body.questions.length; i++) {
        const rawQ = body.questions[i];
        const text = String(rawQ?.question || "").trim();
        const key = text.toLowerCase().replace(/\s+/g, " ").slice(0, 75);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        const optsObj = rawQ?.options && typeof rawQ.options === "object"
          ? {
              A: String(rawQ.options.A || "Option A"),
              B: String(rawQ.options.B || "Option B"),
              C: String(rawQ.options.C || "Option C"),
              D: String(rawQ.options.D || "Option D"),
            }
          : { A: "Option A", B: "Option B", C: "Option C", D: "Option D" };
        newItems.push({
          id: String(rawQ?.id || `book_${Date.now()}_${i}`),
          section: detectSection(String(rawQ?.topic || rawQ?.chapter || rawQ?.section || "")),
          topic: String(rawQ?.topic || rawQ?.chapter || rawQ?.section || "Unclassified").trim(),
          chapter: String(rawQ?.chapter || rawQ?.topic || "").trim() || undefined,
          questionType: String(rawQ?.questionType || "MCQ").toUpperCase() === "TITA" ? "TITA" : "MCQ",
          question: text,
          options: optsObj,
          correctAnswer: (["A", "B", "C", "D"].includes(String(rawQ?.correctAnswer || "A").trim().toUpperCase()) ? String(rawQ?.correctAnswer || "A").trim().toUpperCase() : "A") as "A" | "B" | "C" | "D",
          titaAnswer: String(rawQ?.titaAnswer || ""),
          explanation: String(rawQ?.explanation || "Book practice question.").trim(),
          createdAt: new Date().toISOString(),
        });
        added += 1;
      }
      const merged = [...newItems, ...bank];
      await writeBank(merged);
      return NextResponse.json({ ok: true, added, total: merged.length });
    }

  try {
    let body: {
      mode?: string;
      testId?: string;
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
              .map((q) => String(q?.question || "").toLowerCase().replace(/\s+/g, " ").slice(0, 75))
              .filter(Boolean)
          : []
      );
      const idsToConsume = currentBank
        .filter((q) => {
          if (usedIds.has(String(q.id))) return true;
          const prefix = q.question.toLowerCase().replace(/\s+/g, " ").slice(0, 75);
          return Boolean(prefix && usedPrefixes.has(prefix));
        })
        .map((q) => q.id);

      if (idsToConsume.length === 0) {
        return NextResponse.json({ status: "consumed", removed: 0, total: currentBank.length });
      }

      const consumed = await consumeBankAtomically(
        idsToConsume,
        String(body.testId || `legacy_consume_${Date.now()}`)
      );
      if (!consumed.ok) {
        return NextResponse.json(
          { status: "conflict", message: "The selected questions were already consumed or the Vault changed. Refresh and select again." },
          { status: 409 }
        );
      }

      const remainingBank = await readBank();
      const updatedStats = getBankStats(remainingBank);
      return NextResponse.json({
        status: "consumed",
        removed: consumed.questions?.length || 0,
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
    const targetChapter = getHarvestPlanTargetChapter(prioritySection, bank);
    if (!targetChapter) {
      return NextResponse.json({ status: "chapter_targets_met", harvested: 0, section: prioritySection, total: stats.total, counts: stats.counts, stats });
    }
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

    const updatedStats = getBankStats(bank);
    return NextResponse.json({
      status: added > 0 ? "harvested" : "busy",
      harvested: added,
      persisted,
      section: prioritySection,
      chapter: targetChapter,
      total: updatedStats.total,
      counts: updatedStats.counts,
      chapterCounts: updatedStats.chapterCounts,
      needsReviewCount: updatedStats.needsReviewCount,
      readyForMock: updatedStats.readyForMock,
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
