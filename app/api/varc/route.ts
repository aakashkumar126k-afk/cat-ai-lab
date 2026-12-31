import { createHash } from "node:crypto";
import { NextResponse } from "next/server";

export const maxDuration = 60;

export type VarcCategory =
  | "Philosophy & Ethics"
  | "Economics & Policy"
  | "Science & Tech"
  | "Sociology & Culture"
  | "Literature & History";

export type VarcAnalysis = {
  shortSummary: string;
  mainContext: string;
  authorPov: string;
  centralIdea: string;
  criticism: string;
  tone: string;
};

export type VarcEssay = {
  id: string;
  title: string;
  source: string;
  category: VarcCategory;
  url: string;
  excerpt: string;
  wordCount: number;
  addedAt: number;
  analysis?: VarcAnalysis;
};

export type ReadEssayRecord = VarcEssay & {
  readAt: number;
  wpm: number;
  timeSeconds: number;
  thesis: string;
  keyArguments: string[];
  tone: string;
};

type VarcVaultState = {
  queue: VarcEssay[];
  lastRefreshedAt: number;
  bookmarks: VarcEssay[];
  readHistory: ReadEssayRecord[];
  consumedIds: string[];
  batchIndex: number;
};

const VARC_REDIS_PREFIX = (process.env.VARC_REDIS_PREFIX || "cat_ai_lab").replace(/[^a-zA-Z0-9:_-]/g, "_");
const REDIS_VARC_KEY = `${VARC_REDIS_PREFIX}:varc_vault_v3`;
const FORTY_EIGHT_HOURS_MS = 48 * 60 * 60 * 1000;
const MIN_WORDS = 250;
const BATCH_SIZE = 6;

function hasVaultBoilerplate(essay: VarcEssay): boolean {
  const paragraphs = String(essay.excerpt || "").split(/\n\n+/).map((part) => part.trim()).filter(Boolean);
  if (paragraphs.length < 3) return true;
  const suspicious = /(newsletter|subscribe|privacy policy|cookie policy|related articles|you may also like|read next|all rights reserved|follow us|sign up|support our work|funding as a member|provides funding|original research behind our articles|get your fix of|disclosed no relevant affiliations|©|copyright|google to prioritize|click to tell google|moderators are staffed|business hours|advertisement|storyline\\s+\\d+)/i;
  const authorBio = /^(?:is|was) (?:a|an|the) (?:historian|professor|writer|author|journalist|researcher|director|lecturer|fellow|editor|publisher|scientist|artist|curator)\b|^(?:his|her) books include\b/i;
  return paragraphs.some((part) => suspicious.test(part) || authorBio.test(part));
}

const RSS_SOURCES: { name: string; url: string; category: VarcCategory }[] = [
  { name: "Aeon", url: "https://aeon.co/feed.rss", category: "Philosophy & Ethics" },
  { name: "Psyche", url: "https://psyche.co/feed.rss", category: "Sociology & Culture" },
  { name: "The MIT Press Reader", url: "https://thereader.mitpress.mit.edu/feed/", category: "Literature & History" },
  { name: "The Conversation", url: "https://theconversation.com/articles.atom", category: "Sociology & Culture" },
  { name: "Scientific American", url: "https://rss.sciam.com/ScientificAmerican-Global", category: "Science & Tech" },
  { name: "The Guardian Long Read", url: "https://www.theguardian.com/news/series/long-reads/rss", category: "Sociology & Culture" },
  { name: "JSTOR Daily", url: "https://daily.jstor.org/feed/", category: "Literature & History" },
  { name: "Quanta Magazine", url: "https://api.quantamagazine.org/feed/", category: "Science & Tech" },
  { name: "BBC Future", url: "https://www.bbc.com/future/feed.rss", category: "Science & Tech" },
  { name: "Nautilus", url: "https://nautil.us/feed/", category: "Science & Tech" },
  { name: "Project Syndicate", url: "https://www.project-syndicate.org/rss", category: "Economics & Policy" },
  { name: "Smithsonian Magazine", url: "https://www.smithsonianmag.com/rss/latest_articles/", category: "Literature & History" },
  { name: "The Hindu", url: "https://www.thehindu.com/opinion/editorial/feeder/default.rss", category: "Economics & Policy" },
  { name: "The Indian Express", url: "https://indianexpress.com/section/opinion/feed/", category: "Economics & Policy" },
];

function getRedisConfig(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "";
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "";
  if (!url || !token) return null;
  return { url: url.replace(/\/$/, ""), token };
}

