import { GoogleGenAI } from "@google/genai";
import { NextResponse } from "next/server";
import { validateRcTestResponse } from "@/lib/rcTestVerifier";
import { selectRcSourcePassage } from "@/lib/rcSourcePassage";

const GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash"];
const GROQ_MODELS = ["openai/gpt-oss-120b", "openai/gpt-oss-20b"];
const OPENROUTER_MODELS = ["openrouter/free"];

async function generateOpenAiCompatible(
  provider: "Groq" | "OpenRouter",
  endpoint: string,
  apiKey: string,
  models: string[],
  prompt: string,
  maxOutputTokens = 1800
): Promise<string | null> {
  for (const model of models) {
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          messages: [{ role: "user", content: prompt }],
          response_format: { type: "json_object" },
          temperature: 0.2,
          max_tokens: maxOutputTokens,
        }),
        signal: AbortSignal.timeout(25000),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        console.error(`VARC AI (${provider}/${model}) failed:`, res.status, data?.error?.message || data?.message || "Provider request failed");
        continue;
      }
      const content = data?.choices?.[0]?.message?.content;
      if (typeof content === "string" && content.trim()) return content;
      console.error(`VARC AI (${provider}/${model}) returned an empty response`);
    } catch (err) {
      console.error(`VARC AI (${provider}/${model}) failed:`, err);
    }
  }
  return null;
}

async function generateJsonWithFallback(prompt: string, maxOutputTokens = 1800, preferGroq = false): Promise<string> {
  const geminiKey = process.env.GEMINI_API_KEY || "";
  const groqKey = process.env.GROQ_API_KEY || "";

  // RC mock generation uses Groq first: the current Preview Gemini free-tier
  // quota is exhausted, while other lighter AI tasks retain Gemini-first order.
  if (preferGroq && groqKey) {
    const groqResult = await generateOpenAiCompatible(
      "Groq",
      "https://api.groq.com/openai/v1/chat/completions",
      groqKey,
      GROQ_MODELS,
      prompt,
      maxOutputTokens
    );
    if (groqResult) return groqResult;
  }

  if (geminiKey) {
    const ai = new GoogleGenAI({ apiKey: geminiKey });
    for (const model of GEMINI_MODELS) {
      try {
        const res = await ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            responseMimeType: "application/json",
            temperature: 0.2,
            maxOutputTokens,
          },
        });
        if (res.text?.trim()) return res.text;
      } catch (err) {
        console.error(`VARC AI (${model}) failed:`, err);
        const message = String(err);
        // A quota/rate-limit response will affect the whole project/model
        // for the current window; don't waste another Gemini request.
        if (/429|RESOURCE_EXHAUSTED|quota exceeded|rate.?limit/i.test(message)) break;
      }
    }
  }

  // Groq is the primary fallback so the reader still works when Gemini's
  // free-tier quota is exhausted. Keep the key server-side only.
  if (!preferGroq && groqKey) {
    const groqResult = await generateOpenAiCompatible(
      "Groq",
      "https://api.groq.com/openai/v1/chat/completions",
      groqKey,
      GROQ_MODELS,
      prompt,
      maxOutputTokens
    );
    if (groqResult) return groqResult;
  }

  const openRouterKey = process.env.OPENROUTER_API_KEY || "";
  if (openRouterKey) {
    const openRouterResult = await generateOpenAiCompatible(
      "OpenRouter",
      "https://openrouter.ai/api/v1/chat/completions",
      openRouterKey,
      OPENROUTER_MODELS,
      prompt,
      maxOutputTokens
    );
    if (openRouterResult) return openRouterResult;
  }

  const hasConfiguredProvider = Boolean(geminiKey || groqKey || openRouterKey);
  throw new Error(
    hasConfiguredProvider
      ? "All configured AI providers are temporarily unavailable. Please retry in a little while."
      : "No AI provider key is configured in this server environment. Configure GEMINI_API_KEY or GROQ_API_KEY."
  );
}


