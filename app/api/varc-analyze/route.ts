import { NextResponse } from "next/server";

export async function POST(req: Request) {
  try {
    const { title, source, category, excerpt } = await req.json();
    const text = String(excerpt || "").slice(0, 12000);

    if (!text.trim()) {
      return NextResponse.json({ error: "Empty essay text" }, { status: 400 });
    }

    const apiKey =
      process.env.GEMINI_API_KEY ||
      process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
      "";

    if (!apiKey) {
      return NextResponse.json(
        { error: "GEMINI_API_KEY is missing in .env.local / Vercel env vars" },
        { status: 500 }
      );
    }

    const prompt = `You are a top CAT VARC mentor. Analyze the following editorial essay accurately and return STRICT JSON only (no markdown, no backticks) with these exact keys:
{
  "shortSummary": "2-3 crisp sentences summarizing the essay accurately",
  "centralIdea": "1 sharp sentence stating the main idea / thesis",
  "authorPov": "1-2 sentences explaining the author's perspective and stance",
  "mainContext": "1 sentence on the broader domain/context",
  "tone": "2-4 words (e.g., Analytical & Critical, Reflective & Historical)",
  "criticism": "1-2 sentences on counterarguments, limitations, or unstated assumptions",
  "keyLines": ["exact sentence 1 copied verbatim from the essay", "exact sentence 2 copied verbatim", "exact sentence 3 copied verbatim", "exact sentence 4 copied verbatim"]
}

Title: ${title || ""}
Source: ${source || ""}
Category: ${category || ""}

Essay:
${text}`;  const res = await fetch( `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: "application/json",
          },
        }),
      }
    );

    const data = await res.json();
    const rawText =
      data?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
    const parsed = JSON.parse(rawText);

    return NextResponse.json({
      shortSummary: String(parsed.shortSummary || ""),
      centralIdea: String(parsed.centralIdea || ""),
      authorPov: String(parsed.authorPov || ""),
      mainContext: String(parsed.mainContext || category || ""),
      tone: String(parsed.tone || "Analytical"),
      criticism: String(parsed.criticism || ""),
      keyLines: Array.isArray(parsed.keyLines)
        ? parsed.keyLines.map((s: unknown) => String(s)).filter(Boolean).slice(0, 6)
        : [],
    });
  } catch (err) {
    return NextResponse.json(
      { error: "AI analysis failed", details: String(err) },
      { status: 500 }
    );
  }
}
