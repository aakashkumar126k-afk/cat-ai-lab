import { NextResponse } from "next/server";

export async function POST(request: Request) {
  try {
    const declaredLength = Number(request.headers.get("content-length") || 0);
    if (declaredLength > 50_000) {
      return NextResponse.json({ ok: false, error: "Mock log payload is too large." }, { status: 413 });
    }
    const rawBody = await request.text();
    if (rawBody.length > 50_000) {
      return NextResponse.json({ ok: false, error: "Mock log payload is too large." }, { status: 413 });
    }
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(rawBody);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Expected an object.");
      body = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json({ ok: false, error: "Invalid mock log JSON body." }, { status: 400 });
    }
    const allowedFields = [
      "attemptedDate", "mockTitle", "sections", "score", "accuracy",
      "percentile", "strongAreas", "needsImprovement", "pdfNote",
    ] as const;
    const payload: Record<string, string> = {};
    for (const field of allowedFields) {
      const value = body[field];
      if (value === undefined || value === null) continue;
      if (typeof value !== "string" && typeof value !== "number") {
        return NextResponse.json({ ok: false, error: "Invalid mock log field: " + field }, { status: 400 });
      }
      if (typeof value === "number" && !Number.isFinite(value)) {
        return NextResponse.json({ ok: false, error: "Mock log numeric fields must be finite: " + field }, { status: 400 });
      }
      const normalized = String(value).trim();
      const maxLength = field === "strongAreas" || field === "needsImprovement" ? 2000 : 500;
      if (normalized.length > maxLength) {
        return NextResponse.json({ ok: false, error: "Mock log field is too long: " + field }, { status: 400 });
      }
      payload[field] = normalized;
    }
    if (!payload.mockTitle || !payload.sections || !payload.score) {
      return NextResponse.json({ ok: false, error: "Mock title, sections and score are required." }, { status: 400 });
    }
    payload.attemptedDate ||= new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });

    const webhookUrl = (process.env.GOOGLE_SHEET_WEBHOOK_URL || "").trim();
    if (!webhookUrl) {
      return NextResponse.json(
        { ok: false, savedToSheet: false, error: "GOOGLE_SHEET_WEBHOOK_URL is not set in the server environment." },
        { status: 400 }
      );
    }
    let parsedWebhook: URL;
    try {
      parsedWebhook = new URL(webhookUrl);
    } catch {
      return NextResponse.json({ ok: false, savedToSheet: false, error: "Google Sheet webhook URL is invalid." }, { status: 500 });
    }
    if (parsedWebhook.protocol !== "https:") {
      return NextResponse.json({ ok: false, savedToSheet: false, error: "Google Sheet webhook must use HTTPS." }, { status: 500 });
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetch(parsedWebhook.toString(), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
        redirect: "follow",
        cache: "no-store",
      });
      const responseText = await res.text();
      return NextResponse.json({
        ok: res.ok,
        savedToSheet: res.ok,
        status: res.status,
        sheetResponse: responseText.slice(0, 300),
      }, { status: res.ok ? 200 : 502 });
    } finally {
      clearTimeout(timeout);
    }
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Failed to log mock to Google Sheet",
      },
      { status: 500 }
    );
  }
}
