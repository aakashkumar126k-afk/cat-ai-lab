export function rejectFakeExpression(question: string, expression: string, evaluate?: (value: string) => number): string | null {
  const raw = String(expression ?? "").trim();
  // Require a real binary arithmetic operation; parentheses or a unary sign
  // alone must not let a bare constant masquerade as a calculation.
  if (!/(?:\\d|\\))\\s*(?:\\*\\*|[+*/-])\\s*[+-]?(?:\\d|\\()/u.test(raw)) {
    return "Verification expression must contain an arithmetic operation, not a bare constant.";
  }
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
