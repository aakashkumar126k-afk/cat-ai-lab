import { GoogleGenAI } from "@google/genai";
import { NextResponse } from "next/server";
import { makeExplanationShuffleSafe, recoverExactEvidenceQuote, validateRcTestResponse } from "@/lib/rcTestVerifier";
import { rebalanceRcAnswerOptions } from "@/lib/rcAnswerBalancer";
import { selectRcSourcePassage } from "@/lib/rcSourcePassage";
import { getVarcRedisNamespace } from "../../../../lib/varcRedisNamespace";

const GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash"];
const GROQ_MODELS = ["openai/gpt-oss-120b", "openai/gpt-oss-20b"];
const OPENROUTER_MODELS = ["openrouter/free"];

async function generateOpenAiCompatible(
  provider: "Groq" | "OpenRouter",
  endpoint: string,
  apiKey: string,
  models: string[],
  prompt: string,
  maxOutputTokens = 1800,
  diagnostics: string[] = []
): Promise<string | null> {
  for (const model of models) {
    try {
      const isGroqGptOss = provider === "Groq" && model.startsWith("openai/gpt-oss-");
      const body = {
        model,
        messages: [{ role: "user", content: prompt }],
        // Groq's GPT-OSS models can reject JSON mode with HTTP 400 even
        // when the prompt already requires strict JSON. Keep JSON mode for
        // other compatible models and validate the returned object ourselves.
        ...(!isGroqGptOss ? { response_format: { type: "json_object" } } : {}),
        temperature: 0.2,
        ...(isGroqGptOss
          ? {
              reasoning_format: "hidden",
              reasoning_effort: "low",
              max_completion_tokens: maxOutputTokens,
            }
          : { max_tokens: maxOutputTokens }),
      };

      let res: Response | null = null;
      let data: any = {};
      // Retry transient throttling and provider outages once before falling
      // through to the next model/provider.
      for (let attempt = 0; attempt < 2; attempt += 1) {
        res = await fetch(endpoint, {
          method: "POST",
          headers: {
            Authorization: "Bearer " + apiKey,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(60000),
        });
        data = await res.json().catch(() => ({}));
        if (res.ok || ![429, 502, 503, 504].includes(res.status) || attempt === 1) break;
        const retryAfter = Number(res.headers.get("retry-after") || 0);
        const delayMs = retryAfter > 0 ? Math.min(retryAfter * 1000, 8000) : 2500;
        diagnostics.push(provider + "/" + model + " HTTP " + res.status + ": transient failure; retrying once");
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
      if (!res?.ok) {
        const reason = String(data?.error?.message || data?.message || "Provider request failed")
          .replace(/\s+/g, " ")
          .slice(0, 240);
        diagnostics.push(provider + "/" + model + " HTTP " + res?.status + ": " + reason);
        console.error("VARC AI (" + provider + "/" + model + ") failed:", res?.status, reason);
        continue;
      }
      const choice = data?.choices?.[0];
      const content = choice?.message?.content;
      if (typeof content === "string" && content.trim()) {
        if (choice?.finish_reason === "length") {
          diagnostics.push(provider + "/" + model + ": output reached the token limit (finish_reason=length)");
          console.warn("VARC AI (" + provider + "/" + model + ") hit its output token limit; trying the next provider/model");
          continue;
        }
        try {
          // Do not return a truncated response: allow the next configured model/provider to try.
          extractJsonObject(content);
          return content;
        } catch (err) {
          const reason = err instanceof Error ? err.message : String(err);
          diagnostics.push(provider + "/" + model + ": invalid/incomplete JSON: " + reason.slice(0, 160));
          console.warn("VARC AI (" + provider + "/" + model + ") returned incomplete JSON; trying the next provider/model");
          continue;
        }
      }
      diagnostics.push(provider + "/" + model + ": empty response");
      console.error("VARC AI (" + provider + "/" + model + ") returned an empty response");
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      diagnostics.push(provider + "/" + model + ": " + reason.slice(0, 200));
      console.error("VARC AI (" + provider + "/" + model + ") failed:", err);
    }
  }
  return null;
}

async function generateJsonWithFallback(
  prompt: string,
  maxOutputTokens = 1800,
  preferGroq = false
): Promise<string> {
  const geminiKey = process.env.GEMINI_API_KEY || "";
  const groqKey = process.env.GROQ_API_KEY || "";
  const openRouterKey = process.env.OPENROUTER_API_KEY || "";
  const providerDiagnostics: string[] = [];

  if (preferGroq && groqKey) {
    const groqResult = await generateOpenAiCompatible(
      "Groq",
      "https://api.groq.com/openai/v1/chat/completions",
      groqKey,
      GROQ_MODELS,
      prompt,
      maxOutputTokens,
      providerDiagnostics
    );
    if (groqResult) return groqResult;
  }

  if (geminiKey) {
    const ai = new GoogleGenAI({ apiKey: geminiKey });
    for (const model of GEMINI_MODELS) {
      for (let attempt = 0; attempt < 2; attempt += 1) {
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
          if (res.text?.trim()) {
            const finishReason = res.candidates?.[0]?.finishReason;
            if (finishReason === "MAX_TOKENS") {
              providerDiagnostics.push("Gemini/" + model + ": output reached the token limit (MAX_TOKENS)");
              console.warn("VARC AI (Gemini/" + model + ") hit its output token limit; trying the next model");
              break;
            }
            try {
              extractJsonObject(res.text);
              return res.text;
            } catch (err) {
              const reason = err instanceof Error ? err.message : String(err);
              providerDiagnostics.push("Gemini/" + model + ": invalid/incomplete JSON: " + reason.slice(0, 160));
              console.warn("VARC AI (Gemini/" + model + ") returned incomplete JSON; trying the next model");
              break;
            }
          }
          providerDiagnostics.push("Gemini/" + model + ": empty response");
          break;
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          providerDiagnostics.push(
            "Gemini/" + model + ": " + message.replace(/\s+/g, " ").slice(0, 240)
          );
          console.error("VARC AI (" + model + ") failed:", err);
          const transient = /429|RESOURCE_EXHAUSTED|quota exceeded|rate.?limit|503|UNAVAILABLE|502|504|temporar/i.test(message);
          if (!transient || attempt === 1) break;
          await new Promise((resolve) => setTimeout(resolve, 2500));
        }
      }
    }
  }

  if (!preferGroq && groqKey) {
    const groqResult = await generateOpenAiCompatible(
      "Groq",
      "https://api.groq.com/openai/v1/chat/completions",
      groqKey,
      GROQ_MODELS,
      prompt,
      maxOutputTokens,
      providerDiagnostics
    );
    if (groqResult) return groqResult;
  }

  if (openRouterKey) {
    const openRouterResult = await generateOpenAiCompatible(
      "OpenRouter",
      "https://openrouter.ai/api/v1/chat/completions",
      openRouterKey,
      OPENROUTER_MODELS,
      prompt,
      maxOutputTokens,
      providerDiagnostics
    );
    if (openRouterResult) return openRouterResult;
  }

  const hasConfiguredProvider = Boolean(geminiKey || groqKey || openRouterKey);
  const summary = providerDiagnostics.slice(0, 5).join(" | ");
  throw new Error(
    hasConfiguredProvider
      ? "AI generation failed. Provider details: " +
        (summary || "No configured provider returned a usable response.")
      : "No AI provider key is configured in this server environment. Configure GEMINI_API_KEY or GROQ_API_KEY."
  );
}

const RC_VAULT_KEY = `cat_ai_lab:varc_vault_v3${getVarcRedisNamespace(process.env.VERCEL_ENV)}`;

async function loadRcEssaysForGeneration(essayIds: string[]): Promise<Array<{
  id: string; title?: string; source?: string; category?: string; excerpt?: string; url?: string; provenance?: string;
}> | null> {
  if (essayIds.length !== 4 || new Set(essayIds).size !== 4 || essayIds.some((id) => !id)) return null;
  const redisUrl = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "";
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "";
  if (!redisUrl || !redisToken) throw new Error("The saved RC archive is unavailable because Redis is not configured.");
  const response = await fetch(redisUrl.replace(/\/$/, ""), {
    method: "POST",
    headers: { Authorization: "Bearer " + redisToken, "Content-Type": "application/json" },
    body: JSON.stringify(["GET", RC_VAULT_KEY]),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error("The saved RC archive could not be checked (Redis HTTP " + response.status + ").");
  const payload = await response.json();
  if (payload?.error) throw new Error("The saved RC archive could not be checked.");
  if (!payload?.result) return null;
  let vault: Record<string, unknown> = typeof payload.result === "string" ? JSON.parse(payload.result) : payload.result;
  if (typeof vault === "string") vault = JSON.parse(vault) as Record<string, unknown>;
  const consumed = new Set(Array.isArray(vault.rcConsumedIds) ? vault.rcConsumedIds.map(String) : []);
  const candidates = [
    ...(Array.isArray(vault.rcLibrary) ? vault.rcLibrary : []),
    ...(Array.isArray(vault.queue) ? vault.queue : []),
    ...(Array.isArray(vault.bookmarks) ? vault.bookmarks : []),
    ...(Array.isArray(vault.readHistory) ? vault.readHistory : []),
  ] as Array<{ id?: unknown; title?: unknown; source?: unknown; category?: unknown; excerpt?: unknown; url?: unknown; provenance?: unknown }>;
  const byId = new Map<string, typeof candidates[number]>();
  for (const essay of candidates) {
    if (essay?.provenance !== "publisher_article" || !essay.id || !essay.url || !essay.excerpt) continue;
    const canonical = String(essay.url).trim().toLowerCase().replace(/[?#].*$/, "").replace(/\/$/, "") || String(essay.id);
    if (consumed.has(canonical)) continue;
    if (!byId.has(String(essay.id))) byId.set(String(essay.id), essay);
  }
  const selected = essayIds.map((id) => byId.get(id));
  if (selected.some((essay) => !essay)) return null;
  const selectedSources = selected.map((essay) => String(essay?.source || "").trim().toLowerCase());
  if (selectedSources.some((source) => !source) || new Set(selectedSources).size !== 4) return null;
  return selected.map((essay) => ({
    id: String(essay!.id),
    title: String(essay!.title || "Reading Comprehension"),
    source: String(essay!.source || ""),
    category: String(essay!.category || "General"),
    excerpt: String(essay!.excerpt || ""),
    url: String(essay!.url || ""),
    provenance: String(essay!.provenance || ""),
  }));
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

function extractJsonObject(raw: string): unknown {
  const cleaned = String(raw || "")
    .replace(/^\\uFEFF/, "")
    .replace(/^\`\`\`(?:json)?\\s*/i, "")
    .replace(/\`\`\`\\s*$/i, "")
    .trim();

  const start = cleaned.indexOf("{");
  if (start < 0) throw new Error("The AI provider response did not contain a JSON object.");

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < cleaned.length; index += 1) {
    const character = cleaned[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (character === "\\\\") escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') inString = true;
    else if (character === "{") depth += 1;
    else if (character === "}") {
      depth -= 1;
      if (depth === 0) return JSON.parse(cleaned.slice(start, index + 1));
    }
  }
  throw new Error("The AI provider returned incomplete JSON. The response may have been cut off.");
}

export async function POST(request: Request) {
  try {
    const declaredLength = Number(request.headers.get("content-length") || 0);
    if (declaredLength > 300_000) {
      return NextResponse.json({ error: "Request is too large. Refresh the essay selection and retry." }, { status: 413 });
    }
    const rawBody = await request.text();
    if (rawBody.length > 300_000) {
      return NextResponse.json({ error: "Request is too large. Refresh the essay selection and retry." }, { status: 413 });
    }
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(rawBody);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Expected a JSON object.");
      body = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
    }
    const mode = typeof body.mode === "string" ? body.mode : "";
    if (!["explain", "summarize", "generate_rc_test"].includes(mode)) {
      return NextResponse.json({ error: "Invalid mode." }, { status: 400 });
    }

    if (mode === "explain") {
      if (body.selectedText !== undefined && typeof body.selectedText !== "string") {
        return NextResponse.json({ error: "Selected text must be a string." }, { status: 400 });
      }
      if (body.contextText !== undefined && typeof body.contextText !== "string") {
        return NextResponse.json({ error: "Passage context must be a string." }, { status: 400 });
      }
      const selectedText = String(body.selectedText || "").trim();
      const fullContext = String(body.contextText || "").slice(0, 60000);

      if (!selectedText || selectedText.length > 450) {
        return NextResponse.json(
          { error: selectedText ? "Select a shorter word, phrase, or sentence (maximum 450 characters)." : "No text selected" },
          { status: 400 }
        );
      }

      const isSingleWord = selectedText.split(/\s+/).length <= 3;
      const normalizedContext = fullContext.replace(/\s+/g, " ");
      const selectedIndex = normalizedContext.toLowerCase().indexOf(selectedText.toLowerCase());
      const contextText = selectedIndex >= 0
        ? normalizedContext.slice(Math.max(0, selectedIndex - 900), Math.min(normalizedContext.length, selectedIndex + selectedText.length + 1100))
        : normalizedContext.slice(0, 2000);

      const prompt = [
        "You are an expert English-to-English vocabulary and reading-comprehension tutor for a CAT aspirant.",
        "Explain the selected text using SIMPLE, NATURAL ENGLISH ONLY. Do not translate it into Hindi or any other language.",
        "Preserve the exact meaning intended by the author in this passage. Do not merely repeat the selected words or give a generic dictionary definition.",
        "",
        "Selected text:",
        '"""' + selectedText + '"""',
        "",
        "Immediate passage context:",
        '"""' + contextText + '"""',
        "",
        "Return one valid JSON object only, with exactly these keys:",
        "{",
        '  "type": "' + (isSingleWord ? "word" : "sentence") + '",',
        '  "simpleMeaning": "' + (isSingleWord
          ? "Explain the word's meaning in this exact context in 1-2 short sentences using common everyday English."
          : "Rewrite the selected phrase or sentence in 1-2 short sentences using simpler English, preserving its argument, qualification and tone.") + '",',
        '  "easySynonymsOrTakeaway": "' + (isSingleWord
          ? "Give 2-4 genuinely usable everyday English synonyms, separated by commas. Do not give a synonym that changes the contextual meaning."
          : "State the central idea of the selected text in one short, plain-English sentence.") + '"',
        "}",
        "",
        "Rules:",
        "- Keep the language accessible to a student with intermediate English.",
        "- For a word, explain the contextual sense, not every dictionary meaning.",
        "- For a sentence, preserve who is claiming what, and any contrast, condition, uncertainty or criticism.",
        "- Do not add facts absent from the passage.",
        "- Do not include markdown fences, headings, extra keys, or commentary.",
        "- All three values must be non-empty strings."
      ].join("\n");

      const parseExplainer = (raw: string) => {
        const value = extractJsonObject(raw);
        if (!value || typeof value !== "object" || Array.isArray(value)) {
          throw new Error("The AI returned an invalid explanation object.");
        }
        const record = value as Record<string, unknown>;
        const simpleMeaning = typeof record.simpleMeaning === "string" ? record.simpleMeaning.trim() : "";
        const easySynonymsOrTakeaway = typeof record.easySynonymsOrTakeaway === "string"
          ? record.easySynonymsOrTakeaway.trim()
          : "";
        if (!simpleMeaning || !easySynonymsOrTakeaway) {
          throw new Error("The AI returned an incomplete explanation.");
        }
        return {
          type: isSingleWord ? "word" : "sentence",
          simpleMeaning,
          easySynonymsOrTakeaway,
        };
      };

      let parsed: ReturnType<typeof parseExplainer>;
      try {
        parsed = parseExplainer(await generateJsonWithFallback(prompt, 700));
      } catch (firstError) {
        const repairPrompt = [
          "Repair the attempted explanation into the required valid JSON.",
          "Do not change contextual meaning. Use simple English only, no Hindi.",
          "Required JSON keys: type, simpleMeaning, easySynonymsOrTakeaway.",
          "Required type: " + (isSingleWord ? "word" : "sentence"),
          "Selected text: " + selectedText,
          "Context: " + contextText,
          "Previous response/error: " + (firstError instanceof Error ? firstError.message : String(firstError)),
          "Return only a valid JSON object with non-empty values."
        ].join("\n");
        parsed = parseExplainer(await generateJsonWithFallback(repairPrompt, 700));
      }
      return NextResponse.json(parsed);
    }

    if (mode === "summarize") {
      if ((body.title !== undefined && typeof body.title !== "string") ||
          typeof body.excerpt !== "string" || !body.excerpt.trim() || body.excerpt.length > 60000) {
        return NextResponse.json({ error: "A non-empty essay excerpt of at most 60,000 characters is required." }, { status: 400 });
      }
      const title = String(body.title || "").slice(0, 300);
      const excerpt = body.excerpt;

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
      const parsed = extractJsonObject(raw);
      return NextResponse.json(parsed);
    }

    if (mode === "generate_rc_test") {
      if (!Array.isArray(body.essays) || body.essays.length !== 4 ||
          body.essays.some((essay) => !essay || typeof essay !== "object" || Array.isArray(essay) ||
            typeof (essay as Record<string, unknown>).id !== "string" ||
            String((essay as Record<string, unknown>).id).length > 200)) {
        return NextResponse.json({ error: "Select exactly four valid essays with unique source IDs." }, { status: 400 });
      }
      const requestedEssays = body.essays;
      if (requestedEssays.length !== 4) {
        return NextResponse.json(
          { error: "Select exactly four unread essays to generate a CAT RC set." },
          { status: 400 }
        );
      }
      const expectedEssayIds = requestedEssays.map((essay: { id?: unknown }) => String(essay?.id || "").trim());
      if (expectedEssayIds.some((id: string) => !id) || new Set(expectedEssayIds).size !== 4) {
        return NextResponse.json(
          { error: "Each selected essay must have a unique source ID." },
          { status: 400 }
        );
      }

      // Resolve every ID against the persisted, unconsumed publisher archive.
      // This blocks client-side edits, synthetic essays and already-used sources.
      const essays = await loadRcEssaysForGeneration(expectedEssayIds);
      if (!essays) {
        return NextResponse.json(
          { error: "One or more selected essays are no longer available in the unread publisher archive. Refresh the RC pool and try again." },
          { status: 409 }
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
          text: selectRcSourcePassage(String(essay.excerpt || ""), 250),
        })
      );
      const unusablePassage = rcSourcePassages.find((passage: { text: string | null }) => !passage.text);
      if (unusablePassage) {
        const title = String(unusablePassage.title || "One selected essay");
        return NextResponse.json(
          {
            error: title + " does not begin with enough context for a standalone RC passage, or does not contain at least 250 complete source words. Refresh the feed and replace this essay.",
          },
          { status: 422 }
        );
      }

      const preparedSources = rcSourcePassages as Array<{
        id: string;
        title: string;
        category: string;
        text: string;
      }>;
      // Generate one passage at a time. A single 16-question response with
      // four lengthy quality audits frequently exceeds provider output limits.
      // Four smaller, independently validated responses are substantially safer.
      const generatedPassages: Array<{ essayId: string; questions: unknown[] }> = [];
      const generationDiagnostics: string[] = [];

      for (let passageIndex = 0; passageIndex < preparedSources.length; passageIndex += 1) {
        const source = preparedSources[passageIndex];
        const passagePrompt = [
          "You are an elite CAT VARC paper setter. Create exactly FOUR difficult CAT-level Reading Comprehension questions from the immutable source passage below.",
          "Return questions in this exact order: main_idea, inference, critical_reasoning, tone_or_detail.",
          "Every question must have exactly one defensible correct option. Test argument structure, synthesis, scope, qualifications, inference or rhetorical function; avoid trivial sentence lookup.",
          "All three distractors must be plausible and close, but each must fail for a specific textual or logical reason. Avoid overlapping options, absurd alternatives, double negatives and outside facts.",
          "Keep all four options comparable in length, specificity, abstraction and grammatical form. Do not make the correct answer conspicuously longer or more nuanced.",
          "Evidence must be one exact continuous quotation of 6–24 words from the passage. Never paraphrase evidence.",
          "The explanation must justify the correct answer and eliminate the closest distractor without referring to option letters.",
          "For every question include qualityAudit with: reasoningPath (at least 12 words and at least two explicit linked reasoning steps), closestDistractorText (copy-paste EXACTLY one incorrect option, character-for-character; never paraphrase it), whyClosestDistractorFails (at least 8 words identifying the precise logical/textual flaw), and whyCorrectAnswerWins (at least 10 words explaining why only this option is supported).",
          "The closestDistractorText must be one of the three wrong options, not the correct option. Copy its full option text exactly, including punctuation.",
          "Do not use generic audit statements such as 'it is not supported' or 'the passage does not say so'. Explain the precise scope shift, causal leap, overgeneralisation, reversal, missing qualification or contradiction.",
          "Before returning, solve each question independently with the answer key hidden and verify that no second option is defensible. Then mechanically compare closestDistractorText against the three wrong options and repair any mismatch.",
          "Do not reproduce, summarize, rewrite, expand or shorten the passage. Return questions only.",
          "",
          "SOURCE ESSAY ID: " + source.id,
          "SOURCE TITLE: " + source.title,
          "SOURCE CATEGORY: " + source.category,
          "SOURCE PASSAGE:",
          '"""' + source.text + '"""',
          "",
          "Return ONLY valid JSON in this exact structure:",
          '{ "questions": [ { "questionType": "main_idea | inference | critical_reasoning | tone_or_detail", "question": "Question stem", "options": { "A": "Option A", "B": "Option B", "C": "Option C", "D": "Option D" }, "correctAnswer": "A", "evidence": "Exact 6–24 word quotation", "explanation": "Reasoned explanation without option letters", "qualityAudit": { "reasoningPath": "Two linked reasoning steps", "closestDistractorText": "Exact text of one wrong option", "whyClosestDistractorFails": "Specific textual or logical flaw", "whyCorrectAnswerWins": "Why uniquely supported" } } ] }',
        ].join("\n");

        let passageQuestions: unknown[] | null = null;
        let lastError = "";
        for (let attempt = 0; attempt < 3; attempt += 1) {
          const retryPrompt = attempt === 0 ? passagePrompt : [
            passagePrompt,
            "",
            "MANDATORY TARGETED REPAIR: Your previous response failed these exact server checks:",
            lastError,
            "Repair EVERY listed issue before returning. Do not merely repeat the previous response.",
            "For reasoningPath, write at least 18 words and make the chain explicit with two linked steps: first identify the relevant textual premise, then explain how it supports or limits the conclusion.",
            "For closestDistractorText, copy the FULL text of exactly one incorrect option from the same question. Copy it character-for-character, including punctuation. Never copy the correct option and never paraphrase.",
            "For whyClosestDistractorFails, explain the precise flaw in that selected wrong option in at least 10 words.",
            "For whyCorrectAnswerWins, explain why the correct option alone follows from the passage in at least 12 words.",
            "Keep all four question types in the required order and retain four distinct A-D options.",
            "CRITICAL EVIDENCE REPAIR: Every question MUST contain an evidence field with one exact, continuous quotation of 6–24 words copied verbatim from the SOURCE PASSAGE. The quotation must be present in the source with the same words and order. Do not leave evidence blank, null, omitted, paraphrased, or invented. Choose a passage sentence that directly supports the correct answer.",
            "Before returning, check each of the four evidence strings against the source passage character-for-character (allowing only whitespace and curly-quote normalization).",
            "Return a fresh complete JSON object with exactly four complete question objects and every qualityAudit field. Do not omit or abbreviate any field."
          ].join("\n");
          try {
            const raw = await generateJsonWithFallback(retryPrompt, 5000, true);
            const parsedOne = extractJsonObject(raw);
            if (!parsedOne || typeof parsedOne !== "object" || Array.isArray(parsedOne) ||
                !("questions" in parsedOne) || !Array.isArray((parsedOne as { questions?: unknown }).questions) ||
                (parsedOne as { questions: unknown[] }).questions.length !== 4) {
              throw new Error("Provider did not return exactly four complete questions for passage " + (passageIndex + 1) + ".");
            }
            const questions = (parsedOne as { questions: unknown[] }).questions.map((question) => makeExplanationShuffleSafe(question));
            const auditIssues: string[] = [];
            questions.forEach((question, questionIndex) => {
              if (!question || typeof question !== "object") {
                auditIssues.push("Question " + (questionIndex + 1) + " is not an object.");
                return;
              }
              const q = question as Record<string, unknown>;
              if (typeof q.evidence === "string") {
                const exactQuote = recoverExactEvidenceQuote(source.text, q.evidence);
                if (exactQuote) q.evidence = exactQuote;
              }
              const evidence = typeof q.evidence === "string" ? q.evidence.trim() : "";
              const normalizedEvidence = (value: string) => value
                .normalize("NFKC")
                .replace(/[“”]/g, '"')
                .replace(/[‘’]/g, "'")
                .replace(/\s+/g, " ")
                .trim()
                .toLowerCase();
              const evidenceWordCount = evidence.split(/\s+/).filter(Boolean).length;
              if (evidenceWordCount < 6 || evidenceWordCount > 24 ||
                  !normalizedEvidence(source.text).includes(normalizedEvidence(evidence))) {
                auditIssues.push("Question " + (questionIndex + 1) + " must include one exact continuous 6–24 word quotation copied from the source passage as evidence.");
              }
              const audit = q.qualityAudit && typeof q.qualityAudit === "object"
                ? q.qualityAudit as Record<string, unknown>
                : null;
              const options = q.options && typeof q.options === "object"
                ? q.options as Record<string, unknown>
                : null;
              if (!audit || !options) {
                auditIssues.push("Question " + (questionIndex + 1) + " is missing options or qualityAudit.");
                return;
              }
              const words = (value: unknown) => typeof value === "string" ? value.trim().split(/\s+/).filter(Boolean).length : 0;
              if (words(audit.reasoningPath) < 12) auditIssues.push("Question " + (questionIndex + 1) + " reasoningPath needs at least 12 words and linked reasoning steps.");
              if (words(audit.whyClosestDistractorFails) < 8) auditIssues.push("Question " + (questionIndex + 1) + " whyClosestDistractorFails needs at least 8 specific words.");
              if (words(audit.whyCorrectAnswerWins) < 10) auditIssues.push("Question " + (questionIndex + 1) + " whyCorrectAnswerWins needs at least 10 specific words.");
              const answer = String(q.correctAnswer || "");
              const wrongOptions = ["A", "B", "C", "D"]
                .filter((letter) => letter !== answer)
                .map((letter) => options[letter])
                .filter((value): value is string => typeof value === "string");
              const candidate = String(audit.closestDistractorText || "").trim();
              const normalized = (value: string) => value
                .normalize("NFKC")
                .toLowerCase()
                .replace(/[“”„‟]/g, '"')
                .replace(/[‘’‚‛]/g, "'")
                .replace(/[‐‑‒–—−]/g, "-")
                .replace(/\s+/g, " ")
                .trim();
              const exactWrongOption = wrongOptions.find((option) => normalized(option) === normalized(candidate));
              if (!exactWrongOption) {
                auditIssues.push("Question " + (questionIndex + 1) + " closestDistractorText must copy one complete incorrect option exactly.");
              } else {
                // Canonicalize harmless casing/whitespace differences only; never
                // substitute a different distractor or weaken the content check.
                audit.closestDistractorText = exactWrongOption;
              }
            });
            if (auditIssues.length) throw new Error(auditIssues.join(" "));
            passageQuestions = questions;
            break;
          } catch (err) {
            lastError = err instanceof Error ? err.message : String(err);
            generationDiagnostics.push("Passage " + (passageIndex + 1) + " attempt " + (attempt + 1) + ": " + lastError.slice(0, 180));
          }
        }

        if (!passageQuestions) {
          console.error("VARC RC per-passage generation failed:", generationDiagnostics);
          return NextResponse.json(
            {
              error: "Passage " + (passageIndex + 1) + " ke 4 questions complete generate nahi ho paaye. Retry karo; tumhare essays consume nahi hue hain.",
              validationErrors: generationDiagnostics.slice(-3),
            },
            { status: 502 }
          );
        }
        generatedPassages.push({ essayId: source.id, questions: passageQuestions });
      }

      const parsed: unknown = attachRcSourcePassages(
        { passages: generatedPassages },
        preparedSources
      );
      const validationErrors = validateRcTestResponse(parsed, expectedEssayIds);
      if (validationErrors.length > 0) {
        console.error("VARC RC combined output failed independent validation:", validationErrors);
        return NextResponse.json(
          {
            error: "RC questions generate hue, lekin final quality checks pass nahi hue. Essays consume nahi hue; retry kar sakte ho.",
            validationErrors,
          },
          { status: 502 }
        );
      }

      // The model's correct-answer position is never trusted as the final
      // displayed position. Shuffle option text and enforce 4 A / 4 B / 4 C / 4 D.
      const balanced = rebalanceRcAnswerOptions(parsed);
      const balancedErrors = validateRcTestResponse(balanced, expectedEssayIds, true);
      if (balancedErrors.length > 0) {
        console.error("VARC RC balanced output failed validation:", balancedErrors);
        return NextResponse.json(
          { error: "The RC answer key could not be balanced safely. Please retry." },
          { status: 500 }
        );
      }

      return NextResponse.json(balanced);
    }

    return NextResponse.json({ error: "Invalid mode" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "VARC AI request failed" },
      { status: 500 }
    );
  }
}
