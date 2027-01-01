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

      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(60000),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const reason = String(data?.error?.message || data?.message || "Provider request failed")
          .replace(/\s+/g, " ")
          .slice(0, 240);
        diagnostics.push(provider + "/" + model + " HTTP " + res.status + ": " + reason);
        console.error("VARC AI (" + provider + "/" + model + ") failed:", res.status, reason);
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
            continue;
          }
          try {
            extractJsonObject(res.text);
            return res.text;
          } catch (err) {
            const reason = err instanceof Error ? err.message : String(err);
            providerDiagnostics.push("Gemini/" + model + ": invalid/incomplete JSON: " + reason.slice(0, 160));
            console.warn("VARC AI (Gemini/" + model + ") returned incomplete JSON; trying the next model");
            continue;
          }
        }
        providerDiagnostics.push("Gemini/" + model + ": empty response");
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        providerDiagnostics.push(
          "Gemini/" + model + ": " + message.replace(/\s+/g, " ").slice(0, 240)
        );
        console.error("VARC AI (" + model + ") failed:", err);
        if (/429|RESOURCE_EXHAUSTED|quota exceeded|rate.?limit/i.test(message)) break;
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
    const body = await request.json();
    const mode = body.mode as string;

    if (mode === "explain") {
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
      const parsed = extractJsonObject(raw);
      return NextResponse.json(parsed);
    }

    if (mode === "generate_rc_test") {
      const requestedEssays = Array.isArray(body.essays) ? body.essays.slice(0, 4) : [];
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
          text: selectRcSourcePassage(String(essay.excerpt || ""), 250, 900),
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
        "You are an elite CAT VARC paper setter and an independent question-quality examiner. Create a rigorous 4-passage, 16-question CAT RC set from the four immutable source passages below.\n\n",
        "For EACH passage create exactly four questions, in this exact order and with these exact questionType values:\n",
        "1. main_idea — central thesis, purpose or overall argumentative structure; do not ask a trivial topic-identification question.\n",
        "2. inference — a defensible implication that requires connecting ideas, not copying a sentence.\n",
        "3. critical_reasoning — an assumption, strengthen, weaken or logical evaluation question grounded in the author's actual argument.\n",
        "4. tone_or_detail — nuanced authorial tone, rhetorical function or a detail whose significance must be interpreted.\n\n",
        "QUALITY RULES — apply these before returning JSON:\n",
        "- Each question must have EXACTLY ONE defensible correct option. Check all four options individually; reject or rewrite any question where a second option could also be defended.\n",
        "- Every correct answer must be directly supported by the passage's reasoning. Do not use outside facts, invented events, unsupported motives or assumptions absent from the text.\n",
        "- Distractors must be plausible and close to the passage's subject, but each must be wrong for a specific textual or logical reason. Do not use absurd, unrelated or obviously fabricated alternatives.\n",
        "- Avoid questions whose answer is a near-verbatim sentence lookup. Prefer inference, argument structure, scope, qualification and authorial intent.\n",
        "- Do not overstate qualified claims. Preserve words such as may, sometimes, tends, suggests and could.\n",
        "- Do not write ambiguous negatives, double negatives, overlapping options or options that differ only stylistically.\n",
        "- Keep options similar in length, specificity and grammatical form.\n",
        "- Provide an evidence field containing one exact, continuous 6–24 word quotation from the passage that supports the correct answer. Do not paraphrase this quotation.\n",
        "- The explanation must justify the correct reasoning and briefly eliminate the closest distractor. Never refer to option letters (A/B/C/D), because the server will rearrange option positions after validation.\n",
        "- CAT DIFFICULTY BAR: write at the level of the hardest credible CAT RC items, not generic comprehension worksheets. Every item must require interpretation, synthesis, scope control, argument evaluation, or close reading of rhetorical function. A question answerable by copying one sentence is unacceptable unless it tests that sentence function or implication.\\n",
        "- MAIN IDEA: test the precise thesis, argumentative movement or purpose; avoid broad topic labels and lists of subjects.\\n",
        "- INFERENCE: require at least two linked textual cues or a premise plus qualification. Choose the narrowest defensible implication; never turn possibility into certainty.\\n",
        "- CRITICAL REASONING: identify the actual claim and support before constructing a strengthen/weaken/assumption question. Target a necessary link in that argument, not an unrelated fact.\\n",
        "- TONE / FUNCTION: distinguish attitude from subject matter. Test why a comparison, example, concession, quotation or qualification is used, not a generic mood word.\\n",
        "- DISTRACTOR STANDARD: all three wrong options must be credible to a careful but imperfect reader. Use distinct traps such as scope shift, reversed causality, overgeneralisation, partial truth, misattributed view, or ignoring a qualification. No absurd, unrelated, extreme or grammatically mismatched options.\\n",
        "- OPTION PARITY: keep all four options comparable in length, abstraction, specificity and syntax. The correct option must not be conspicuously longer, more nuanced or more qualified.\\n",
        "- SOLVE-BLIND CHECK: assess every option as if the answer key were hidden. Explain why the strongest competing option is tempting but fails, and why the keyed option is uniquely better supported. Rewrite any item where this distinction is imprecise.\\n",
        "- Require a qualityAudit object for every question: reasoningPath (at least two linked reasoning steps), closestDistractorText (exact text of one wrong option), whyClosestDistractorFails (specific textual/logical flaw), and whyCorrectAnswerWins (why uniquely supported).\\n",
        "- Before returning, independently re-check answer key, evidence quotation, question type, distractor plausibility and uniqueness for all 16 questions.\\n\\n",
        "The source text is final and immutable. Do not rewrite, summarize, expand, shorten or reproduce the passage in the response. Return questions only. Preserve exact essay IDs and original passage order.\n\n",
        "SOURCE PASSAGES:\n",
        passagesInput,
        "\n\nReturn ONLY valid JSON with this exact structure:\n",
        '{ "passages": [ { "essayId": "exact source ID", "questions": [ { "questionType": "main_idea | inference | critical_reasoning | tone_or_detail", "question": "CAT-level question stem", "options": { "A": "Option A", "B": "Option B", "C": "Option C", "D": "Option D" }, "correctAnswer": "A", "evidence": "Exact continuous quotation of 6–24 words from the passage", "explanation": "Reasoned explanation without referring to option letters", "qualityAudit": { "reasoningPath": "Two linked reasoning steps", "closestDistractorText": "A plausible but incorrect option text", "whyClosestDistractorFails": "Specific textual or logical flaw", "whyCorrectAnswerWins": "Why this is uniquely supported" } } ] } ] }',
      ].join("");

      // Source passages are attached server-side. The model returns questions only;
      // output budget and provider fallback protect the full 16-question JSON payload.
      let parsed: unknown = null;
      let validationErrors: string[] = [];
      let generationError = '';

      // Retry once with concrete validation feedback, without weakening checks.
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const retryPrompt = attempt === 0 ? prompt : [
          prompt,
          '\n\nREPAIR THE PREVIOUS FAILED OUTPUT. Fix every validation failure below:',
          validationErrors.join('\n- '),
          generationError,
          '\nReturn a fresh complete JSON object. Each evidence value MUST be copied verbatim from the supplied passage, character-for-character; do not paraphrase. Keep each quotation between 6 and 24 words. Explanations must never mention option letters or identify choices by A/B/C/D. Re-check every quotation against the passage.'
        ].join('\n');

        try {
          // Sixteen questions plus the required quality audits can exceed a small
          // completion budget. Give the provider enough room and reject truncation
          // before parsing/validating so a partial JSON response is never accepted.
          const raw = await generateJsonWithFallback(retryPrompt, 10000, true);
          parsed = attachRcSourcePassages(extractJsonObject(raw), preparedSources);
          if (parsed && typeof parsed === "object" && "passages" in parsed && Array.isArray(parsed.passages)) {
            parsed.passages = parsed.passages.map((passage: unknown) => {
              if (!passage || typeof passage !== "object" || !("questions" in passage) || !Array.isArray(passage.questions)) return passage;
              return {
                ...passage,
                questions: passage.questions.map((question: unknown) => makeExplanationShuffleSafe(question)),
              };
            });
          }
          if (parsed && typeof parsed === "object" && "passages" in parsed && Array.isArray(parsed.passages)) {
            parsed.passages.forEach((passage, passageIndex) => {
              if (!passage || typeof passage !== "object" || !("questions" in passage) || !Array.isArray(passage.questions)) return;
              const sourceText = preparedSources[passageIndex]?.text || "";
              passage.questions.forEach((question: unknown) => {
                if (!question || typeof question !== "object" || !("evidence" in question) || typeof question.evidence !== "string") return;
                const exactQuote = recoverExactEvidenceQuote(sourceText, question.evidence);
                if (exactQuote) question.evidence = exactQuote;
              });
            });
          }
          validationErrors = validateRcTestResponse(parsed, expectedEssayIds);
          generationError = '';
          if (validationErrors.length === 0) break;
        } catch (err) {
          generationError = err instanceof Error ? err.message : String(err);
          validationErrors = ['The model response could not be parsed or attached to source passages: ' + generationError];
        }
      }

      if (validationErrors.length > 0 || !parsed) {
        console.error('VARC RC output failed independent validation after repair attempt:', validationErrors);
        return NextResponse.json(
          {
            error: 'AI ne RC questions banaye, lekin evidence quotation ya explanation checks pass nahi hue. Ek baar retry karo; agar phir fail ho, source essays refresh karo.',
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
