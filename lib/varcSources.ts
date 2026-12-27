export interface VarcSourceConfig {
  id: string;
  name: string;
  category: "Philosophy & Ethics" | "Economics & Policy" | "Science & Tech" | "Sociology & Culture" | "Literature & History";
  feeds: string[];
  paywalled?: boolean;
}

export const VARC_SOURCES_20: VarcSourceConfig[] = [
  { id: "aeon", name: "Aeon", category: "Philosophy & Ethics", feeds: ["https://aeon.co/feed.rss"] },
  { id: "psyche", name: "Psyche", category: "Sociology & Culture", feeds: ["https://psyche.co/feed.xml"] },
  { id: "mit-press", name: "The MIT Press Reader", category: "Science & Tech", feeds: ["https://thereader.mit.edu/feed/"] },
  { id: "conversation", name: "The Conversation", category: "Economics & Policy", feeds: ["https://theconversation.com/articles.atom"] },
  { id: "sciam", name: "Scientific American", category: "Science & Tech", feeds: ["http://rss.sciam.com/ScientificAmerican-Global"] },
  { id: "economist", name: "The Economist", category: "Economics & Policy", feeds: ["https://www.economist.com/finance-and-economics/rss.xml"], paywalled: true },
  { id: "atlantic", name: "The Atlantic", category: "Sociology & Culture", feeds: ["https://www.theatlantic.com/feed/all/"], paywalled: true },
  { id: "new-yorker", name: "The New Yorker", category: "Literature & History", feeds: ["https://www.newyorker.com/feed/everything"], paywalled: true },
  { id: "guardian-lr", name: "The Guardian – Long Read", category: "Sociology & Culture", feeds: ["https://www.theguardian.com/news/series/long-reads/rss"] },
  { id: "jstor-daily", name: "JSTOR Daily", category: "Literature & History", feeds: ["https://daily.jstor.org/feed/"] },
  { id: "sep", name: "Stanford Encyclopedia of Philosophy", category: "Philosophy & Ethics", feeds: ["https://plato.stanford.edu/rss/sep.xml"] },
  { id: "the-hindu", name: "The Hindu", category: "Economics & Policy", feeds: ["https://www.thehindu.com/opinion/editorial/feeder/default.rss"] },
  { id: "indian-express", name: "The Indian Express", category: "Economics & Policy", feeds: ["https://indianexpress.com/section/opinion/feed/"] },
  { id: "nautilus", name: "Nautilus", category: "Science & Tech", feeds: ["https://nautil.us/feed/"] },
  { id: "quanta", name: "Quanta Magazine", category: "Science & Tech", feeds: ["https://api.quantamagazine.org/feed/"] },
  { id: "nyt", name: "The New York Times", category: "Economics & Policy", feeds: ["https://rss.nytimes.com/services/xml/rss/nyt/HomePage.xml"], paywalled: true },
  { id: "bbc-future", name: "BBC Future", category: "Science & Tech", feeds: ["https://feeds.bbci.co.uk/future/rss.xml"] },
  { id: "marginalian", name: "The Marginalian", category: "Literature & History", feeds: ["https://www.themarginalian.org/feed/"] },
  { id: "psypost", name: "PsyPost", category: "Sociology & Culture", feeds: ["https://www.psypost.org/feed/"] },
  { id: "hbr", name: "Harvard Business Review", category: "Economics & Policy", feeds: ["https://feeds.hbr.org/harvardbusiness"] },
];

export const ROTATION_WINDOW_MS = 48 * 60 * 60 * 1000;

export function essayFingerprint(input: { id?: string; title?: string; source?: string; url?: string }): string {
  const base = `${String(input.url || "").trim().toLowerCase()}|${String(input.source || "").trim().toLowerCase()}|${String(input.title || "").trim().toLowerCase()}`;
  let h = 2166136261;
  for (let i = 0; i < base.length; i++) {
    h ^= base.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `ess_${(h >>> 0).toString(36)}`;
}

export function pickMixedUnseenEssays<T extends { id: string; source: string; title: string; url?: string }>(
  candidates: T[],
  seenIds: Set<string>,
  count = 6
): T[] {
  const unseen = candidates.filter((item) => {
    const fp = essayFingerprint(item);
    return !seenIds.has(item.id) && !seenIds.has(fp);
  });

  // Group by source so we rotate across distinct publications
  const buckets = new Map<string, T[]>();
  for (const item of unseen) {
    const key = item.source.toLowerCase();
    const arr = buckets.get(key) || [];
    arr.push(item);
    buckets.set(key, arr);
  }

  const sourceKeys = Array.from(buckets.keys());
  const picked: T[] = [];
  const usedSources = new Set<string>();

  // Pass 1: at most 1 per source for maximum diversity
  for (const key of sourceKeys) {
    if (picked.length >= count) break;
    const arr = buckets.get(key)!;
    const next = arr.shift();
    if (next) {
      picked.push(next);
      usedSources.add(key);
    }
  }

  // Pass 2: fill remaining slots from any remaining unseen sources
  for (const key of sourceKeys) {
    if (picked.length >= count) break;
    const arr = buckets.get(key)!;
    while (arr.length > 0 && picked.length < count) {
      const next = arr.shift()!;
      picked.push(next);
    }
  }

  return picked;
}
