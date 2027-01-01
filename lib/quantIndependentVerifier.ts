/**
 * Safe deterministic arithmetic evaluator for generated Quant answer checks.
 * Supports numeric literals, parentheses, unary +/- and + - * / **.
 * No eval, Function constructor, identifiers, property access or arbitrary code.
 */
type Token = { type: "number" | "operator" | "eof"; value: string };

function tokenize(input: string): Token[] {
  if (input.length > 500) throw new Error("Expression too long.");
  const tokens: Token[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (/[0-9.]/.test(ch)) {
      const match = input.slice(i).match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i);
      if (!match) throw new Error("Invalid number.");
      const value = match[0];
      if (!Number.isFinite(Number(value))) throw new Error("Non-finite number.");
      tokens.push({ type: "number", value });
      i += value.length;
      continue;
    }
    if (input.startsWith("**", i)) {
      tokens.push({ type: "operator", value: "**" }); i += 2; continue;
    }
    if ("+-*/()^".includes(ch)) {
      tokens.push({ type: "operator", value: ch === "^" ? "**" : ch }); i++; continue;
    }
    throw new Error("Unsupported expression token.");
  }
  tokens.push({ type: "eof", value: "" });
  return tokens;
}

export function evaluateSafeArithmetic(input: string): number {
  const tokens = tokenize(input);
  let index = 0;
  const peek = () => tokens[index];
  const take = () => tokens[index++];
  const checked = (n: number) => {
    if (!Number.isFinite(n) || Math.abs(n) > 1e15) throw new Error("Arithmetic overflow.");
    return n;
  };
  const primary = (): number => {
    const t = take();
    if (t.value === "+" || t.value === "-") {
      const n = primary(); return checked(t.value === "-" ? -n : n);
    }
    if (t.value === "(") {
      const n = add();
      if (take().value !== ")") throw new Error("Missing closing parenthesis.");
      return n;
    }
    if (t.type === "number") return Number(t.value);
    throw new Error("Expected a number.");
  };
  const power = (): number => {
    const left = primary();
    if (peek().value === "**") {
      take();
      const right = unary();
      if (Math.abs(right) > 100) throw new Error("Exponent out of range.");
      return checked(left ** right);
    }
    return left;
  };
  const unary = (): number => {
    if (peek().value === "+") { take(); return unary(); }
    if (peek().value === "-") { take(); return -unary(); }
    return power();
  };
  const multiply = (): number => {
    let value = unary();
    while (["*", "/"].includes(peek().value)) {
      const op = take().value, rhs = unary();
      if (op === "/" && rhs === 0) throw new Error("Division by zero.");
      value = checked(op === "*" ? value * rhs : value / rhs);
    }
    return value;
  };
  const add = (): number => {
    let value = multiply();
    while (["+", "-"].includes(peek().value)) {
      const op = take().value, rhs = multiply();
      value = checked(op === "+" ? value + rhs : value - rhs);
    }
    return value;
  };
  const result = add();
  if (peek().type !== "eof") throw new Error("Unexpected trailing token.");
  return checked(result);
}

export function verifyArithmeticPair(expression: string, expected: string): boolean {
  try {
    const actual = evaluateSafeArithmetic(expression);
    const target = evaluateSafeArithmetic(expected);
    return Number.isFinite(actual) && Number.isFinite(target) &&
      Math.abs(actual - target) <= 1e-9 * Math.max(1, Math.abs(target));
  } catch {
    return false;
  }
}
