type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function validateRcTestResponse(
  value: unknown,
  expectedEssayIds: string[]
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
    errors.push(`Expected exactly 4 passages; received ${passages.length}.`);
  }

  const seenIds = new Set<string>();
  passages.forEach((passage, index) => {
    const label = `Passage ${index + 1}`;
    if (!isRecord(passage)) {
      errors.push(`${label} must be an object.`);
      return;
    }

    const expectedId = expectedEssayIds[index];
    if (passage.essayId !== expectedId) {
      errors.push(`${label} must retain source essay ID ${expectedId} in the original order.`);
    }
    if (nonEmptyString(passage.essayId)) {
      if (seenIds.has(passage.essayId)) errors.push(`${label} duplicates an essay ID.`);
      seenIds.add(passage.essayId);
    }

    if (!nonEmptyString(passage.title)) errors.push(`${label} is missing its title.`);
    if (!nonEmptyString(passage.category)) errors.push(`${label} is missing its category.`);
    if (!nonEmptyString(passage.text)) {
      errors.push(`${label} is missing its reading passage text.`);
    } else {
      const words = passage.text.trim().split(/\s+/).filter(Boolean).length;
      if (words < 400 || words > 550) {
        errors.push(`${label} must contain 400–550 words; received ${words}.`);
      }
    }

    if (!Array.isArray(passage.questions) || passage.questions.length !== 4) {
      errors.push(`${label} must contain exactly 4 questions.`);
      return;
    }

    passage.questions.forEach((question, questionIndex) => {
      const questionLabel = `${label}, question ${questionIndex + 1}`;
      if (!isRecord(question)) {
        errors.push(`${questionLabel} must be an object.`);
        return;
      }
      if (!nonEmptyString(question.question)) errors.push(`${questionLabel} is missing its stem.`);
      if (!nonEmptyString(question.explanation)) errors.push(`${questionLabel} is missing its explanation.`);
      if (!["A", "B", "C", "D"].includes(String(question.correctAnswer))) {
        errors.push(`${questionLabel} has an invalid correct answer.`);
      }
      if (!isRecord(question.options)) {
        errors.push(`${questionLabel} must contain A–D options.`);
        return;
      }
      const optionRecord = question.options as JsonRecord;
      const options = ["A", "B", "C", "D"].map((key) => optionRecord[key]);
      if (options.some((option) => !nonEmptyString(option))) {
        errors.push(`${questionLabel} must contain four non-empty A–D options.`);
      } else if (new Set(options.map((option) => String(option).trim().toLowerCase())).size !== 4) {
        errors.push(`${questionLabel} contains duplicate answer options.`);
      }
    });
  });

  return errors;
}
