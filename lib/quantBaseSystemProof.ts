function evaluateProofExpression(input: string): number {
 if (typeof input !== "string" || !input.trim() || input.length > 500) throw new Error("Invalid proof expression");
 const tokens = input.match(/(?:\\d+(?:\\.\\d*)?|\\.\\d+)|\\*\\*|[()+\\-*/]/g) ?? [];
 if (tokens.join("").replace(/\\s/g,"") !== input.replace(/\\s/g,"")) throw new Error("Unsupported proof token");
 let i=0;
 const peek=()=>tokens[i];
 const take=()=>tokens[i++];
 const primary=():number=>{const token=take();if(token==="("){const value=add();if(take()!==")")throw new Error("Missing closing parenthesis");return value;}if(token==="+"||token==="-"){const value=primary();return token==="-"?-value:value;}const value=Number(token);if(!Number.isFinite(value))throw new Error("Invalid number");return value;};
 const power=():number=>{const left=primary();if(peek()==="**"){take();return left**power();}return left;};
 const multiply=():number=>{let value=power();while(peek()==="*"||peek()==="/"){const op=take(),right=power();if(op==="/"&&right===0)throw new Error("Division by zero");value=op==="*"?value*right:value/right;}return value;};
 const add=():number=>{let value=multiply();while(peek()==="+"||peek()==="-"){const op=take(),right=multiply();value=op==="+"?value+right:value-right;}return value;};
 const result=add();if(i!==tokens.length||!Number.isFinite(result))throw new Error("Invalid proof expression result");return result;
}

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
    const lhs = evaluateProofExpression(proof.lhsExpression);
    const rhs = evaluateProofExpression(proof.rhsExpression);
    if (Math.abs(lhs - rhs) > 1e-9 * Math.max(1, Math.abs(rhs))) {
      return { valid: false, reason: "Solved base representations are not equal." };
    }
    const answer = evaluateProofExpression(proof.answerExpression);
    const expected = evaluateProofExpression(expectedAnswer);
    if (Math.abs(answer - expected) > 1e-9 * Math.max(1, Math.abs(expected))) {
      return { valid: false, reason: "Solved base-system target answer does not match the supplied answer." };
    }
    return { valid: true, reason: "Both positional representations, digit/base constraints, and target answer match." };
  } catch (error) {
    return { valid: false, reason: "Unsafe or invalid base-system proof expression: " + (error instanceof Error ? error.message : String(error)) };
  }
}