function defaultVault(): VarcVaultState {
  return {
    queue: [],
    lastRefreshedAt: 0,
    bookmarks: [],
    readHistory: [],
    consumedIds: [],
    batchIndex: 0,
  };
}

async function readVarcVault(): Promise<VarcVaultState | null> {
  const redis = getRedisConfig();
  // Never treat missing credentials or a Redis outage as an empty vault:
  // a subsequent write could otherwise erase the user's saved bookmarks/history.
  if (!redis) return null;
  try {
    const res = await fetch(redis.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${redis.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(["GET", REDIS_VARC_KEY]),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || !Object.prototype.hasOwnProperty.call(data, "result")) return null;
    // A successful GET with an explicit null result is a genuinely new vault.
    if (data.result === null) return defaultVault();
    let parsed: unknown = data.result;
    if (typeof parsed === "string") parsed = JSON.parse(parsed);
    if (typeof parsed === "string") parsed = JSON.parse(parsed);
    if (!parsed || typeof parsed !== "object") return null;
    const obj = parsed as Partial<VarcVaultState>;
    // Refuse to write back partially parsed/corrupt state; doing so could
    // silently replace valid saved arrays with empty defaults.
    if (
      !Array.isArray(obj.queue) ||
      !Array.isArray(obj.bookmarks) ||
      !Array.isArray(obj.readHistory) ||
      !Array.isArray(obj.consumedIds) ||
      !Number.isFinite(Number(obj.lastRefreshedAt)) ||
      !Number.isFinite(Number(obj.batchIndex))
    ) return null;
    return {
      queue: obj.queue,
      lastRefreshedAt: Number(obj.lastRefreshedAt),
      bookmarks: obj.bookmarks,
      readHistory: obj.readHistory,
      consumedIds: obj.consumedIds,
      batchIndex: Number(obj.batchIndex),
    };
  } catch {
    // Malformed or unavailable storage is unknown state, not an empty vault.
    return null;
  }
}

async function writeVarcVault(vault: VarcVaultState): Promise<boolean> {
  const redis = getRedisConfig();
  if (!redis) return false;
  try {
    const response = await fetch(redis.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${redis.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(["SET", REDIS_VARC_KEY, JSON.stringify(vault)]),
      cache: "no-store",
    });
    if (!response.ok) {
      console.error("VARC Redis save failed with HTTP status:", response.status);
      return false;
    }
    const payload = await response.json();
    if (payload?.error || payload?.result !== "OK") {
      console.error("VARC Redis save returned an unexpected result:", payload?.error || payload?.result);
      return false;
    }
    return true;
  } catch (err) {
    console.error("VARC Redis save error:", err);
    return false;
  }
}

function decodeEntities(str: string): string {
  const named: Record<string, string> = {
    "&nbsp;": " ", "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"',
    "&#39;": "'", "&apos;": "'", "&lsquo;": "‘", "&rsquo;": "’",
    "&ldquo;": "“", "&rdquo;": "”", "&mdash;": "—", "&ndash;": "–", "&hellip;": "…",
  };
  return str
    .replace(/&[a-zA-Z0-9]+;/g, (m) => named[m] ?? m)
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 ? String.fromCharCode(code) : _;
    });
}

function stripHtml(html: string): string {
  return decodeEntities(
    html
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<\/?p[^>]*>/gi, "\n\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .replace(/[ \t]{2,}/g, " ")
      .trim()
  );
}

