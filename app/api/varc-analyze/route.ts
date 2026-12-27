import { NextResponse } from "next/server";

function extractJsonObject(raw: string): Record<string, unknown> {
  const cleaned = raw
    .replace(/```json\s*/gi, "")
    .replace(/```\s*/g, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1) return {};
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return {};
  }
}

export async function POST(req: Request) {
  let category = "CAT VARC Reading";
  try {
    const body = await req.json();
    const title = String(body?.title || "Untitled");
    const source = String(body?.source || "Vault");
    category = String(body?.category || "CAT VARC Reading");
    const excerpt = String(body?.excerpt || "").slice(0, 9000);

    if (!excerpt.trim()) {
      return NextResponse.json({ error: "Empty essay text" }, { status: 400 });
    }

    const prompt = `You are a CAT VARC mentor. Analyze this essay and return ONLY valid JSON (no markdown) with these exact keys:
{
  "shortSummary": "2-3 concise sentences",
  "centralIdea": "1 sharp thesis sentence",
  "authorPov": "1-2 sentences on author stance and framing",
  "mainContext": "1 sentence on domain/context",
  "tone": "2-4 words",
  "criticism": "1-2 sentences on limitations or counterarguments",
  "keyLines": ["exact sentence 1 from essay", "exact sentence 2 from essay", "exact sentence 3 from essay"]
}

Title: ${title}
Source: ${source}
Category: ${category}

Essay:
${excerpt}`;

    const geminiKey =
      process.env.GEMINI_API_KEY ||
      process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
      "";
    const openRouterKey = process.env.OPENROUTER_API_KEY || "";

    let rawText = "";
    const errors: string[] = [];

    // 1. Primary: Gemini 3.5 Flash Lite
    if (geminiKey) {
      const models = ["gemini-3.5-flash-lite", "gemini-2.5-flash-lite"];
      for (const model of models) {
        const gRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiKey}`,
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
        const gData = await gRes.json().catch(() => ({}));
        if (gRes.ok) {
          rawText = String(gData?.candidates?.[0]?.content?.parts?.[0]?.text || "");
          if (rawText) break;
        } else {
          errors.push(`Gemini(${model}) ${gRes.status}: ${gData?.error?.message || "failed"}`);
        }
      }
    }

    // 2. Fallback: OpenRouter
    if (!rawText && openRouterKey) {
      const orRes = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${openRouterKey}`,
        },
        body: JSON.stringify({
          model: "openrouter/free",
          temperature: 0.2,
          messages: [
            { role: "system", content: "Return strict JSON only." },
            { role: "user", content: prompt },
          ],
        }),
      });
      const orData = await orRes.json().catch(() => ({}));
      if (orRes.ok) {
        rawText = String(orData?.choices?.[0]?.message?.content || "");
      } else {
        errors.push(`OpenRouter ${orRes.status}: ${orData?.error?.message || "request failed"}`);
      }
    }

    if (!rawText) {
      return NextResponse.json(
        {
          error: errors.join(" | ") || "No AI API key configured",
          shortSummary: "",
          centralIdea: "",
          authorPov: "",
          mainContext: category,
          tone: "Analytical",
          criticism: "",
          keyLines: [],
        },
        { status: 502 }
      );
    }

    const parsed = extractJsonObject(rawText);
    const keyLines = Array.isArray(parsed.keyLines)
      ? parsed.keyLines
          .map((s) => String(s || "").trim())
          .filter((s) => s.length >= 12)
          .slice(0, 5)
      : [];

    return NextResponse.json({
      shortSummary: String(parsed.shortSummary || "").trim(),
      centralIdea: String(parsed.centralIdea || "").trim(),
      authorPov: String(parsed.authorPov || "").trim(),
      mainContext: String(parsed.mainContext || "").trim() || category,
      tone: String(parsed.tone || "").trim() || "Analytical",
      criticism: String(parsed.criticism || "").trim(),
      keyLines,
    });
  } catch (err) {
    return NextResponse.json(
      { error: "AI analysis failed", details: String(err) },
      { status: 500 }
    );
  }
}
