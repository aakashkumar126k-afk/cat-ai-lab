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

function readMocks(): SavedCustomMock[] {
  try {
    if (!fs.existsSync(/*turbopackIgnore: true*/ MOCKS_FILE)) {
      return [];
    }
    const raw = fs.readFileSync(/*turbopackIgnore: true*/ MOCKS_FILE, "utf-8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeMocks(mocks: SavedCustomMock[]): void {
  const dir = path.dirname(MOCKS_FILE);
  if (!fs.existsSync(/*turbopackIgnore: true*/ dir)) {
    fs.mkdirSync(/*turbopackIgnore: true*/ dir, { recursive: true });
  }
  fs.writeFileSync(/*turbopackIgnore: true*/ MOCKS_FILE, JSON.stringify(mocks, null, 2), "utf-8");
}

export async function GET() {
  try {
    const mocks = readMocks();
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
    const mocks = readMocks();

    if (body?.action === "delete" && typeof body?.id === "string") {
      const filtered = mocks.filter((m) => m.id !== body.id);
      writeMocks(filtered);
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
          .map((q: any, idx: number): CustomMockQuestion | null => {
            const text = String(q?.question || "").trim();
            if (!text) return null;

            const qType: "MCQ" | "TITA" =
              String(q?.questionType || "MCQ").toUpperCase() === "TITA"
                ? "TITA"
                : "MCQ";

            const rawOpts = Array.isArray(q?.options)
              ? q.options
              : [
                  q?.options?.A ?? "",
                  q?.options?.B ?? "",
                  q?.options?.C ?? "",
                  q?.options?.D ?? "",
                ];

            const opts: [string, string, string, string] = [
              String(rawOpts[0] ?? "").trim() || "Option A",
              String(rawOpts[1] ?? "").trim() || "Option B",
              String(rawOpts[2] ?? "").trim() || "Option C",
              String(rawOpts[3] ?? "").trim() || "Option D",
            ];

            let ansIdx = 0;
            if (typeof q?.answer === "number" && q.answer >= 0 && q.answer <= 3) {
              ansIdx = q.answer;
            } else if (typeof q?.correctAnswer === "string") {
              const map: Record<string, number> = { A: 0, B: 1, C: 2, D: 3 };
              ansIdx = map[q.correctAnswer.trim().toUpperCase()] ?? 0;
            }

            return {
              id: String(q?.id || `cmq_${Date.now()}_${idx}`),
              section: String(q?.section || "Arithmetic").trim() || "Arithmetic",
              topic: String(q?.topic || q?.section || "Custom Mock").trim(),
              questionType: qType,
              question: text,
              options: opts,
              answer: ansIdx,
              titaAnswer: String(q?.titaAnswer ?? "").trim(),
              explanation:
                String(q?.explanation || "Custom uploaded mock question.").trim(),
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

    writeMocks(updated);
    return NextResponse.json({ mock: savedMock, mocks: updated });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to save mock." },
      { status: 500 }
    );
  }
}