async function fetchCompleteVaultArticle(url: string): Promise<string> {
  if (!/^https?:\/\//i.test(url)) return "";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      cache: "no-store",
      headers: { "User-Agent": "Mozilla/5.0 (compatible; CATAILab/3.0)", Accept: "text/html,application/xhtml+xml" },
    });
    if (!response.ok) return "";
    const html = await response.text();
    const countWords = (value: string) => value.split(/\s+/).filter(Boolean).length;
    const splitSentences = (value: string) =>
      value.replace(/\s+/g, " ").trim().match(/[^.!?]+[.!?][\"”']?(?=\s|$)/g)?.map((part) => part.trim()).filter(Boolean) || [];

    let structuredText = "";
    for (const match of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
      try {
        const parsed = JSON.parse(match[1]);
        const stack: unknown[] = Array.isArray(parsed) ? [...parsed] : [parsed];
        while (stack.length) {
          const node = stack.pop();
          if (!node || typeof node !== "object") continue;
          if (Array.isArray(node)) { stack.push(...node); continue; }
          const record = node as Record<string, unknown>;
          if (typeof record.articleBody === "string" && record.articleBody.length > structuredText.length) {
            structuredText = stripHtml(record.articleBody);
          }
          if (record["@graph"]) stack.push(record["@graph"]);
          if (record.mainEntity) stack.push(record.mainEntity);
        }
      } catch {
        // Ignore malformed structured data and continue with rendered text.
      }
    }

    const container = html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i) ||
      html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
    // Never extract from the entire webpage when article boundaries are absent.
    // A publisher-provided structured articleBody remains the fallback.
    const markup = container?.[1] || "";
    const paragraphs = Array.from(markup.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi))
      .map((match) => stripHtml(match[1]).replace(/\s+/g, " ").trim())
      .filter((paragraph) => paragraph.length >= 60 &&
        !/(newsletter|subscribe|privacy policy|cookie policy|related articles|you may also like|read next|all rights reserved|follow us|sign up|support our work|funding as a member|provides funding|original research behind our articles|get your fix of|disclosed no relevant affiliations|©|copyright|google to prioritize|click to tell google|moderators are staffed|business hours|advertisement|storyline\\s+\\d+)/i.test(paragraph) &&
        !/^(?:is|was) (?:a|an|the) (?:historian|professor|writer|author|journalist|researcher|director|lecturer|fellow|editor|publisher|scientist|artist|curator)\b/i.test(paragraph) &&
        !/^(?:his|her) books include\b/i.test(paragraph));
    const renderedText = paragraphs.join("\n\n");
    let complete = countWords(structuredText) > countWords(renderedText) ? structuredText : renderedText;

    if (complete && complete.split(/\n\n+/).filter(Boolean).length < 3) {
      const sentences = splitSentences(complete);
      if (sentences.length >= 8) {
        const blocks: string[] = [];
        let buffer: string[] = [];
        let words = 0;
        for (const sentence of sentences) {
          const size = countWords(sentence);
          if (buffer.length && words + size > 120) {
            blocks.push(buffer.join(" "));
            buffer = [];
            words = 0;
          }
          buffer.push(sentence);
          words += size;
        }
        if (buffer.length) blocks.push(buffer.join(" "));
        complete = blocks.join("\n\n");
      }
    }

    const clean = complete.trim();
    if (countWords(clean) < 250 || clean.split(/\n\n+/).filter(Boolean).length < 3 || splitSentences(clean).length < 8) return "";
    if (!/[.!?][”’"']?$/.test(clean)) return "";
    return clean;
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
  }
}

function inferVaultCategory(title: string, articleText: string): VarcCategory {
  const text = `${title} ${articleText.slice(0, 12000)}`.toLowerCase();
  const rules: Array<[VarcCategory, RegExp]> = [
    ["Philosophy & Ethics", /\b(philosoph|ethic|morality|moral|consciousness|free will|epistemolog|metaphysic|justice|virtue|existential|meaning of life)\b/g],
    ["Economics & Policy", /\b(econom|inflation|trade|market|capitalism|inequalit|public policy|government|democra|geopolit|labou?r|welfare|taxation|fiscal|monetary|institutions)\b/g],
    ["Science & Tech", /\b(scien|physics|quantum|biology|genetic|evolution|climate|technology|artificial intelligence|algorithm|neurosci|space|medicine|mathemat|energy|ecolog|astronom|comput|robot)\b/g],
    ["Sociology & Culture", /\b(societ|culture|cultural|identity|gender|family|education|psycholog|behavio[u]?r|social media|community|religion|anthropolog|migration|class|race|customs)\b/g],
    ["Literature & History", /\b(history|historical|literature|novel|poet|writer|author|essayist|artwork|museum|civilisation|civilization|medieval|ancient|colonial|archive|music|composer|painting|fiction|poetry|theatre|theater)\b/g],
  ];
  const scores = rules.map(([category, pattern]) => ({
    category,
    score: (title.toLowerCase().match(new RegExp(pattern.source, "gi")) || []).length * 5 +
      Math.min((text.match(new RegExp(pattern.source, "gi")) || []).length, 12),
  }));
  scores.sort((a, b) => b.score - a.score);
  return scores[0]?.score > 0 ? scores[0].category : "Sociology & Culture";
}

function getVaultArticleId(url: string): string {
  return `rss_${createHash("sha256").update(url.trim().toLowerCase()).digest("hex").slice(0, 24)}`;
}

function wasVaultArticleConsumed(url: string, consumedIds: string[]): boolean {
  // Retain compatibility with IDs created by earlier Vault versions, including
  // the old timestamp-suffixed form, while using collision-resistant IDs now.
  const legacyId = `rss_${Buffer.from(url).toString("base64").slice(0, 20)}`;
  const stableId = getVaultArticleId(url);
  return consumedIds.some((id) =>
    id === stableId || id === legacyId || id.startsWith(legacyId + "_")
  );
}

