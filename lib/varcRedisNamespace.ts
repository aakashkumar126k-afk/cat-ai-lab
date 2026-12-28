/**
 * Keep production on the established Redis keys so existing vault data remains
 * readable. Preview and local environments receive isolated key suffixes.
 */
export function getVarcRedisNamespace(vercelEnv: string | undefined): string {
  return vercelEnv === "production" ? "" : `:${vercelEnv || "development"}`;
}
