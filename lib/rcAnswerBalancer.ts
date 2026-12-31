import { randomInt } from "node:crypto";

type AnswerLetter = "A" | "B" | "C" | "D";
type JsonRecord = Record<string, unknown>;
const LETTERS: AnswerLetter[] = ["A", "B", "C", "D"];

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function shuffled<T>(input: T[]): T[] {
  const result = [...input];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = randomInt(index + 1);
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}

/**
 * Reorders option text without changing the correct answer, then distributes
 * answer positions evenly across the complete 16-question mock: 4 A, 4 B,
 * 4 C and 4 D. Question order and source passages remain unchanged.
 */
export function rebalanceRcAnswerOptions(value: unknown): unknown {
  if (!isRecord(value) || !Array.isArray(value.passages) || value.passages.length !== 4) {
    throw new Error("Cannot balance answer positions: the response must contain four passages.");
  }

  const totalQuestions = value.passages.reduce((total, passage) => {
    if (!isRecord(passage) || !Array.isArray(passage.questions)) return total;
    return total + passage.questions.length;
  }, 0);
  if (totalQuestions !== 16) {
    throw new Error("Cannot balance answer positions: exactly sixteen questions are required.");
  }

  const passages = value.passages.map((passage) => {
    if (!isRecord(passage) || !Array.isArray(passage.questions) || passage.questions.length !== 4) {
      throw new Error("Cannot balance answer positions: every passage must contain exactly four questions.");
    }
    // Balance each passage independently: exactly one correct A, B, C and D.
    const targetPositions = shuffled<AnswerLetter>(["A", "B", "C", "D"]);
    if (!isRecord(passage) || !Array.isArray(passage.questions)) {
      throw new Error("Cannot balance answer positions: a passage has no questions array.");
    }

    let questionIndex = 0;
    const questions = passage.questions.map((question) => {
      if (!isRecord(question) || !isRecord(question.options)) {
        throw new Error("Cannot balance answer positions: a question has invalid options.");
      }

      const correctLetter = String(question.correctAnswer) as AnswerLetter;
      if (!LETTERS.includes(correctLetter)) {
        throw new Error("Cannot balance answer positions: a question has no valid correct answer.");
      }

      const optionRecord = question.options as JsonRecord;
      const correctText = optionRecord[correctLetter];
      const distractors = LETTERS
        .filter((letter) => letter !== correctLetter)
        .map((letter) => optionRecord[letter]);
      if (typeof correctText !== "string" || distractors.some((item) => typeof item !== "string")) {
        throw new Error("Cannot balance answer positions: every question must have four text options.");
      }

      const targetLetter = targetPositions[questionIndex];
      questionIndex += 1;
      const shuffledDistractors = shuffled(distractors as string[]);
      const options: Record<AnswerLetter, string> = {} as Record<AnswerLetter, string>;
      let distractorIndex = 0;

      for (const letter of LETTERS) {
        options[letter] = letter === targetLetter
          ? correctText
          : shuffledDistractors[distractorIndex++];
      }

      return {
        ...question,
        options,
        correctAnswer: targetLetter,
      };
    });

    return { ...passage, questions };
  });

  return { ...value, passages };
}
