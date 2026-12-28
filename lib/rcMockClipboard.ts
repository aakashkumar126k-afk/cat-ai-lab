export interface RcCopyQuestion {
  question: string;
  options: Record<string, string>;
}

export interface RcCopyPassage {
  title?: string;
  category?: string;
  text: string;
  questions: RcCopyQuestion[];
}

/**
 * Creates a complete, shareable copy of a 4-passage RC mock.
 * Deliberately excludes the answer key and explanations; includes only a
 * learner's own selected answer when one exists.
 */
export function formatRcMockForClipboard(
  passages: RcCopyPassage[],
  selectedAnswers: Record<number, string> = {}
): string {
  const totalQuestions = passages.reduce(
    (total, passage) => total + (Array.isArray(passage.questions) ? passage.questions.length : 0),
    0
  );

  const sections = [
    "CAT AI LAB — 4 PASSAGE RC MOCK",
    "Passages: " + passages.length + " | Questions: " + totalQuestions,
    "Correct answers and explanations are intentionally excluded.",
    "",
  ];

  let globalQuestion = 0;
  passages.forEach((passage, passageIndex) => {
    sections.push(
      "PASSAGE " + (passageIndex + 1) + " OF " + passages.length,
      passage.title || "Untitled passage",
      "Category: " + (passage.category || "Uncategorised"),
      "",
      passage.text.trim(),
      "",
      "QUESTIONS"
    );

    passage.questions.forEach((question) => {
      globalQuestion += 1;
      sections.push(
        "",
        "QUESTION " + globalQuestion + " OF " + totalQuestions,
        question.question.trim(),
        "(A) " + String(question.options.A || ""),
        "(B) " + String(question.options.B || ""),
        "(C) " + String(question.options.C || ""),
        "(D) " + String(question.options.D || "")
      );
      const selected = selectedAnswers[globalQuestion - 1];
      if (selected) sections.push("Your response: (" + selected + ")");
    });
  });

  return sections.join("\n").trim() + "\n";
}
