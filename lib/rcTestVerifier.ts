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
      if (words < 400 || words > 450) {
        errors.push(label + " must contain 400–450 words; received " + words + ".");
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
