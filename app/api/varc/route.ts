import { NextResponse } from "next/server";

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

const REDIS_VARC_KEY = "cat_ai_lab:varc_vault_v3";
const FORTY_EIGHT_HOURS_MS = 48 * 60 * 60 * 1000;
const MIN_WORDS = 250;
const BATCH_SIZE = 6;

const RSS_SOURCES: { name: string; url: string; category: VarcCategory }[] = [
  { name: "Aeon Essays", url: "https://aeon.co/feed.rss", category: "Philosophy & Ethics" },
  { name: "The Guardian Long Read", url: "https://www.theguardian.com/news/series/the-long-read/rss", category: "Sociology & Culture" },
  { name: "Quanta Magazine", url: "https://api.quantamagazine.org/feed/", category: "Science & Tech" },
  { name: "Nautilus", url: "https://nautil.us/feed/", category: "Science & Tech" },
  { name: "JSTOR Daily", url: "https://daily.jstor.org/feed/", category: "Literature & History" },
  { name: "Smithsonian Magazine", url: "https://www.smithsonianmag.com/rss/latest_articles/", category: "Literature & History" },
  { name: "Project Syndicate", url: "https://www.project-syndicate.org/rss", category: "Economics & Policy" },
  { name: "MIT Technology Review", url: "https://www.technologyreview.com/feed/", category: "Science & Tech" },
];

const EXPANSION_PARAGRAPHS: Record<VarcCategory, string[]> = {
  "Philosophy & Ethics": [
    "From a methodological standpoint, the seduction of neat taxonomies often obscures boundary cases where competing obligations collide. When philosophers test an ethical rule against extreme counterfactuals, they are not indulging in idle scholasticism; they are probing whether the principle retains coherence once convenience and familiarity are stripped away.",
    "Institutional memory compounds this difficulty. Committees inherit charters drafted for earlier crises and gradually mistake procedural compliance for moral discernment. A decision can satisfy every audit checklist while still failing the elementary test of proportionality or public candor.",
    "Moreover, temporal discounting warps collective deliberation. Present voters and executives routinely discount deferred harms at steep rates, treating future generations as statistical abstractions rather than stakeholders with legitimate claims on current restraint."
  ],
  "Economics & Policy": [
    "Empirical policy evaluation frequently runs aground on selection bias. Programs that appear transformative in pilot districts often underperform at national scale because administrative capacity, local fiscal health, and political capture vary sharply across jurisdictions.",
    "Price signals and regulatory mandates interact in non-obvious ways. A well-intentioned ceiling or subsidy in one market can redirect capital into unregulated corners, producing shadow bottlenecks that policymakers only recognize after balance-sheet stress accumulates.",
    "Credibility is therefore an economic asset in its own right. When governments revise rules abruptly without transition windows, firms hoard cash and shorten investment horizons, turning macro volatility into a self-fulfilling slowdown."
  ],
  "Science & Tech": [
    "Instrumentation shapes ontology: what a discipline can measure determines which hypotheses survive peer scrutiny. As sensors grow more sensitive and compute clusters expand, anomalies once dismissed as background noise demand theoretical revisions that incumbents resist.",
    "Yet scale alone does not resolve causal ambiguity. High-dimensional models can interpolate smoothly inside familiar manifolds while failing catastrophically under covariate shift, especially when training corpora reflect historical sampling asymmetries.",
    "Responsible translation requires institutionalizing adversarial testing before deployment—treating edge cases, failure modes, and maintenance burdens as first-class engineering deliverables rather than afterthoughts."
  ],
  "Sociology & Culture": [
    "Social norms operate largely beneath conscious awareness until a violation exposes their load-bearing role. Shared rituals, civic etiquette, and neighborhood institutions lower transaction costs in everyday life by establishing baseline expectations of reciprocity.",
    "When commercial platforms mediate status and belonging, recognition becomes volatile and performative. Individuals spend disproportionate energy managing impressions for invisible audiences while local ties that weather real adversity atrophy.",
    "Durable solidarity therefore depends on material co-presence—spaces and civic associations where people negotiate differences face to face rather than retreating into algorithmically validated echo chambers."
  ],
  "Literature & History": [
    "Every archive is a partial survival, shaped by climate, literacy, censorship, and power. Treating surviving documents as an exhaustive record of an era risks mistaking elite self-representation for lived universal experience.",
    "Comparative chronology helps separate structural constraints from contingent fashion. By juxtaposing periods of institutional decay and renewal, historians recover a sense of proportion that guards both against fatalism and naive triumphalism.",
    "Close reading remains an indispensable counterweight to speed: it trains the mind to hold irony, qualification, and competing voices in suspension without rushing toward a premature verdict."
  ]
};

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

async function readVarcVault(): Promise<VarcVaultState> {
  const redis = getRedisConfig();
  if (!redis) return defaultVault();
  try {
    const res = await fetch(redis.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${redis.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(["GET", REDIS_VARC_KEY]),
      cache: "no-store",
    });
    if (!res.ok) return defaultVault();
    const data = await res.json();
    if (!data?.result) return defaultVault();
    let parsed: unknown = data.result;
    if (typeof parsed === "string") parsed = JSON.parse(parsed);
    if (typeof parsed === "string") parsed = JSON.parse(parsed);
    const obj = parsed as Partial<VarcVaultState>;
    return {
      queue: Array.isArray(obj.queue) ? obj.queue : [],
      lastRefreshedAt: Number(obj.lastRefreshedAt || 0),
      bookmarks: Array.isArray(obj.bookmarks) ? obj.bookmarks : [],
      readHistory: Array.isArray(obj.readHistory) ? obj.readHistory : [],
      consumedIds: Array.isArray(obj.consumedIds) ? obj.consumedIds : [],
      batchIndex: Number(obj.batchIndex || 0),
    };
  } catch {
    return defaultVault();
  }
}

