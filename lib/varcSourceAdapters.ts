/**
 * Publisher-specific source adapters for sites whose full article structure
 * differs from the generic article/main extraction path.
 */
export function combineStanfordEntrySections(preamble: string, mainText: string): string {
  return [preamble, mainText].map((part) => part.trim()).filter(Boolean).join("\n\n");
}

export function cleanMarginalianFeedBody(text: string): string {
  const paragraphs = String(text || "")
    .split(/\n\n+/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
  const footerIndex = paragraphs.findIndex((paragraph) =>
    /^(?:newsletter|the marginalian has a free weekly newsletter|like\? sign up|sign up(?: for)? the newsletter|support this work)\b/i.test(paragraph) ||
    /\bdonating\s*=\s*loving\b|\bfor seventeen years, i have been spending hundreds of hours\b/i.test(paragraph)
  );
  return (footerIndex >= 0 ? paragraphs.slice(0, footerIndex) : paragraphs).join("\n\n").trim();
}
