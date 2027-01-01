import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { allocateWeightedCounts, classifyQuantPillar, getQuantChapterLabel, QUANT_PILLAR_WEIGHTS } from "../../../lib/quantTaxonomy";
import { checkQuestionDuplicate } from "../../../lib/quantDuplicateChecker";
import { validateQuantQuestion } from "../../../lib/quantQuestionValidator";
import { appendQuantRejectedEntries, createQuantRejectedEntry } from "../../../lib/quantQualityLogger";type StoredQuestion = {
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
  cat_relevance?: "High" | "Medium" | "Low";
  qualityStatus?: string;
};

const BANK_PATH = path.join(process.cwd(), "data", "verified_bank.json");
const REDIS_KEY = "cat_ai_lab:verified_bank_v2";
const HARVESTING_REDIS_KEY = "cat_ai_lab:harvesting_pool_v1";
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
  if (
    !q ||
    typeof q.id !== "string" ||
    !q.id.trim() ||
    typeof q.question !== "string" ||
    q.question.trim().length === 0 ||
    !["MCQ", "TITA"].includes(q.questionType)
  ) {
    return false;
  }

  if (q.questionType === "TITA") {
    return Boolean(String(q.titaAnswer ?? "").trim());
  }

  if (!["A", "B", "C", "D"].includes(q.correctAnswer)) return false;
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

  if (!redis) return localSeed;

  try {
    const res = await fetch(redis.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${redis.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(["GET", REDIS_KEY]),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) throw new Error("Redis HTTP " + res.status);
    const data = await res.json();
    if (data?.error) throw new Error("Redis returned an error while reading the Quant Vault.");

    if (data?.result === null || data?.result === undefined || data?.result === "") {
      if (localSeed.length > 0) {
        const seeded = await writeBank(localSeed);
        if (!seeded) throw new Error("Could not initialize the Redis Quant Vault from its local seed.");
      }
      return localSeed;
    }

    let parsed: unknown = data.result;
    if (typeof parsed === "string") parsed = JSON.parse(parsed);
    if (typeof parsed === "string") parsed = JSON.parse(parsed);
    if (!Array.isArray(parsed)) throw new Error("Stored Quant Vault data is not a valid question array.");

    return parsed.filter(isCleanQuestion);
  } catch (error) {
    console.error("Quant Vault Redis read failed:", error);
    throw new Error("Could not load the Quant Vault from Redis. Please retry; local seed data was not substituted.");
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
local seenFingerprints = {}
for _, q in ipairs(bank) do
  if q.id then seen[tostring(q.id)] = true end
  local fingerprint = string.lower((q.question or ""):gsub("%s+", " "))
  if fingerprint ~= "" then seenFingerprints[fingerprint] = true end
end
local added = 0
for _, q in ipairs(incoming) do
  local id = tostring(q.id or "")
  local fingerprint = string.lower((q.question or ""):gsub("%s+", " "))
  local wasConsumed = redis.call("SISMEMBER", KEYS[2], fingerprint) == 1
    or redis.call("SISMEMBER", KEYS[3], id) == 1
  if id ~= "" and fingerprint ~= "" and not seen[id] and not seenFingerprints[fingerprint] and not wasConsumed then
    table.insert(bank, q)
    seen[id] = true
    seenFingerprints[fingerprint] = true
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
    signal: AbortSignal.timeout(10_000),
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



async function readHarvestingPool(): Promise<StoredQuestion[]> {
  const redis = getRedisConfig();
  if (!redis) throw new Error("Harvesting Pool requires connected Redis.");
  const res = await fetch(redis.url, { method: "POST", headers: { Authorization: `Bearer ${redis.token}`, "Content-Type": "application/json" }, body: JSON.stringify(["GET", HARVESTING_REDIS_KEY]), cache: "no-store", signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error("Could not read the active Harvesting Pool.");
  const data = await res.json();
  if (data?.error) throw new Error("Redis could not read the active Harvesting Pool.");
  if (!data?.result) return [];
  const parsed = typeof data.result === "string" ? JSON.parse(data.result) : data.result;
  if (!Array.isArray(parsed)) throw new Error("Harvesting Pool data is invalid.");
  return parsed.filter(isCleanQuestion);
}

async function addToHarvestingPool(incoming: StoredQuestion[]): Promise<{ added: number; total: number }> {
  const script = `
local raw = redis.call("GET", KEYS[1])
local pool = {}
if raw then pool = cjson.decode(raw) end
local bankRaw = redis.call("GET", KEYS[2])
local bank = {}
if bankRaw then bank = cjson.decode(bankRaw) end
local seen = {}
for _, q in ipairs(pool) do seen[string.lower((q.question or ""):gsub("%s+", " "))] = true end
for _, q in ipairs(bank) do seen[string.lower((q.question or ""):gsub("%s+", " "))] = true end
local incoming = cjson.decode(ARGV[1])
local added = 0
for _, q in ipairs(incoming) do
 local fp = string.lower((q.question or ""):gsub("%s+", " "))
 if fp ~= "" and not seen[fp] and #pool < 500 then table.insert(pool, q); seen[fp] = true; added = added + 1 end
end
redis.call("SET", KEYS[1], cjson.encode(pool))
return cjson.encode({added = added, total = #pool})
`;
  return runRedisEval(script, [HARVESTING_REDIS_KEY, REDIS_KEY], [JSON.stringify(incoming)]);
}

async function saveHarvestingPool(): Promise<{ ok: boolean; added: number; total: number; harvestingTotal?: number }> {
  const script = `
local poolRaw = redis.call("GET", KEYS[1])
local bankRaw = redis.call("GET", KEYS[2])
local pool = {}
local bank = {}
if poolRaw then pool = cjson.decode(poolRaw) end
if bankRaw then bank = cjson.decode(bankRaw) end
local seenIds = {}
local seenFp = {}
for _, q in ipairs(bank) do seenIds[tostring(q.id or "")] = true; seenFp[string.lower((q.question or ""):gsub("%s+", " "))] = true end
if #pool < 500 then return cjson.encode({ok = false, reason = "batch_not_ready", harvestingTotal = #pool}) end
local added = 0
for _, q in ipairs(pool) do
 local id = tostring(q.id or "")
 local fp = string.lower((q.question or ""):gsub("%s+", " "))
 if id ~= "" and fp ~= "" and not seenIds[id] and not seenFp[fp] then table.insert(bank, q); seenIds[id] = true; seenFp[fp] = true; added = added + 1 end
end
redis.call("SET", KEYS[2], cjson.encode(bank))
redis.call("SET", KEYS[1], "[]")
return cjson.encode({ok = true, added = added, total = #bank})
`;
  return runRedisEval(script, [HARVESTING_REDIS_KEY, REDIS_KEY], []);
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

function detectSection(sectionOrTopic: string, chapter?: string, questionText?: string): string {
  return classifyQuantPillar({ chapter, topic: sectionOrTopic, section: sectionOrTopic, questionText }) ?? "";
}

function getStoredChapterName(q: StoredQuestion): string {
  return getQuantChapterLabel({ chapter: q.chapter, topic: q.topic, questionText: q.question });
}

function getBankStats(bank: StoredQuestion[]) {
  const counts: Record<string, number> = {
    Arithmetic: 0,
    Algebra: 0,
    "Number System": 0,
    Geometry: 0,
    "Modern Mathematics": 0,
  };

  const chapterCounts: Record<string, number> = {};
  for (const q of bank) {
    const sec = detectSection(q.topic || q.section || "", q.chapter, q.question);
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
    const sec = detectSection(q.topic || q.section || "", q.chapter, q.question);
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
  const harvesting = await readHarvestingPool();
  const combined = [...bank, ...harvesting];
  const stats = getBankStats(bank);

  if (mode === "harvest-stats") return NextResponse.json({ savedTotal: bank.length, harvestingTotal: harvesting.length, saveReady: harvesting.length >= 500, harvestingCounts: getBankStats(harvesting).counts, harvestingChapterCounts: getBankStats(harvesting).chapterCounts });

  if (mode === "mock") {
    const combinedStats = getBankStats(combined);
    if (!combinedStats.readyForMock) {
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

    const mockQuestions = sampleBalancedMock(combined);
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

    const shuffled = [...combined].sort(() => Math.random() - 0.5);
    const filtered = shuffled.filter((q) => {
      const prefix = q.question.toLowerCase().replace(/\s+/g, " ").slice(0, 75);
      if (excluded.has(prefix)) return false;
      if (!practice) return true;

      const isFullQuant =
        practice.includes("full quant") ||
        practice.includes("full cat") ||
        practice.includes("mixed");

      const sec = detectSection(q.topic || q.section || "", q.chapter, q.question).toLowerCase();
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

    if (candidates[0]?.chapter) return candidates[0].chapter;
    const balancedChapters = list
      .filter((item: any) => classifyQuantPillar({ section: item?.pillar }) === section)
      .map((item: any, index: number) => {
        const chapter = String(item?.chapter || "").trim();
        const key = normalizeChapter(chapter);
        const current = bank.filter((q) => normalizeChapter(getStoredChapterName(q)) === key).length;
        return { chapter, current, index };
      })
      .filter((item: any) => item.chapter)
      .sort((a: any, b: any) => a.current - b.current || a.index - b.index);
    return balancedChapters[0]?.chapter || null;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength > 1_500_000) {
    return NextResponse.json({ error: "Harvest request is too large (maximum 1.5 MB)." }, { status: 413 });
  }
  const rawBody = await request.text();
  if (rawBody.length > 1_500_000) {
    return NextResponse.json({ error: "Harvest request is too large (maximum 1.5 MB)." }, { status: 413 });
  }
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = rawBody ? JSON.parse(rawBody) : {};
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Expected an object.");
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid harvest JSON request body." }, { status: 400 });
  }
    if (body?.mode === "save-harvest") {
      const result = await saveHarvestingPool();
      if (!result.ok) return NextResponse.json({ error: "The harvesting batch must reach 500 verified questions before it can be saved.", harvestingTotal: result.harvestingTotal || 0 }, { status: 409 });
      const saved = await readBank();
      return NextResponse.json({ status: "saved", added: result.added, total: saved.length, harvestingTotal: 0, stats: getBankStats(saved) });
    }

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
      const harvesting = await readHarvestingPool();
      const combined = [...bank, ...harvesting];
      const stats = getBankStats(bank);
      const excludedIds = new Set(Array.isArray(body.excludeIds) ? body.excludeIds.map(String) : []);
      const excludedPrefixes = new Set(
        Array.isArray(body.excludePrefixes)
          ? body.excludePrefixes.map((value: unknown) => String(value).toLowerCase().replace(/\s+/g, " ").slice(0, 75))
          : []
      );

      const seenQuestions = new Set<string>();
      const available = combined.filter((q) => {
        const quality = validateQuantQuestion(q);
        if (!quality.valid || quality.cat_relevance === "Low") return false;
        if (excludedIds.has(String(q.id))) return false;
        const prefix = q.question.toLowerCase().replace(/\s+/g, " ").slice(0, 75);
        if (prefix && excludedPrefixes.has(prefix)) return false;
        if (prefix && seenQuestions.has(prefix)) return false;
        if (prefix) seenQuestions.add(prefix);

        const section = detectSection(q.topic || q.section || "", q.chapter, q.question).toLowerCase();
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
      return NextResponse.json({
        questions: selected,
        testId,
        provider: "Saved Question Bank + Active Harvesting Pool (non-destructive)",
        total: bank.length,
        harvestingTotal: harvesting.length,
        counts: stats.counts,
        chapterCounts: stats.chapterCounts,
        stats,
      });
    }

    if (body?.action === "import" && Array.isArray(body?.questions)) {
      if (body.questions.length > 500) {
        return NextResponse.json({ error: "Import is limited to 500 questions per request." }, { status: 400 });
      }

      const bank = await readBank();
      // Match the Vault's full-question fingerprint. A 75-character prefix
      // incorrectly discarded distinct questions sharing a common opening.
      const fingerprint = (value: string) => value.toLowerCase().replace(/\s+/g, " ").trim();
      const seen = new Set(bank.map((q) => fingerprint(q.question)));
      let added = 0;
      const newItems: StoredQuestion[] = [];
      let invalid = 0;

      for (let i = 0; i < body.questions.length; i += 1) {
        const rawQ = body.questions[i];
        const text = String(rawQ?.question || "").trim();
        const questionFingerprint = fingerprint(text);
        if (!questionFingerprint || seen.has(questionFingerprint)) continue;

        const rawType = String(rawQ?.questionType ?? "").trim().toUpperCase();
        // Imports must declare their question format explicitly; do not silently
        // reinterpret missing metadata as an MCQ.
        if (rawType !== "MCQ" && rawType !== "TITA") {
          invalid += 1;
          continue;
        }

        const questionType = rawType as "MCQ" | "TITA";
        const rawOptions = rawQ?.options;
        const options = {
          A: String(Array.isArray(rawOptions) ? rawOptions[0] : rawOptions?.A ?? "").trim(),
          B: String(Array.isArray(rawOptions) ? rawOptions[1] : rawOptions?.B ?? "").trim(),
          C: String(Array.isArray(rawOptions) ? rawOptions[2] : rawOptions?.C ?? "").trim(),
          D: String(Array.isArray(rawOptions) ? rawOptions[3] : rawOptions?.D ?? "").trim(),
        };
        const correctAnswer = String(rawQ?.correctAnswer || "").trim().toUpperCase();
        const titaAnswer = String(rawQ?.titaAnswer || "").trim();

        if (
          (questionType === "MCQ" &&
            (!["A", "B", "C", "D"].includes(correctAnswer) ||
              Object.values(options).some((value) => !value) ||
              new Set(Object.values(options).map((value) => value.toLowerCase())).size !== 4)) ||
          (questionType === "TITA" && !titaAnswer)
        ) {
          invalid += 1;
          continue;
        }

        const topic = String(rawQ?.topic || rawQ?.chapter || rawQ?.section || "").trim();
        const chapter = String(rawQ?.chapter || "").trim() || undefined;
        const classifiedSection = classifyQuantPillar({ topic, chapter, questionText: text });
        if (!classifiedSection) { invalid += 1; continue; }
        const candidate: StoredQuestion = {
          id: String(rawQ?.id || `book_${Date.now()}_${i}`),
          section: classifiedSection,
          topic,
          chapter,
          questionType,
          question: text,
          options,
          correctAnswer: (questionType === "TITA" ? "A" : correctAnswer) as "A" | "B" | "C" | "D",
          titaAnswer,
          explanation: String(rawQ?.explanation || "").trim(),
          createdAt: new Date().toISOString(),
        };

        if (!isCleanQuestion(candidate)) {
          invalid += 1;
          continue;
        }
        const quality = validateQuantQuestion(candidate);
        if (!quality.valid || quality.cat_relevance === "Low") {
          invalid += 1;
          continue;
        }
        candidate.cat_relevance = quality.cat_relevance;
        const activePool = getRedisConfig() ? await readHarvestingPool() : [];
        const duplicate = checkQuestionDuplicate(candidate, [bank, activePool, readLocalSeedBank(), newItems]);
        if (duplicate.duplicate) {
          invalid += 1;
          continue;
        }

        seen.add(questionFingerprint);
        newItems.push(candidate);
        added += 1;
      }

      if (invalid > 0) {
        return NextResponse.json(
          { error: `Import rejected: ${invalid} question(s) have missing or invalid options/answers. No questions were saved.`, invalid },
          { status: 400 }
        );
      }

      const merged = [...newItems, ...bank];
      const persisted = await writeBank(merged);
      if (!persisted) {
        return NextResponse.json(
          { error: "Import was not persisted to the connected Vault. No success was reported; please check Redis and retry." },
          { status: 503 }
        );
      }
      return NextResponse.json({ ok: true, added, total: merged.length });
    }

  try {
    if (body?.mode === "consume") {
      const currentBank = await readBank();
      const usedIds = new Set(Array.isArray(body.ids) ? body.ids.filter(Boolean).map(String) : []);
      const usedPrefixes = new Set(
        Array.isArray(body.questions)
          ? body.questions
              .map((q: { question?: string }) => String(q?.question || "").toLowerCase().replace(/\s+/g, " ").slice(0, 75))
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
    const harvesting = await readHarvestingPool();
    const combined = [...bank, ...harvesting];
    const stats = getBankStats(bank);

    if (harvesting.length >= 500) {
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
    const targetChapter = getHarvestPlanTargetChapter(prioritySection, combined);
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
      signal: AbortSignal.timeout(190_000),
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

    const questionFingerprint = (value: string) =>
      value.toLowerCase().replace(/\s+/g, " ").trim();
    const existingFingerprints = new Set(combined.map((q) => questionFingerprint(q.question)));

    let added = 0;
    for (const q of genData.questions) {
      const text = typeof q?.question === "string" ? q.question.trim() : "";
      const fingerprint = questionFingerprint(text);
      if (!fingerprint || existingFingerprints.has(fingerprint)) continue;

      const rawType = String(q?.questionType ?? "").trim().toUpperCase();
      if (rawType !== "MCQ" && rawType !== "TITA") continue;

      const candidate: StoredQuestion = {
        id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        section: prioritySection,
        topic: (q.topic && q.topic !== prioritySection) ? q.topic : targetChapter,
        chapter: targetChapter,
        questionType: rawType as "MCQ" | "TITA",
        question: text,
        options: q.options,
        correctAnswer: q.correctAnswer,
        titaAnswer: q.titaAnswer,
        explanation: q.explanation,
        createdAt: new Date().toISOString(),
      };

      if (!isCleanQuestion(candidate)) continue;
      const quality = validateQuantQuestion(candidate);
      if (!quality.valid || quality.cat_relevance === "Low") continue;
      candidate.cat_relevance = quality.cat_relevance;
      const duplicate = checkQuestionDuplicate(candidate, [combined, readLocalSeedBank(), harvesting.slice(-added)]);
      if (duplicate.duplicate) continue;

      existingFingerprints.add(fingerprint);
      harvesting.push(candidate);
      added += 1;
    }

    let persisted = false;
    if (added > 0) {
      const result = await addToHarvestingPool(harvesting.slice(-added));
      persisted = result.added === added;
      if (!persisted) {
        try { await appendQuantRejectedEntries(harvesting.slice(-added).map((q) => createQuantRejectedEntry({ question: q.question, failureStage: "persistence", reason: "Redis did not confirm the Harvesting Pool write; question was not reported as saved.", topic: q.topic, provider: String(genData.provider || "unknown"), model: String(genData.provider || "unknown") }))); } catch (error) { console.error("Persistence rejection log write failed:", error); }
        return NextResponse.json({ status: "persistence_failed", harvested: 0, message: "Harvesting Pool save was not confirmed. Retry safely.", total: stats.total, counts: stats.counts, stats }, { status: 503 });
      }
    }

    const updatedStats = getBankStats(bank);
    return NextResponse.json({
      status: added > 0 ? "harvested" : "busy",
      harvested: added,
      persisted,
      section: prioritySection,
      chapter: targetChapter,
      total: updatedStats.total,
      harvestingTotal: harvesting.length,
      saveReady: harvesting.length >= 500,
      counts: updatedStats.counts,
      chapterCounts: updatedStats.chapterCounts,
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
  return NextResponse.json(
    {
      ok: false,
      error: "Vault reset is disabled to protect saved questions. Use an explicitly approved archive/maintenance workflow instead.",
    },
    { status: 405 }
  );
}
