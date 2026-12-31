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

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}


const CUSTOM_MOCKS_KEY = "cat_ai_lab:custom_mocks_v1";

function getRedisConfig(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "";
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "";
  if (!url || !token) return null;
  return { url: url.endsWith("/") ? url.slice(0, -1) : url, token };
}

function readLocalSeed(): SavedCustomMock[] {
  try {
    if (!fs.existsSync(/*turbopackIgnore: true*/ MOCKS_FILE)) return [];
    const parsed: unknown = JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ MOCKS_FILE, "utf-8"));
    return Array.isArray(parsed) ? parsed as SavedCustomMock[] : [];
  } catch {
    return [];
  }
}

async function readMocks(): Promise<SavedCustomMock[]> {
  const redis = getRedisConfig();
  if (!redis) {
    if (process.env.VERCEL) {
      throw new Error("Custom mock cloud storage is not configured. Add the same Upstash Redis REST environment variables used by the Verified Vault.");
    }
    return readLocalSeed();
  }

  const response = await fetch(redis.url, {
    method: "POST",
    headers: { Authorization: `Bearer ${redis.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(["GET", CUSTOM_MOCKS_KEY]),
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`Custom mock cloud read failed (HTTP ${response.status}).`);
  const data = await response.json();
  if (data?.result === null || data?.result === undefined) {
    const seed = readLocalSeed();
    if (seed.length > 0) {
      const migrated = await writeMocks(seed);
      if (!migrated) throw new Error("Existing custom mocks could not be migrated to cloud storage.");
    }
    return seed;
  }
  const parsed: unknown = typeof data.result === "string" ? JSON.parse(data.result) : data.result;
  if (!Array.isArray(parsed)) throw new Error("Custom mock cloud data has an invalid format.");
  return parsed as SavedCustomMock[];
}

async function writeMocks(mocks: SavedCustomMock[]): Promise<boolean> {
  const redis = getRedisConfig();
  if (redis) {
    try {
      const response = await fetch(redis.url, {
        method: "POST",
        headers: { Authorization: `Bearer ${redis.token}`, "Content-Type": "application/json" },
        body: JSON.stringify(["SET", CUSTOM_MOCKS_KEY, JSON.stringify(mocks)]),
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) return false;
      const data = await response.json();
      return data?.result === "OK";
    } catch (error) {
      console.error("Custom mock cloud persistence failed:", error);
      return false;
    }
  }

  if (process.env.VERCEL) return false;
  try {
    const dir = path.dirname(MOCKS_FILE);
    if (!fs.existsSync(/*turbopackIgnore: true*/ dir)) fs.mkdirSync(/*turbopackIgnore: true*/ dir, { recursive: true });
    fs.writeFileSync(/*turbopackIgnore: true*/ MOCKS_FILE, JSON.stringify(mocks, null, 2), "utf-8");
    return true;
  } catch (error) {
    console.error("Custom mock local persistence failed:", error);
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
    const body = await request.json();
    const mocks = await readMocks();

    if (body?.action === "delete" && typeof body?.id === "string") {
      const filtered = mocks.filter((m) => m.id !== body.id);
      if (!(await writeMocks(filtered))) {
        return NextResponse.json(
          { error: "Custom mock deletion could not be durably saved. No deletion was confirmed." },
          { status: 503 }
        );
      }
      return NextResponse.json({ mocks: filtered });
    }

    const rawName = String(body?.name || "").trim();
    const nextNumber = mocks.length + 1;
    const name = rawName || `Mock ${nextNumber}`;
    const durationMinutes = Math.max(
      5,
      Math.min(180, Number(body?.durationMinutes) || 40)
    );

    const incomingQuestions: CustomMockQuestion[] = Array.isArray(body?.questions)
      ? body.questions
          .map((raw: unknown, idx: number): CustomMockQuestion | null => {
            const q = asRecord(raw);
            const rawOptionsValue = q.options;
            const optionRecord = asRecord(rawOptionsValue);
            const text = String(q.question || "").trim();
            if (!text) return null;

            const rawType = String(q.questionType || "MCQ").trim().toUpperCase();
            if (rawType !== "MCQ" && rawType !== "TITA") return null;
            const qType = rawType as "MCQ" | "TITA";

            const rawOpts = Array.isArray(rawOptionsValue)
              ? rawOptionsValue
              : [optionRecord.A ?? "", optionRecord.B ?? "", optionRecord.C ?? "", optionRecord.D ?? ""];
            if (rawOpts.length !== 4) return null;
            const opts: [string, string, string, string] = [
              String(rawOpts[0] ?? "").trim(),
              String(rawOpts[1] ?? "").trim(),
              String(rawOpts[2] ?? "").trim(),
              String(rawOpts[3] ?? "").trim(),
            ];

            let ansIdx: number | null = null;
            if (typeof q.answer === "number" && Number.isInteger(q.answer) && q.answer >= 0 && q.answer <= 3) {
              ansIdx = q.answer;
            } else if (typeof q.correctAnswer === "string") {
              const map: Record<string, number> = { A: 0, B: 1, C: 2, D: 3 };
              ansIdx = map[q.correctAnswer.trim().toUpperCase()] ?? null;
            }

            const titaAnswer = String(q.titaAnswer ?? "").trim();
            if (qType === "TITA" && !titaAnswer) return null;
            if (qType === "MCQ") {
              if (opts.some((value) => !value) || new Set(opts.map((value) => value.toLowerCase())).size !== 4 || ansIdx === null) return null;
              if (opts.some((value) => /^option\s+[a-d]$/i.test(value))) return null;
            }

            return {
              id: String(q.id || `cmq_${Date.now()}_${idx}`),
              section: String(q.section || "Unclassified").trim() || "Unclassified",
              topic: String(q.topic || q?.section || "Custom Mock").trim(),
              questionType: qType,
              question: text,
              options: opts,
              answer: ansIdx ?? 0,
              titaAnswer,
              explanation: String(q.explanation || "").trim(),
            };
          })
          .filter((item: CustomMockQuestion | null): item is CustomMockQuestion => item !== null)
      : [];

    if (incomingQuestions.length === 0) {
      return NextResponse.json(
        { error: "Please add at least one valid question before saving the mock." },
        { status: 400 }
      );
    }

    const existingIndex = mocks.findIndex(
      (m) => m.name.toLowerCase() === name.toLowerCase()
    );

    const savedMock: SavedCustomMock = {
      id: existingIndex >= 0 ? mocks[existingIndex].id : `mock_${Date.now()}`,
      name,
      createdAt: new Date().toISOString(),
      durationMinutes,
      questions: incomingQuestions,
    };

    const updated =
      existingIndex >= 0
        ? mocks.map((m, i) => (i === existingIndex ? savedMock : m))
        : [...mocks, savedMock];

    if (!(await writeMocks(updated))) {
      return NextResponse.json(
        { error: "Custom mock could not be durably saved. The save was not confirmed." },
        { status: 503 }
      );
    }
    return NextResponse.json({ mock: savedMock, mocks: updated });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to save mock." },
      { status: 500 }
    );
  }
}