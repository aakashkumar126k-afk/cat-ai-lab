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
    const webhookUrl = (process.env.GOOGLE_SHEET_WEBHOOK_URL || "").trim();

    if (!webhookUrl) {
      return NextResponse.json(
        { ok: false, error: "GOOGLE_SHEET_WEBHOOK_URL is not set in .env.local" },
        { status: 400 }
      );
    }

    const payload = {
      ...body,
      attemptedDate: body?.attemptedDate || new Date().toISOString(),
    };

    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      redirect: "follow",
    });

    const text = await res.text();
    return NextResponse.json({
      ok: res.ok,
      status: res.status,
      sheetResponse: text.slice(0, 300),
    });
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
