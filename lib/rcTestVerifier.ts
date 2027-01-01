const DEPENDENT_OPENING =
  /^(?:and yet|yet|however|nevertheless|therefore|thus|moreover|furthermore|instead|still|even so|whatever|whichever|whoever|these|those|such|this|it|they|their|them|he|she|his|her|its|another|a further|an important further|the latter|the former|also|rather|similarly|likewise|by contrast|in contrast|as a result|in addition|consequently)\b/i;

function getRcPassageOpeningIssue(text: string): string | null {
  const normalized = String(text || "").trim();
  if (!normalized) return "The source passage is empty.";
  const firstSentence = Array.from(
    new Intl.Segmenter("en", { granularity: "sentence" }).segment(normalized)
  )[0]?.segment.trim() || normalized;
  if (DEPENDENT_OPENING.test(firstSentence)) {
    return "The article text begins mid-argument and depends on missing earlier context.";
  }
  if (firstSentence.split(/\s+/).filter(Boolean).length < 6) {
    return "The article opening is too fragmentary to stand alone.";
  }
  if (!/[.!?]["'’”)]?$/.test(normalized)) {
    return "The selected source passage ends before a complete sentence.";
  }
  return null;
}

type JsonRecord = Record<string, unknown>;
export const RC_QUESTION_TYPES = [
  "main_idea",
  "inference",
  "critical_reasoning",
  "tone_or_detail",
] as const;

export type RcQuestionType = (typeof RC_QUESTION_TYPES)[number];

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function wordCount(value: string): number {
  return value.trim().split(/\s+/).filter(Boolean).length;
}

function normalizeEvidenceWords(value: string): string[] {
  return normalizeEvidence(value)
    .replace(/[^a-z0-9'"]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Models sometimes paraphrase a quotation or return a quotation that is too
 * long. Recover only a contiguous verbatim span that is actually present in
 * the source. Never synthesize or paraphrase evidence.
 */
export function recoverExactEvidenceQuote(source: string, candidate: string): string | null {
  const sourceMatches = Array.from(
    source.matchAll(/[\\p{L}\\p{N}]+(?:['’][\\p{L}\\p{N}]+)*/gu)
  );
  const sourceWords = sourceMatches.map((match) => normalizeEvidenceWords(match[0])[0] || "");
  const candidateWords = normalizeEvidenceWords(candidate);
  if (sourceWords.length < 6 || candidateWords.length < 6) return null;

  let bestLength = 0;
  let bestStart = -1;
  let previous = new Array<number>(sourceWords.length + 1).fill(0);

  for (const word of candidateWords) {
    const current = new Array<number>(sourceWords.length + 1).fill(0);
    for (let index = 1; index <= sourceWords.length; index += 1) {
      if (word === sourceWords[index - 1]) {
        current[index] = previous[index - 1] + 1;
        if (current[index] > bestLength) {
          bestLength = current[index];
          bestStart = index - bestLength;
        }
      }
    }
    previous = current;
  }

  if (bestLength < 6 || bestStart < 0) return null;
  const take = Math.min(bestLength, 24);
  const startMatch = sourceMatches[bestStart];
  const endMatch = sourceMatches[bestStart + take - 1];
  if (!startMatch || !endMatch || startMatch.index === undefined || endMatch.index === undefined) return null;

  let endOffset = endMatch.index + endMatch[0].length;
  while (endOffset < source.length && /[,.;:!?…)"'’”\\]]/.test(source[endOffset])) endOffset += 1;
  return source.slice(startMatch.index, endOffset).trim();
}

/**
 * Rewrite model explanations that refer to A/B/C/D into option-text references.
 * This is safe before option shuffling because the explanation follows the
 * semantic option text, never its temporary letter label.
 */
export function makeExplanationShuffleSafe(question: unknown): unknown {
  if (!isRecord(question) || typeof question.explanation !== "string" || !isRecord(question.options)) return question;
  let explanation = question.explanation;
  for (const letter of ["A", "B", "C", "D"] as const) {
    const optionText = question.options[letter];
    if (typeof optionText !== "string" || !optionText.trim()) continue;
    const quoted = "the statement “" + optionText.trim() + "”";
    explanation = explanation
      .replace(new RegExp("\\b(option|choice)\\s+" + letter + "\\b", "gi"), quoted)
      .replace(new RegExp("\\b(?:the\\s+)?correct\\s+answer\\s*(?:is|:)\\s*" + letter + "\\b", "gi"), "the correct statement “" + optionText.trim() + "”")
      .replace(new RegExp("(?<!correct )\\b(?:the\\s+)?answer\\s*(?:is|:)\\s*" + letter + "\\b", "gi"), quoted);
  }
  return { ...question, explanation };
}

function normalizeEvidence(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/&ldquo;|&rdquo;/gi, '"')
    .replace(/&lsquo;|&rsquo;/gi, "'")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function getRcAnswerDistribution(value: unknown): Record<"A" | "B" | "C" | "D", number> {
  const counts = { A: 0, B: 0, C: 0, D: 0 };
  if (!isRecord(value) || !Array.isArray(value.passages)) return counts;
  for (const passage of value.passages) {
    if (!isRecord(passage) || !Array.isArray(passage.questions)) continue;
    for (const question of passage.questions) {
      if (isRecord(question) && ["A", "B", "C", "D"].includes(String(question.correctAnswer))) {
        counts[question.correctAnswer as keyof typeof counts] += 1;
      }
    }
  }
  return counts;
}

export function validateRcTestResponse(
  value: unknown,
  expectedEssayIds: string[],
  requireBalancedAnswerPositions = false
): string[] {
  const errors: string[] = [];
  if (!isRecord(value) || !Array.isArray(value.passages)) {
    return ["Response must contain a passages array."];
  }
  if (expectedEssayIds.length !== 4) {
    return ["Exactly four source essays are required to generate a CAT RC set."];
  }

  const passages = value.passages;
  if (passages.length !== 4) {
    errors.push("Expected exactly 4 passages; received " + passages.length + ".");
  }

  const seenIds = new Set<string>();
  passages.forEach((passage, index) => {
    const label = "Passage " + (index + 1);
    if (!isRecord(passage)) {
      errors.push(label + " must be an object.");
      return;
    }

    const expectedId = expectedEssayIds[index];
    if (passage.essayId !== expectedId) {
      errors.push(label + " must retain source essay ID " + expectedId + " in the original order.");
    }
    if (nonEmptyString(passage.essayId)) {
      if (seenIds.has(passage.essayId)) errors.push(label + " duplicates an essay ID.");
      seenIds.add(passage.essayId);
    }

    if (!nonEmptyString(passage.title)) errors.push(label + " is missing its title.");
    if (!nonEmptyString(passage.category)) errors.push(label + " is missing its category.");
    if (!nonEmptyString(passage.text)) {
      errors.push(label + " is missing its reading passage text.");
    } else {
      const words = wordCount(passage.text);
      if (words < 250) {
        errors.push(label + " is too short to support a full CAT-level RC set; received " + words + " words.");
      }
      const openingIssue = getRcPassageOpeningIssue(passage.text);
      if (openingIssue) errors.push(label + ": " + openingIssue);
      if (passage.text.split(/\n{2,}/).filter((part) => part.trim()).length < 2) {
        errors.push(label + " must preserve at least two source paragraphs.");
      }
    }

    if (!Array.isArray(passage.questions) || passage.questions.length !== 4) {
      errors.push(label + " must contain exactly 4 questions.");
      return;
    }

    const seenTypes = new Set<string>();
    const seenStems = new Set<string>();
    passage.questions.forEach((question, questionIndex) => {
      const questionLabel = label + ", question " + (questionIndex + 1);
      if (!isRecord(question)) {
        errors.push(questionLabel + " must be an object.");
        return;
      }

      if (!nonEmptyString(question.question)) {
        errors.push(questionLabel + " is missing its stem.");
      } else {
        const normalizedStem = question.question.trim().toLowerCase().replace(/\s+/g, " ");
        if (seenStems.has(normalizedStem)) errors.push(questionLabel + " duplicates another question stem.");
        seenStems.add(normalizedStem);
      }

      if (!RC_QUESTION_TYPES.includes(question.questionType as RcQuestionType)) {
        errors.push(questionLabel + " has an invalid questionType.");
      } else {
        if (seenTypes.has(question.questionType as string)) errors.push(label + " repeats question type " + String(question.questionType) + ".");
        seenTypes.add(question.questionType as string);
        const expectedType = RC_QUESTION_TYPES[questionIndex];
        if (question.questionType !== expectedType) {
          errors.push(questionLabel + " must be the " + expectedType + " question in the required question order.");
        }
      }

      const qualityAudit = isRecord(question.qualityAudit) ? question.qualityAudit : null;
      if (!qualityAudit || !nonEmptyString(qualityAudit.reasoningPath) || !nonEmptyString(qualityAudit.closestDistractorText) || !nonEmptyString(qualityAudit.whyClosestDistractorFails) || !nonEmptyString(qualityAudit.whyCorrectAnswerWins)) {
        errors.push(questionLabel + " is missing its independent difficulty and closest-distractor audit.");
      } else {
        const reasoningWords = wordCount(qualityAudit.reasoningPath);
        const distractorWords = wordCount(qualityAudit.whyClosestDistractorFails);
        const correctAnswerWords = wordCount(qualityAudit.whyCorrectAnswerWins);
        if (reasoningWords < 12 || distractorWords < 8 || correctAnswerWords < 10) {
          errors.push(questionLabel + " quality audit is too superficial: reasoningPath needs 12 words, distractor rejection 8 words, and correct-answer justification 10 words.");
        }
        const qualityOptions = isRecord(question.options) ? question.options : null;
        if (qualityOptions) {
          const closest = String(qualityAudit.closestDistractorText).trim().toLowerCase();
          const correct = String(qualityOptions[String(question.correctAnswer)] || "").trim().toLowerCase();
          const wrongOptions = ["A", "B", "C", "D"]
            .filter((letter) => letter !== String(question.correctAnswer))
            .map((letter) => String(qualityOptions[letter] || "").trim().toLowerCase());
          if (closest === correct) errors.push(questionLabel + " identifies the correct option text as its closest distractor.");
          else if (!wrongOptions.includes(closest)) errors.push(questionLabel + " closestDistractorText must exactly match one of the three incorrect options.");
        }
      }

      if (!nonEmptyString(question.explanation)) {
        errors.push(questionLabel + " is missing its explanation.");
      } else if (/\b(?:option|choice)\s+[ABCD]\b|\b(?:correct answer|answer)\s*(?:is|:)\s*[ABCD]\b/i.test(question.explanation)) {
        errors.push(questionLabel + " explanation refers to an option letter and would break when options are shuffled.");
      }

      if (!nonEmptyString(question.evidence)) {
        errors.push(questionLabel + " is missing a source evidence quotation.");
      } else {
        const evidenceWords = wordCount(question.evidence);
        if (evidenceWords < 6 || evidenceWords > 24) {
          errors.push(questionLabel + " evidence must be a concise 6–24 word quotation.");
        }
        if (nonEmptyString(passage.text) &&
            !normalizeEvidence(passage.text).includes(normalizeEvidence(question.evidence))) {
          errors.push(questionLabel + " evidence is not an exact quotation from its passage.");
        }
      }

      if (!["A", "B", "C", "D"].includes(String(question.correctAnswer))) {
        errors.push(questionLabel + " has an invalid correct answer.");
      }

      if (!isRecord(question.options)) {
        errors.push(questionLabel + " must contain A–D options.");
        return;
      }
      const optionRecord = question.options as JsonRecord;
      const options = ["A", "B", "C", "D"].map((key) => optionRecord[key]);
      if (options.some((option) => !nonEmptyString(option))) {
        errors.push(questionLabel + " must contain four non-empty A–D options.");
      } else if (new Set(options.map((option) => String(option).trim().toLowerCase())).size !== 4) {
        errors.push(questionLabel + " contains duplicate answer options.");
      } else {
        const lengths = options.map((option) => wordCount(String(option)));
        const shortest = Math.max(1, Math.min(...lengths));
        const longest = Math.max(...lengths);
        if (longest > shortest * 2.8 && longest - shortest > 9) {
          errors.push(questionLabel + " has conspicuously uneven option lengths; revise for CAT-level option parity.");
        }
      }
    });

    if (seenTypes.size !== 4) {
      errors.push(label + " must include exactly one main-idea, inference, critical-reasoning and tone/detail question.");
    }
  });

  if (requireBalancedAnswerPositions) {
    const distribution = getRcAnswerDistribution(value);
    for (const letter of ["A", "B", "C", "D"] as const) {
      if (distribution[letter] !== 4) {
        errors.push("Balanced answer positions require exactly 4 correct answers at " + letter + "; received " + distribution[letter] + ".");
      }
    }
  }

  return errors;
}