async function fetchRssHighlights(excludedUrls: Set<string>, consumedIds: string[]): Promise<VarcEssay[]> {
  const now = Date.now();
  const perSource = await Promise.all(
    RSS_SOURCES.map(async (src): Promise<VarcEssay | null> => {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 7000);
        let xml = "";
        try {
          const response = await fetch(src.url, {
            signal: controller.signal,
            cache: "no-store",
            headers: { "User-Agent": "Mozilla/5.0 (compatible; CATAILab/3.0)" },
          });
          if (!response.ok) return null;
          xml = await response.text();
        } finally {
          clearTimeout(timer);
        }

        const blocks = xml.match(/<(?:item|entry)\b[\s\S]*?<\/(?:item|entry)>/gi) || [];
        const candidates = blocks.map((block) => {
          const title = stripHtml(block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "");
          const linkTag = block.match(/<link[^>]*href=["']([^"']+)["'][^>]*\/?\s*>/i)?.[1];
          const linkText = block.match(/<link[^>]*>([\s\S]*?)<\/link>/i)?.[1];
          const url = stripHtml(linkTag || linkText || "").trim();
          return { title, url };
        }).filter(({ title, url }) => {
          if (!title || !/^https?:\/\//i.test(url) ||
            /(newsletter|podcast|video|quiz|crossword|live updates|roundup|digest)/i.test(title) ||
            excludedUrls.has(url.toLowerCase())) return false;
          return !wasVaultArticleConsumed(url, consumedIds);
        }).slice(0, 6);

        // Try several unseen RSS entries in order, stopping at the first
        // complete article. This avoids an empty source result when its first
        // two entries are blocked or incomplete, without launching dozens of
        // simultaneous publisher requests.
        for (const { title, url } of candidates) {
          const fullArticle = await fetchCompleteVaultArticle(url);
          const wordCount = fullArticle.split(/\s+/).filter(Boolean).length;
          if (!fullArticle || wordCount < MIN_WORDS) continue;
          const category = inferVaultCategory(title, fullArticle);
          const analysis: VarcAnalysis = {
            shortSummary: `Full article from ${src.name} examining ${title.toLowerCase()} through a CAT RC lens.`,
            mainContext: category,
            authorPov: "Editorial long-form reporting; assess the author's argument from the complete extracted text.",
            centralIdea: title,
            criticism: "Evaluate the author's evidence, assumptions and counterarguments against the complete article.",
            tone: "Editorial & analytical."
          };
          return {
            id: getVaultArticleId(url),
            title,
            source: src.name,
            category,
            url,
            excerpt: fullArticle,
            wordCount,
            addedAt: now,
            analysis,
          } satisfies VarcEssay;
        }
        return null;
      } catch {
        return null;
      }
    })
  );
  return perSource.filter((item): item is VarcEssay => Boolean(item)).slice(0, BATCH_SIZE);
}

