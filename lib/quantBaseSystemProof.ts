import { evaluateSafeArithmetic } from "./quantIndependentVerifier.ts";

export type BaseSystemProof = {
  lhsExpression: string;
  rhsExpression: string;
  answerExpression: string;
  baseAssignments?: Record<string, number>;
  digitAssignments?: Record<string, { value: number; base: number; leading?: boolean }>;
};

export function verifyBaseSystemProof(proof: BaseSystemProof, expectedAnswer: string): { valid: boolean; reason: string } {
  if (!proof || typeof proof !== "object") return { valid: false, reason: "Missing deterministic base-system proof." };
  for (const [label, expression] of [["lhsExpression", proof.lhsExpression], ["rhsExpression", proof.rhsExpression], ["answerExpression", proof.answerExpression]] as const) {
    if (typeof expression !== "string" || !expression.trim() || expression.length > 500) {
      return { valid: false, reason: "Base-system proof omitted " + label + "." };
    }
  }
  try {
    for (const [name, base] of Object.entries(proof.baseAssignments ?? {})) {
      if (!/^[a-z]$/i.test(name) || !Number.isInteger(base) || base < 2 || base > 36) {
        return { valid: false, reason: "Solved base assignment is outside the supported integer base range." };
      }
    }
    for (const [name, digit] of Object.entries(proof.digitAssignments ?? {})) {
      if (!/^[a-z]$/i.test(name) || !digit || !Number.isInteger(digit.value) || !Number.isInteger(digit.base) ||
          digit.base < 2 || digit.base > 36 || digit.value < 0 || digit.value >= digit.base ||
          (digit.leading === true && digit.value === 0)) {
        return { valid: false, reason: "Solved digit assignment violates its base or leading-digit constraint." };
      }
    }
    const lhs = evaluateSafeArithmetic(proof.lhsExpression);
    const rhs = evaluateSafeArithmetic(proof.rhsExpression);
    if (Math.abs(lhs - rhs) > 1e-9 * Math.max(1, Math.abs(rhs))) {
      return { valid: false, reason: "Solved base representations are not equal." };
    }
    const answer = evaluateSafeArithmetic(proof.answerExpression);
    const expected = evaluateSafeArithmetic(expectedAnswer);
    if (Math.abs(answer - expected) > 1e-9 * Math.max(1, Math.abs(expected))) {
      return { valid: false, reason: "Solved base-system target answer does not match the supplied answer." };
    }
    return { valid: true, reason: "Both positional representations, digit/base constraints, and target answer match." };
  } catch (error) {
    return { valid: false, reason: "Unsafe or invalid base-system proof expression: " + (error instanceof Error ? error.message : String(error)) };
  }
}
