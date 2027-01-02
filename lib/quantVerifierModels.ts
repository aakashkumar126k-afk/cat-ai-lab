export function getGroqVerifierFallbackModels(): string[] {
  // Skip the unavailable legacy 70B model so it cannot consume provider budget.
  return ["openai/gpt-oss-120b"];
}