async function buildNextQueue(vault: VarcVaultState, _forceRefresh: boolean, now: number): Promise<VarcVaultState> {
  const nextBatchIndex = (vault.batchIndex + 1) % 1000;
  const excludedUrls = new Set(
    [...vault.queue, ...vault.readHistory]
      .map((essay) => String(essay.url || "").trim().toLowerCase())
      .filter(Boolean)
  );
  const articles = await fetchRssHighlights(excludedUrls, vault.consumedIds);
  const uniqueArticles = articles
    .filter((item, index, all) =>
      all.findIndex((candidate) => candidate.url.trim().toLowerCase() === item.url.trim().toLowerCase()) === index
    )
    .slice(0, BATCH_SIZE);

  return {
    ...vault,
    queue: uniqueArticles,
    batchIndex: nextBatchIndex,
    lastRefreshedAt: now,
  };
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const forceRefresh = searchParams.get("refresh") === "1";
  const now = Date.now();

  const storedVault = await readVarcVault();
  if (!storedVault) {
    return NextResponse.json(
      { error: "VARC Vault storage is unavailable. Existing saved data was not modified." },
      { status: 503, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }
  let vault = storedVault;
  const needsRefresh =
    forceRefresh ||
    vault.queue.length === 0 ||
    vault.queue.some((e) => (e.wordCount || 0) < MIN_WORDS || e.source === "CAT Editorial Reader" || hasVaultBoilerplate(e)) ||
    now - vault.lastRefreshedAt >= FORTY_EIGHT_HOURS_MS;

  if (needsRefresh) {
    vault = await buildNextQueue(vault, forceRefresh, now);
    const saved = await writeVarcVault(vault);
    if (!saved) return NextResponse.json({ error: "VARC Vault could not save the refreshed queue." }, { status: 503 });
  }

  const msRemaining = Math.max(0, FORTY_EIGHT_HOURS_MS - (now - (vault.lastRefreshedAt || now)));
  return NextResponse.json(
    {
      queue: vault.queue,
      bookmarks: vault.bookmarks,
      readHistory: vault.readHistory,
      consumedCount: vault.consumedIds.length,
      batchIndex: vault.batchIndex,
      msRemaining,
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const action = body.action as string;
    const now = Date.now();
    const storedVault = await readVarcVault();
    if (!storedVault) {
      return NextResponse.json(
        { error: "VARC Vault storage is unavailable. Existing saved data was not modified." },
        { status: 503, headers: { "Cache-Control": "no-store, max-age=0" } }
      );
    }
    let vault = storedVault;

    if (action === "refresh") {
      vault = await buildNextQueue(vault, true, now);
      const saved = await writeVarcVault(vault);
      if (!saved) return NextResponse.json({ error: "VARC Vault refresh could not be saved." }, { status: 503 });
      return NextResponse.json(
        {
          queue: vault.queue,
          bookmarks: vault.bookmarks,
          readHistory: vault.readHistory,
          consumedCount: vault.consumedIds.length,
          batchIndex: vault.batchIndex,
          msRemaining: FORTY_EIGHT_HOURS_MS,
        },
        { headers: { "Cache-Control": "no-store, max-age=0" } }
      );
    }

    if (action === "bookmark") {
      const essay = body.essay as VarcEssay;
      if (!essay?.id) return NextResponse.json({ error: "Missing essay" }, { status: 400 });
      const exists = vault.bookmarks.some((b) => b.id === essay.id);
      vault.bookmarks = exists
        ? vault.bookmarks.filter((b) => b.id !== essay.id)
        : [essay, ...vault.bookmarks];
      const saved = await writeVarcVault(vault);
      if (!saved) return NextResponse.json({ error: "Bookmark change could not be saved. Please retry." }, { status: 503 });
      return NextResponse.json({ bookmarks: vault.bookmarks, queue: vault.queue });
    }

    if (action === "mark_read") {
      const record = body.record as ReadEssayRecord;
      if (!record?.id) return NextResponse.json({ error: "Missing record" }, { status: 400 });
      if (!vault.consumedIds.includes(record.id)) vault.consumedIds.push(record.id);
      vault.queue = vault.queue.filter((q) => q.id !== record.id);
      const existingHistory = Array.isArray(vault.readHistory) ? vault.readHistory : [];
      vault.readHistory = [record, ...existingHistory.filter((r) => r.id !== record.id)];
      const saved = await writeVarcVault(vault);
      if (!saved) return NextResponse.json({ error: "Reading history could not be saved. Please retry." }, { status: 503 });
      return NextResponse.json(
        {
          queue: vault.queue,
          bookmarks: vault.bookmarks,
          readHistory: vault.readHistory,
          consumedCount: vault.consumedIds.length,
        },
        { headers: { "Cache-Control": "no-store, max-age=0" } }
      );
    }

    if (action === "consume_for_test") {
      const essayIds = Array.isArray(body.essayIds)
        ? body.essayIds.filter((id: unknown): id is string => typeof id === "string" && id.trim().length > 0)
        : [];
      const uniqueIds = new Set(essayIds);
      if (
        essayIds.length !== 4 ||
        uniqueIds.size !== 4 ||
        essayIds.some((id: string) => !vault.queue.some((essay) => essay.id === id))
      ) {
        return NextResponse.json(
          { error: "The RC test can only consume 4 distinct essays that are still present in your unread Vault queue." },
          { status: 409 }
        );
      }
      for (const id of essayIds) {
        if (!vault.consumedIds.includes(id)) vault.consumedIds.push(id);
      }
      const idSet = new Set(essayIds);
      vault.queue = vault.queue.filter((q) => !idSet.has(q.id));
      const saved = await writeVarcVault(vault);
      if (!saved) return NextResponse.json({ error: "RC test passages could not be retired from the Vault. Please retry." }, { status: 503 });
      return NextResponse.json({
        queue: vault.queue,
        bookmarks: vault.bookmarks,
        consumedCount: vault.consumedIds.length,
      });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "VARC vault update failed" },
      { status: 500 }
    );
  }
}
