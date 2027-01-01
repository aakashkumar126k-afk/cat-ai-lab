import fs from "fs";
import { NextResponse } from "next/server";
import path from "path";

export type CustomMockQuestion = {
  id: string;
  section: string;
  topic: string;
  questionType: "MCQ" | "TITA";
  question: string;
  options: [string, string, string, string];
  answer: number;
  titaAnswer: string;
  explanation: string;
};

export type SavedCustomMock = {
  id: string;
  name: string;
  createdAt: string;
  durationMinutes: number;
  questions: CustomMockQuestion[];
};

const MOCKS_FILE = path.join(process.cwd(), "data", "custom_mocks.json");

const REDIS_KEY = `cat_ai_lab:custom_mocks_v1`;

function getRedisConfig(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "";
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "";
  if (!url || !token) return null;
  return { url: url.replace(/\/$/, ""), token };
}

function readLocalMocks(): SavedCustomMock[] {
  try {
    if (!fs.existsSync(/*turbopackIgnore: true*/ MOCKS_FILE)) return [];
    const raw = fs.readFileSync(/*turbopackIgnore: true*/ MOCKS_FILE, "utf-8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function readMocks(): Promise<SavedCustomMock[]> {
  const redis = getRedisConfig();
  const localSeed = readLocalMocks();
  if (!redis) return localSeed;
  try {
    const res = await fetch(redis.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${redis.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(["GET", REDIS_KEY]),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error("Redis HTTP " + res.status);
    const data = await res.json();
    if (data?.error) throw new Error(String(data.error));
    if (data?.result === null || data?.result === undefined || data?.result === "") {
      if (localSeed.length) {
        const seeded = await writeMocks(localSeed);
        if (!seeded) throw new Error("Could not initialize Redis from the local mock seed.");
      }
      return localSeed;
    }
    let parsed: unknown = data.result;
    if (typeof parsed === "string") parsed = JSON.parse(parsed);
    if (typeof parsed === "string") parsed = JSON.parse(parsed);
    if (!Array.isArray(parsed)) throw new Error("Stored custom mocks are not a valid array.");
    return parsed as SavedCustomMock[];
  } catch (error) {
    console.error("Custom mock Redis read failed:", error);
    throw new Error("Could not load the saved custom mocks from Redis. Please retry; local seed data was not substituted.");
  }
}


async function mutateMocksAtomically(
  operation: "save" | "delete",
  payload: SavedCustomMock | string
): Promise<{ mocks: SavedCustomMock[]; mock?: SavedCustomMock } | null> {
  const redis = getRedisConfig();
  if (!redis) return null;
  const script = [
    "local raw = redis.call('GET', KEYS[1])",
    "local mocks = {}",
    "if raw then local ok, decoded = pcall(cjson.decode, raw); if not ok or type(decoded) ~= 'table' then return redis.error_reply('Stored custom mocks are invalid JSON') end; mocks = decoded end",
    "local operation = ARGV[1]",
    "local payload = cjson.decode(ARGV[2])",
    "local saved = nil",
    "if operation == 'delete' then",
    "  local kept = {}",
    "  for _, item in ipairs(mocks) do if item.id ~= payload.id then table.insert(kept, item) end end",
    "  mocks = kept",
    "elseif operation == 'save' then",
    "  local wanted = string.lower(payload.name)",
    "  local found = false",
    "  for index, item in ipairs(mocks) do if string.lower(item.name or '') == wanted then payload.id = item.id; mocks[index] = payload; found = true; break end end",
    "  if not found then table.insert(mocks, payload) end",
    "  saved = payload",
    "else return redis.error_reply('Unsupported custom mock operation') end",
    "local encoded = '[]'",
    "if #mocks > 0 then encoded = cjson.encode(mocks) end",
    "redis.call('SET', KEYS[1], encoded)",
    "return cjson.encode({mocksJson=encoded, mock=saved})",
  ].join("\n");
  try {
    const response = await fetch(redis.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${redis.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(["EVAL", script, "1", REDIS_KEY, operation, JSON.stringify(
        operation === "delete" ? { id: payload } : payload
      )]),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return null;
    const result = await response.json();
    if (typeof result?.result !== "string") return null;
    const parsed = JSON.parse(result.result) as { mocksJson?: string; mock?: SavedCustomMock };
    if (typeof parsed.mocksJson !== "string") return null;
    const mocks = JSON.parse(parsed.mocksJson) as unknown;
    if (!Array.isArray(mocks)) return null;
    return { mocks: mocks as SavedCustomMock[], ...(parsed.mock ? { mock: parsed.mock } : {}) };
  } catch (error) {
    console.error("Atomic custom mock update failed:", error);
    return null;
  }
}

async function writeMocks(mocks: SavedCustomMock[]): Promise<boolean> {
  const redis = getRedisConfig();
  if (redis) {
    try {
      const res = await fetch(redis.url, {
        method: "POST",
        headers: { Authorization: `Bearer ${redis.token}`, "Content-Type": "application/json" },
        body: JSON.stringify(["SET", REDIS_KEY, JSON.stringify(mocks)]),
        cache: "no-store",
      signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) return false;
      const data = await res.json();
      return data?.result === "OK";
    } catch (error) {
      console.error("Custom mock Redis write failed:", error);
      return false;
    }
  }

  try {
    const dir = path.dirname(MOCKS_FILE);
    if (!fs.existsSync(/*turbopackIgnore: true*/ dir)) {
      fs.mkdirSync(/*turbopackIgnore: true*/ dir, { recursive: true });
    }
    fs.writeFileSync(/*turbopackIgnore: true*/ MOCKS_FILE, JSON.stringify(mocks, null, 2), "utf-8");
    return true;
  } catch {
    return false;
  }
}

export async function GET() {
  try {
    const mocks = await readMocks();
    return NextResponse.json({ mocks });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to load mocks." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const declaredLength = Number(request.headers.get("content-length") || 0);
    if (declaredLength > 1_500_000) {
      return NextResponse.json({ error: "Custom mock request is too large (maximum 1.5 MB)." }, { status: 413 });
    }
    const rawBody = await request.text();
    if (rawBody.length > 1_500_000) {
      return NextResponse.json({ error: "Custom mock request is too large (maximum 1.5 MB)." }, { status: 413 });
    }
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(rawBody);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Expected an object.");
      body = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: "Invalid custom mock JSON request body." }, { status: 400 });
    }

    if (body.action === "delete") {
      if (typeof body.id !== "string" || !body.id.trim() || body.id.length > 200) {
        return NextResponse.json({ error: "A valid mock ID is required for deletion." }, { status: 400 });
      }
      const atomic = await mutateMocksAtomically("delete", body.id);
      if (atomic) return NextResponse.json({ mocks: atomic.mocks });
      if (getRedisConfig()) return NextResponse.json({ error: "Could not atomically persist mock deletion. Please retry." }, { status: 503 });
      const mocks = readLocalMocks();
      const filtered = mocks.filter((m) => m.id !== body.id);
      const saved = await writeMocks(filtered);
      if (!saved) return NextResponse.json({ error: "Could not persist mock deletion. Please retry." }, { status: 503 });
      return NextResponse.json({ mocks: filtered });
    }

    if (body.action !== undefined && body.action !== "save") {
      return NextResponse.json({ error: "Unsupported custom mock action." }, { status: 400 });
    }
    const rawName = typeof body.name === "string" ? body.name.trim() : "";
    if (body.name !== undefined && typeof body.name !== "string") {
      return NextResponse.json({ error: "Mock name must be text." }, { status: 400 });
    }
    const localMocks = getRedisConfig() ? [] : readLocalMocks();
    const name = rawName || `Mock ${localMocks.length + 1}`;
    const durationMinutes = Math.max(
      5,
      Math.min(180, Number(body?.durationMinutes) || 40)
    );

    if (!Array.isArray(body?.questions) || body.questions.length === 0) {
      return NextResponse.json({ error: "Please add at least one question before saving the mock." }, { status: 400 });
    }
    if (body.questions.length > 300) {
      return NextResponse.json({ error: "A custom mock can contain at most 300 questions per upload." }, { status: 413 });
    }
    if (rawName.length > 100) {
      return NextResponse.json({ error: "Mock name must be 100 characters or fewer." }, { status: 400 });
    }

    let invalidQuestionCount = 0;
    const mappedQuestions = body.questions.map((q: any, idx: number): CustomMockQuestion | null => {
      const text = String(q?.question || "").trim();
      const rawType = String(q?.questionType || "MCQ").toUpperCase();
      if (!text || text.length > 12000 || (rawType !== "MCQ" && rawType !== "TITA")) {
        invalidQuestionCount += 1;
        return null;
      }

      const qType = rawType as "MCQ" | "TITA";
      if (!q || typeof q !== "object" || Array.isArray(q)) {
        invalidQuestionCount += 1;
        return null;
      }
      const rawSection = typeof q.section === "string" ? q.section.trim() : "Arithmetic";
      const rawTopic = typeof q.topic === "string" ? q.topic.trim() : rawSection;
      const rawId = typeof q.id === "string" ? q.id.trim() : "";
      if (rawSection.length > 80 || rawTopic.length > 120 || rawId.length > 200) {
        invalidQuestionCount += 1;
        return null;
      }
      const rawOpts = Array.isArray(q?.options)
        ? q.options
        : [q?.options?.A, q?.options?.B, q?.options?.C, q?.options?.D];
      const opts = [0, 1, 2, 3].map((index) => String(rawOpts?.[index] ?? "").trim());
      const answerMap: Record<string, number> = { A: 0, B: 1, C: 2, D: 3 };
      const rawAnswer = q?.answer;
      const answer = typeof rawAnswer === "number" && Number.isInteger(rawAnswer)
        ? rawAnswer
        : typeof rawAnswer === "string"
          ? answerMap[rawAnswer.trim().toUpperCase()]
          : typeof q?.correctAnswer === "string"
            ? answerMap[q.correctAnswer.trim().toUpperCase()]
            : undefined;
      const titaAnswer = String(q?.titaAnswer ?? "").trim();

      if (qType === "MCQ" && (
        opts.some((option) => !option || option.length > 2000) ||
        new Set(opts.map((option) => option.toLowerCase())).size !== 4 ||
        answer === undefined || answer < 0 || answer > 3
      )) {
        invalidQuestionCount += 1;
        return null;
      }
      if (qType === "TITA" && (!titaAnswer || titaAnswer.length > 500)) {
        invalidQuestionCount += 1;
        return null;
      }

      return {
        id: rawId || `cmq_${Date.now()}_${idx}`,
        section: rawSection || "Arithmetic",
        topic: rawTopic || "Custom Mock",
        questionType: qType,
        question: text,
        options: qType === "MCQ" ? opts as [string, string, string, string] : ["A", "B", "C", "D"],
        answer: qType === "MCQ" ? answer! : 0,
        titaAnswer: qType === "TITA" ? titaAnswer : "",
        explanation: String(q?.explanation || "Custom uploaded mock question.").trim().slice(0, 5000),
      };
    });

    if (invalidQuestionCount > 0 || mappedQuestions.some((item: CustomMockQuestion | null) => item === null)) {
      return NextResponse.json({
        error: `Mock not saved: ${invalidQuestionCount} invalid question(s). MCQs require four non-empty options and a valid A–D answer; TITAs require a typed answer. Please correct the import and retry.`,
      }, { status: 400 });
    }
    const incomingQuestions = mappedQuestions as CustomMockQuestion[];
    const questionIds = incomingQuestions.map((question) => question.id);
    if (new Set(questionIds).size !== questionIds.length) {
      return NextResponse.json({ error: "Mock not saved: question IDs must be unique within a mock." }, { status: 400 });
    }

    if (incomingQuestions.length === 0) {
      return NextResponse.json(
        { error: "Please add at least one valid question before saving the mock." },
        { status: 400 }
      );
    }

    const savedMock: SavedCustomMock = {
      id: `mock_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      name,
      createdAt: new Date().toISOString(),
      durationMinutes,
      questions: incomingQuestions,
    };

    if (getRedisConfig()) {
      const atomic = await mutateMocksAtomically("save", savedMock);
      if (!atomic?.mock) return NextResponse.json({ error: "Could not atomically persist this mock. Please retry." }, { status: 503 });
      return NextResponse.json({ mock: atomic.mock, mocks: atomic.mocks });
    }

    const existingIndex = localMocks.findIndex((m) => m.name.toLowerCase() === name.toLowerCase());
    const localSaved = existingIndex >= 0 ? { ...savedMock, id: localMocks[existingIndex].id } : savedMock;
    const updated = existingIndex >= 0
      ? localMocks.map((m, i) => (i === existingIndex ? localSaved : m))
      : [...localMocks, localSaved];
    const saved = await writeMocks(updated);
    if (!saved) return NextResponse.json({ error: "Could not persist this mock. Please retry." }, { status: 503 });
    return NextResponse.json({ mock: localSaved, mocks: updated });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to save mock." },
      { status: 500 }
    );
  }
}