function attachRcSourcePassages(
  value: unknown,
  sourcePassages: Array<{ title: string; category: string; text: string }>
): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const response = value as Record<string, unknown>;
  if (!Array.isArray(response.passages)) return value;
  return {
    ...response,
    passages: response.passages.map((passage, index) => {
      if (!passage || typeof passage !== "object" || Array.isArray(passage)) return passage;
      const source = sourcePassages[index];
      if (!source) return passage;
      return {
        ...(passage as Record<string, unknown>),
        title: source.title,
        category: source.category,
        text: source.text,
      };
    }),
  };
}

function cleanJson(raw: string): string {
  return raw
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const mode = body.mode as string;

    if (mode === "explain") {
      const selectedText = String(body.selectedText || "").trim();
      const contextText = String(body.contextText || "").slice(0, 2000);

      if (!selectedText) {
        return NextResponse.json({ error: "No text selected" }, { status: 400 });
      }

      const isSingleWord = selectedText.split(/\s+/).length <= 3;

      const prompt = `You are a sharp CAT VARC reading mentor helping an Indian student understand dense academic/philosophical English in simple, everyday English.

Selected text: "${selectedText}"
Surrounding passage context:
"""
${contextText}
"""

Return ONLY valid JSON with these exact keys:
{
  "type": "${isSingleWord ? "word" : "sentence"}",
  "simpleMeaning": "Clear, plain-English meaning in 1-2 short, easy sentences tailored to how it is used in this specific passage.",
  "easySynonymsOrTakeaway": "${
    isSingleWord
      ? "2-3 simple everyday English synonyms (comma-separated)"
      : "1 short bullet capturing the core idea of this line in plain words"
  }"
}`;

      const raw = await generateJsonWithFallback(prompt);
      const parsed = JSON.parse(cleanJson(raw));
      return NextResponse.json(parsed);
    }

    if (mode === "summarize") {
      const title = String(body.title || "");
      const excerpt = String(body.excerpt || "").slice(0, 60000);

      const prompt = `Summarize this CAT-level essay concisely for quick post-reading revision.

Title: ${title}
Passage:
"""
${excerpt}
"""

Return ONLY valid JSON with these exact keys:
{
  "thesis": "1 crisp sentence stating the author's central claim.",
  "keyArguments": [
    "Short bullet 1 (max 18 words)",
    "Short bullet 2 (max 18 words)",
    "Short bullet 3 (max 18 words)"
  ],
  "tone": "2-3 words describing the author's tone (e.g. Analytical & Skeptical, Reflective & Critical)"
}`;

      const raw = await generateJsonWithFallback(prompt);
      const parsed = JSON.parse(cleanJson(raw));
      return NextResponse.json(parsed);
    }

    if (mode === "generate_rc_test") {
      const essays = Array.isArray(body.essays) ? body.essays.slice(0, 4) : [];
      if (essays.length !== 4) {
        return NextResponse.json(
          { error: "Select exactly four unread essays to generate a CAT RC set." },
          { status: 400 }
        );
      }
      const expectedEssayIds = essays.map((essay: { id?: unknown }) => String(essay?.id || "").trim());
      if (expectedEssayIds.some((id: string) => !id) || new Set(expectedEssayIds).size !== 4) {
        return NextResponse.json(
          { error: "Each selected essay must have a unique source ID." },
          { status: 400 }
        );
      }
      if (essays.some((essay: { excerpt?: unknown }) => !String(essay?.excerpt || "").trim())) {
        return NextResponse.json(
          { error: "One or more selected essays have no readable source text." },
          { status: 400 }
        );
      }

      // Keep the complete publisher article in the reader and vault, but send
      // only one contiguous, sentence-complete source segment to the RC model.
      // The selected text is attached server-side after generation, so the model
      // returns questions only and cannot truncate or rewrite the source passage.
      const rcSourcePassages = essays.map(
        (essay: { id: string; title?: unknown; category?: unknown; excerpt?: unknown }) => ({
          id: String(essay.id),
          title: String(essay.title || "Reading Comprehension"),
          category: String(essay.category || "General"),
          text: selectRcSourcePassage(String(essay.excerpt || ""), 400, 450),
        })
      );
      const unusablePassage = rcSourcePassages.find((passage: { text: string | null }) => !passage.text);
      if (unusablePassage) {
        return NextResponse.json(
          { error: "One selected essay does not contain a complete 400-word source section. Refresh the feed and select another essay." },
          { status: 422 }
        );
      }

      const preparedSources = rcSourcePassages as Array<{
        id: string;
        title: string;
        category: string;
        text: string;
      }>;
      const passagesInput = preparedSources
        .map((passage, index) =>
          [
            "--- SOURCE " + (index + 1) + " (ID: " + passage.id +
              ", Category: " + passage.category + ", Title: " + passage.title + ") ---",
            passage.text,
          ].join("\n")
        )
        .join("\n\n");

      const prompt = [
        "You are a senior CAT VARC paper setter. Create an official CAT-level Reading Comprehension section from the four supplied source passages.\n\n",
        "For EACH source passage, generate EXACTLY 4 high-standard CAT MCQs covering:\n",
        "1. Main Idea / Central Purpose\n",
        "2. Inference / Author's Implication\n",
        "3. Critical Reasoning (Strengthen / Weaken / Assumption)\n",
        "4. Tone / Specific Detail Twist (avoid simple word-matching; include close, plausible distractors)\n\n",
        "The source passages are final and immutable. Do NOT rewrite, summarize, expand, or repeat their text in your JSON response. Generate questions and explanations only, grounded strictly in the corresponding source passage. Preserve the exact source essay IDs and original order.\n\n",
        "SOURCE PASSAGES:\n",
        passagesInput,
        "\n\nReturn ONLY valid JSON with this exact structure:\n",
        '{ "passages": [ { "essayId": "exact ID from corresponding source", "questions": [ { "question": "CAT-level question stem", "options": { "A": "Option A", "B": "Option B", "C": "Option C", "D": "Option D" }, "correctAnswer": "A", "explanation": "Concise explanation of why the correct option works and why the closest trap option fails." } ] } ] }',
      ].join("");

      const raw = await generateJsonWithFallback(prompt, 3800, true);
      let parsed: unknown;
      let validationErrors: string[];
      try {
        parsed = attachRcSourcePassages(
          JSON.parse(cleanJson(raw)),
          preparedSources
        );
        validationErrors = validateRcTestResponse(parsed, expectedEssayIds);
      } catch {
        parsed = null;
        validationErrors = ["The provider response was not valid JSON."];
      }

      if (validationErrors.length > 0) {
        const repairPrompt = `${prompt}

IMPORTANT: Your previous response failed these structural checks:
- ${validationErrors.join("\n- ")}

Regenerate the COMPLETE JSON response from scratch. Follow the exact schema and all word/question counts. Do not add commentary or markdown fences.`;
        const retryRaw = await generateJsonWithFallback(repairPrompt, 3800, true);
        try {
          parsed = attachRcSourcePassages(
            JSON.parse(cleanJson(retryRaw)),
            preparedSources
          );
          validationErrors = validateRcTestResponse(parsed, expectedEssayIds);
        } catch {
          parsed = null;
          validationErrors = ["The retry response was not valid JSON."];
        }
      }

      if (validationErrors.length > 0) {
        console.error("VARC RC output failed validation:", validationErrors);
        return NextResponse.json(
          {
            error: "The AI provider could not produce a complete, valid four-passage RC set. Please retry.",
            validationErrors,
          },
          { status: 502 }
        );
      }
      return NextResponse.json(parsed);
    }

    return NextResponse.json({ error: "Invalid mode" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "VARC AI request failed" },
      { status: 500 }
    );
  }
}
