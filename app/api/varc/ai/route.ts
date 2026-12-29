import { GoogleGenAI } from "@google/genai";
import { NextResponse } from "next/server";

const GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash"];
const GROQ_MODELS = ["openai/gpt-oss-120b", "openai/gpt-oss-20b"];
const OPENROUTER_MODELS = ["openrouter/free"];

async function generateOpenAiCompatible(
  provider: "Groq" | "OpenRouter",
  endpoint: string,
  apiKey: string,
  models: string[],
  prompt: string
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
          max_tokens: 8192,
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

async function generateJsonWithFallback(prompt: string): Promise<string> {
  const geminiKey = process.env.GEMINI_API_KEY || "";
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
            maxOutputTokens: 8192,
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
  const groqKey = process.env.GROQ_API_KEY || "";
  if (groqKey) {
    const groqResult = await generateOpenAiCompatible(
      "Groq",
      "https://api.groq.com/openai/v1/chat/completions",
      groqKey,
      GROQ_MODELS,
      prompt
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
      prompt
    );
    if (openRouterResult) return openRouterResult;
  }

  throw new Error(
    groqKey
      ? "AI providers are temporarily unavailable. Please retry in a little while."
      : "Gemini quota is exhausted and GROQ_API_KEY is not configured in Vercel. Add the existing Groq key to the production environment."
  );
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
      const excerpt = String(body.excerpt || "").trim();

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
      const essays = Array.isArray(body.essays) ? body.essays : [];
      if (essays.length !== 4) {
        return NextResponse.json({ error: "Exactly 4 unread essays are required for a 16-question RC test." }, { status: 400 });
      }
      const essayIds = essays.map((essay: any) => String(essay?.id || "").trim());
      if (
        essayIds.some((id: string) => !id) ||
        new Set(essayIds).size !== 4 ||
        essays.some((essay: any) => {
          const passageText = typeof essay?.excerpt === "string" ? essay.excerpt.trim() : "";
          const words = passageText.split(/\s+/).filter(Boolean).length;
          return !String(essay?.title || "").trim() ||
            !String(essay?.category || "").trim() ||
            words < 250;
        })
      ) {
        return NextResponse.json({ error: "The RC test requires 4 distinct essays with complete passage text (at least 250 words each)." }, { status: 400 });
      }

      const passagesInput = essays
        .map(
          (e: { id: string; title: string; category: string; excerpt: string }, i: number) =>
            `--- PASSAGE ${i + 1} (ID: ${e.id}, Category: ${e.category}, Title: ${e.title}) ---\n${String(
              e.excerpt || ""
            )}`
        )
        .join("\n\n");

      const prompt = `You are a senior CAT VARC paper setter. Create an official CAT-level Reading Comprehension section from the provided passages.

For EACH passage provided below, generate EXACTLY 4 high-standard CAT MCQs covering:
1. Main Idea / Central Purpose
2. Inference / Author's Implication
3. Critical Reasoning (Strengthen / Weaken / Assumption)
4. Tone / Specific Detail Twist (avoid simple word-matching; include close, plausible distractors)
Explanations must discuss the substance of the correct answer and closest distractor, never refer to option letters or labels, because options are shuffled after generation.

Passages:
${passagesInput}

Return ONLY valid JSON with this exact structure:
{
  "passages": [
    {
      "essayId": "exact ID from input",
      "title": "passage title",
      "category": "passage category",
      "questions": [
        {
          "question": "CAT-level question stem",
          "options": {
            "A": "Option A",
            "B": "Option B",
            "C": "Option C",
            "D": "Option D"
          },
          "correctAnswer": "A",
          "explanation": "Concise explanation of why the correct option works and why the closest trap option fails."
        }
      ]
    }
  ]
}`;

      const raw = await generateJsonWithFallback(prompt);
      const parsed = JSON.parse(cleanJson(raw));
      const generated = Array.isArray(parsed?.passages) ? parsed.passages : [];
      if (generated.length !== essays.length) {
        return NextResponse.json({ error: `Expected ${essays.length} passages; AI returned ${generated.length}. Please retry.` }, { status: 502 });
      }
      const expectedEssayIds = new Set(essays.map((essay: any) => String(essay.id)));
      const generatedEssayIds = generated.map((passage: any) => String(passage?.essayId || ""));
      if (
        new Set(generatedEssayIds).size !== expectedEssayIds.size ||
        generatedEssayIds.some((id: string) => !expectedEssayIds.has(id))
      ) {
        return NextResponse.json({ error: "AI returned missing or duplicate passage IDs. Please retry." }, { status: 502 });
      }

      // Validate the generated structure and randomize answer positions so a
      // model's tendency to over-select option A cannot bias the test key.
      const normalized = generated.map((passage: any, index: number) => {
        const sourceEssay = essays.find((essay: any) => essay.id === passage.essayId);
        if (!sourceEssay || !Array.isArray(passage.questions) || passage.questions.length !== 4) {
          throw new Error(`Invalid question set for passage ${index + 1}`);
        }
        const keys = ["A", "B", "C", "D"];
        const answerPositions = [...keys];
        for (let i = answerPositions.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [answerPositions[i], answerPositions[j]] = [answerPositions[j], answerPositions[i]];
        }
        const questions = passage.questions.map((question: any, questionIndex: number) => {
          const original = question?.options || {};
          const originalCorrectAnswer = String(question?.correctAnswer || "").trim().toUpperCase();
          const optionValues = keys.map((key) => String(original[key] || "").trim());
          const uniqueOptions = new Set(optionValues.map((value) => value.toLocaleLowerCase()));
          if (
            typeof question?.question !== "string" || !question.question.trim() ||
            typeof question?.explanation !== "string" || !question.explanation.trim() ||
            !keys.every((key) => typeof original[key] === "string" && original[key].trim()) ||
            uniqueOptions.size !== 4 ||
            !keys.includes(originalCorrectAnswer)
          ) {
            throw new Error(`AI returned an invalid or ambiguous four-option question in passage ${index + 1}`);
          }
          const correctValue = original[originalCorrectAnswer];
          const distractors = keys.filter((key) => key !== originalCorrectAnswer).map((key) => original[key]);
          for (let i = distractors.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [distractors[i], distractors[j]] = [distractors[j], distractors[i]];
          }
          const correctAnswer = answerPositions[questionIndex];
          let distractorIndex = 0;
          const options = Object.fromEntries(keys.map((key) => [
            key,
            key === correctAnswer ? correctValue : distractors[distractorIndex++],
          ]));
          return { ...question, options, correctAnswer };
        });
        return { ...passage, essayId: sourceEssay.id, title: sourceEssay.title, category: sourceEssay.category, text: sourceEssay.excerpt, questions };
      });
      return NextResponse.json({ passages: normalized });
    }

    return NextResponse.json({ error: "Invalid mode" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "VARC AI request failed" },
      { status: 500 }
    );
  }
}
