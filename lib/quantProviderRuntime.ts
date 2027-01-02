export function getProviderAttemptBudgetMs(deadlineAt: number, maxAttemptMs = 20_000, reserveMs = 25_000, now = Date.now()): number {
  const remaining = deadlineAt - now - reserveMs;
  return Math.max(0, Math.min(maxAttemptMs, remaining));
}

export function isCompleteJsonObject(value: unknown): value is string {
  if (typeof value !== "string" || !value.trim()) return false;
  const text = value.trim().replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  try {
    const parsed: unknown = JSON.parse(text);
    return !!parsed && typeof parsed === "object" && !Array.isArray(parsed);
  } catch {
    return false;
  }
}

export function extractTextContent(message: any): string {
  const content = message?.content;
  if (typeof content === "string") return content.trim();
  if (Array.isArray(content)) return content.map((part: any) => typeof part?.text === "string" ? part.text : "").join("\n").trim();
  return "";
}

export type VerifierDiagnosticCounters = {
  verifierInfraFailures: number;
  verifierExpressionParseFailures: number;
  verifierMathRejections: number;
  verifierAmbiguousRejections: number;
};
export function incrementVerifierDiagnostic(
  counters: VerifierDiagnosticCounters,
  status: "infra_failed" | "expression_parse_failed" | "math_rejected" | "ambiguous_rejected" | "verified",
): VerifierDiagnosticCounters {
  if (status === "infra_failed") counters.verifierInfraFailures += 1;
  else if (status === "expression_parse_failed") counters.verifierExpressionParseFailures += 1;
  else if (status === "math_rejected") counters.verifierMathRejections += 1;
  else if (status === "ambiguous_rejected") counters.verifierAmbiguousRejections += 1;
  return counters;
}
export function recordVerifierAttempt(providers: Set<string>, models: Set<string>, provider: string, model: string): void {
  if (provider.trim()) providers.add(provider.trim());
  if (model.trim()) models.add(model.trim());
}

/** Candidate over-generation size used for each bounded replacement round. */
export function getReplacementRequestSize(remaining: number, maxCandidates = 5): number {
  if (!Number.isFinite(remaining) || remaining <= 0) return 0;
  return Math.min(Math.floor(remaining) + 2, maxCandidates);
}

/** One initial generation plus at most three focused replacement rounds. */
export function shouldContinueReplacementRounds(verifiedCount: number, targetCount: number, completedRounds: number, maxReplacementRounds = 3, deadlineAt = Number.POSITIVE_INFINITY, now = Date.now()): boolean {
  return verifiedCount < targetCount && completedRounds <= maxReplacementRounds && now < deadlineAt - 15_000;
}
