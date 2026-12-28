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

function buildLocalFallback(
  title: string,
  source: string,
  category: string,
  excerpt: string
) {
  const sentences = excerpt
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 45 && s.length <= 260);

  const keyLines = sentences.slice(0, 3);
  const firstTwo = sentences.slice(0, 2).join(" ");
  const last = sentences.length > 2 ? sentences[sentences.length - 1] : "";

  return {
    shortSummary:
      firstTwo ||
      `Editorial reading from ${source} titled "${title}" focusing on ${category}.`,
    centralIdea:
      sentences[0] ||
      `Examines the core argument presented in "${title}" within ${category}.`,
    authorPov: last
      ? `The author frames the discussion around key evidence and concludes that: "${last}"`
      : "Analytical and editorial perspective; pay attention to qualifying words and scope limits.",
    mainContext: `${category} (${source})`,
    tone: "Analytical & Editorial",
    criticism:
      "Check for unstated assumptions, selection bias in examples, or missing counterarguments not covered in the excerpt.",
    keyLines,
  };
}

export async function POST(req: Request) {
  let category = "CAT VARC Reading";
  try {
    const body = await req.json();
    const title = String(body?.title || "Untitled");
    const source = String(body?.source || "Vault");
    category = String(body?.category || "CAT VARC Reading");
    const excerpt = String(body?.excerpt || "").trim();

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
    const groqKey = process.env.GROQ_API_KEY || "";
    const openRouterKey = process.env.OPENROUTER_API_KEY || "";

    let rawText = "";
    const errors: string[] = [];

    // 1. Primary: Gemini 3.5 Flash Lite
    if (geminiKey) {
      const gRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${geminiKey}`,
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
      } else {
        errors.push(`Gemini ${gRes.status}`);
      }
    }

    // 2. Fallback: Groq, using the configured free-tier provider key.
    if (!rawText && groqKey) {
      for (const model of ["openai/gpt-oss-120b", "openai/gpt-oss-20b"]) {
        try {
          const groqRes = await fetch("https://api.groq.com/openai/v1/chat/completions", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${groqKey}`,
            },
            body: JSON.stringify({
              model,
              temperature: 0.2,
              messages: [
                { role: "system", content: "Return strict JSON only. Preserve the author's meaning and quote key lines exactly from the supplied essay." },
                { role: "user", content: prompt },
              ],
            }),
          });
          const groqData = await groqRes.json().catch(() => ({}));
          if (groqRes.ok) {
            rawText = String(groqData?.choices?.[0]?.message?.content || "");
            if (rawText) break;
          } else {
            errors.push(`Groq ${model} ${groqRes.status}`);
            if (groqRes.status === 429) break;
          }
        } catch {
          errors.push(`Groq ${model} request failed`);
        }
      }
    }

    // 3. Fallback: OpenRouter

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
        errors.push(`OpenRouter ${orRes.status}`);
      }
    }

    // 4. Fallback: Smart Local Extractor (when free quotas hit 429)
    if (!rawText) {
      return NextResponse.json({
        ...buildLocalFallback(title, source, category, excerpt),
        _mode: "local-fallback",
        _note: errors.join(" | ") || "API quota reached; showing quick local breakdown.",
      });
    }

    const parsed = extractJsonObject(rawText);
    const fallback = buildLocalFallback(title, source, category, excerpt);
    const keyLines = Array.isArray(parsed.keyLines)
      ? parsed.keyLines
          .map((s) => String(s || "").trim())
          .filter((s) => s.length >= 12)
          .slice(0, 5)
      : fallback.keyLines;

    return NextResponse.json({
      shortSummary: String(parsed.shortSummary || "").trim() || fallback.shortSummary,
      centralIdea: String(parsed.centralIdea || "").trim() || fallback.centralIdea,
      authorPov: String(parsed.authorPov || "").trim() || fallback.authorPov,
      mainContext: String(parsed.mainContext || "").trim() || fallback.mainContext,
      tone: String(parsed.tone || "").trim() || fallback.tone,
      criticism: String(parsed.criticism || "").trim() || fallback.criticism,
      keyLines,
      _mode: "ai",
    });
  } catch (err) {
    return NextResponse.json(
      { error: "AI analysis failed", details: String(err) },
      { status: 500 }
    );
  }
}
