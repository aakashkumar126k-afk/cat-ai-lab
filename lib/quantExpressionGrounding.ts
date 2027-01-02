export function rejectFakeExpression(question: string, expression: string, evaluate?: (value: string) => number): string | null {
  const raw = expression.trim();
  if (!raw || !/[+*/%()-]/.test(raw)) return "Verification expression is a constant or empty.";
  const numericTokens = raw.match(/\d+(?:\.\d+)?/g) ?? [];
  if (numericTokens.length < 3) return "Verification expression is trivial and does not independently demonstrate the calculation.";
  const questionNumbers = new Set((question.match(/\d+(?:\.\d+)?/g) ?? []).map(v => String(Number(v))));
  for (const match of question.matchAll(/(\d+(?:\.\d+)?)\s*%/g)) questionNumbers.add(String(Number(match[1]) / 100));
  // Base numerals contribute their individual digits and positional powers.
  const basePatterns = [
    /\b([0-9A-F]+)\s*\(\s*base\s*(\d+)\s*\)/gi,
    /\(\s*([0-9A-F]+)\s*\)\s*_\s*(\d+)/gi,
    /\b([0-9A-F]+)\s+(?:in\s+)?base\s+(\d+)\b/gi,
    /\bin\s+base\s+(\d+)\s+as\s+([0-9A-F]+)\b/gi,
    /\b([0-9A-F]+)\s*_\s*(\d+)\b/gi,
    /\b([0-9A-F]+)\s*([₀-₉]+)(?=\s|[.,;:!?)]|$)/gu,
  ];
  for (let index = 0; index < basePatterns.length; index++) {
    for (const match of question.matchAll(basePatterns[index])) {
      const digits = index === 3 ? match[2] : match[1];
      const base = Number(index === 3 ? match[1] : index === 5 ? match[2].replace(/[₀-₉]/g, (c: string) => String("₀₁₂₃₄₅₆₇₈₉".indexOf(c))) : match[2]);
      if (!Number.isInteger(base) || base < 2 || base > 36) continue;
      for (const digit of digits.toUpperCase()) {
        const value = parseInt(digit, 36);
        if (Number.isInteger(value) && value >= 0 && value < base) questionNumbers.add(String(value));
      }
      for (let power = 1; power < digits.length; power++) {
        const value = base ** power;
        if (Number.isSafeInteger(value)) questionNumbers.add(String(value));
      }
      questionNumbers.add(String(base));
    }
  }
  const groundedTokens = new Set(numericTokens.map(v => String(Number(v))).filter(v => questionNumbers.has(v)));
  if (groundedTokens.size < 2) return "Verification expression is not grounded in at least two distinct question values/digits/base powers.";
  if (evaluate) {
    try {
      const value = evaluate(raw);
      if (!Number.isFinite(value)) return "Verification expression is not finite.";
    } catch {
      return "Verification expression is not a safe arithmetic expression.";
    }
  }
  return null;
}