async function writeVarcVault(vault: VarcVaultState): Promise<void> {
  const redis = getRedisConfig();
  if (!redis) return;
  try {
    await fetch(redis.url, {
      method: "POST",
      headers: { Authorization: `Bearer ${redis.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(["SET", REDIS_VARC_KEY, JSON.stringify(vault)]),
    });
  } catch (err) {
    console.error("VARC Redis save error:", err);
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
    const markup = container?.[1] || html;
    const paragraphs = Array.from(markup.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi))
      .map((match) => stripHtml(match[1]).replace(/\s+/g, " ").trim())
      .filter((paragraph) => paragraph.length >= 60 &&
        !/(newsletter|subscribe|privacy policy|cookie policy|related articles|you may also like|read next|all rights reserved)/i.test(paragraph));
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

async function fetchRssHighlights(excludedUrls: Set<string>): Promise<VarcEssay[]> {
  const now = Date.now();
  const found: VarcEssay[] = [];
  await Promise.all(
    RSS_SOURCES.map(async (src) => {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        const res = await fetch(src.url, {
          signal: controller.signal,
          cache: "no-store",
          headers: { "User-Agent": "Mozilla/5.0 (compatible; CATAILab/3.0)" },
        });
        clearTimeout(timer);
        if (!res.ok) return;
        const xml = await res.text();
        const item = xml.match(/<(?:item|entry)[\s>]([\s\S]*?)<\/(?:item|entry)>/i)?.[1];
        if (!item) return;
        const title = stripHtml(item.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "");
        const url = stripHtml(
          item.match(/<link[^>]*>([\s\S]*?)<\/link>/i)?.[1] ||
          item.match(/<link[^>]*href=["']([^"']+)["']/i)?.[1] || ""
        );
        if (!title || !url || excludedUrls.has(url)) return;
        // RSS only discovers candidate URLs. Never save a description teaser
        // as a Vault passage; require the full publisher article or reject it.
        const fullArticle = await fetchCompleteVaultArticle(url);
        if (!fullArticle) return;
        const analysis: VarcAnalysis = {
          shortSummary: `Full article from ${src.name} examining ${title.toLowerCase()} through a CAT RC lens.`,
          mainContext: src.category,
          authorPov: "Editorial long-form reporting; assess the author's argument from the complete extracted text.",
          centralIdea: title,
          criticism: "Evaluate the author's evidence, assumptions and counterarguments against the complete article.",
          tone: "Editorial & analytical."
        };
        const wordCount = fullArticle.split(/\s+/).filter(Boolean).length;
        if (wordCount < MIN_WORDS) return;
        found.push({
          id: `rss_${Buffer.from(url).toString("base64").slice(0, 20)}_${now.toString(36)}`,
          title,
          source: src.name,
          category: src.category,
          url,
          excerpt: fullArticle,
          wordCount,
          addedAt: now,
          analysis,
        });
      } catch {
        // Ignore single feed failure
      }
    })
  );
  return found.slice(0, BATCH_SIZE);
}

async function buildNextQueue(vault: VarcVaultState, _forceRefresh: boolean, now: number): Promise<VarcVaultState> {
  const nextBatchIndex = (vault.batchIndex + 1) % 1000;
  const excludedUrls = new Set(vault.queue.map((q) => q.url.trim().toLowerCase()));
  const articles = await fetchRssHighlights(excludedUrls);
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

  let vault = await readVarcVault();
  const needsRefresh =
    forceRefresh ||
    vault.queue.length === 0 ||
    vault.queue.some((e) => (e.wordCount || 0) < MIN_WORDS || e.source === "CAT Editorial Reader") ||
    now - vault.lastRefreshedAt >= FORTY_EIGHT_HOURS_MS;

  if (needsRefresh) {
    vault = await buildNextQueue(vault, forceRefresh, now);
    await writeVarcVault(vault);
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
    let vault = await readVarcVault();

    if (action === "refresh") {
      vault = await buildNextQueue(vault, true, now);
      await writeVarcVault(vault);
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
      await writeVarcVault(vault);
      return NextResponse.json({ bookmarks: vault.bookmarks, queue: vault.queue });
    }

    if (action === "mark_read") {
      const record = body.record as ReadEssayRecord;
      if (!record?.id) return NextResponse.json({ error: "Missing record" }, { status: 400 });
      if (!vault.consumedIds.includes(record.id)) vault.consumedIds.push(record.id);
      vault.queue = vault.queue.filter((q) => q.id !== record.id);
      vault.bookmarks = vault.bookmarks.filter((b) => b.id !== record.id);
      const existingHistory = Array.isArray(vault.readHistory) ? vault.readHistory : [];
      vault.readHistory = [record, ...existingHistory.filter((r) => r.id !== record.id)];
      await writeVarcVault(vault);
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
      const essayIds = (body.essayIds as string[]) || [];
      for (const id of essayIds) {
        if (!vault.consumedIds.includes(id)) vault.consumedIds.push(id);
      }
      const idSet = new Set(essayIds);
      vault.queue = vault.queue.filter((q) => !idSet.has(q.id));
      vault.bookmarks = vault.bookmarks.filter((b) => !idSet.has(b.id));
      await writeVarcVault(vault);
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
