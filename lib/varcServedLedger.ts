export const VARC_SERVED_ROTATION_WINDOW_MS = 48 * 60 * 60 * 1000;

/**
 * The v1 Redis hash is intentionally retained as a historical ledger.
 * Only entries served inside the rolling 48-hour window should suppress a
 * candidate. Missing/invalid timestamps are treated as expired so old
 * permanent set entries cannot starve the feed forever.
 */
export function getRecentlyServedIds(
  ids: string[],
  records: unknown[],
  now = Date.now(),
  windowMs = VARC_SERVED_ROTATION_WINDOW_MS,
): Set<string> {
  const cutoff = now - windowMs;
  const recentlyServed = new Set<string>();

  ids.forEach((id, index) => {
    if (!id) return;
    const raw = records[index];
    if (typeof raw !== "string" || !raw) return;

    try {
      const record = JSON.parse(raw) as { servedAt?: unknown };
      const servedAt = typeof record?.servedAt === "string" ? Date.parse(record.servedAt) : Number.NaN;
      if (Number.isFinite(servedAt) && servedAt >= cutoff && servedAt <= now) recentlyServed.add(id);
    } catch {
      // A malformed historical record must not permanently block an essay.
    }
  });

  return recentlyServed;
}
