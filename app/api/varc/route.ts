import { NextResponse } from "next/server";

export type VarcEssay = {
  id: string;
  title: string;
  source: string;
  category:
    | "Philosophy & Ethics"
    | "Economics & Policy"
    | "Science & Tech"
    | "Sociology & Culture"
    | "Literature & History";
  url: string;
  excerpt: string;
  wordCount: number;
  addedAt: number;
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
};

const REDIS_VARC_KEY = "cat_ai_lab:varc_vault_v1";
const FORTY_EIGHT_HOURS_MS = 48 * 60 * 60 * 1000;

const RSS_SOURCES: {
  name: string;
  url: string;
  category: VarcEssay["category"];
}[] = [
  {
    name: "Aeon Essays",
    url: "https://aeon.co/feed.rss",
    category: "Philosophy & Ethics",
  },
  {
    name: "The Guardian Long Read",
    url: "https://www.theguardian.com/news/series/the-long-read/rss",
    category: "Sociology & Culture",
  },
  {
    name: "Quanta Magazine",
    url: "https://api.quantamagazine.org/feed/",
    category: "Science & Tech",
  },
  {
    name: "Nautilus",
    url: "https://nautil.us/feed/",
    category: "Science & Tech",
  },
  {
    name: "JSTOR Daily",
    url: "https://daily.jstor.org/feed/",
    category: "Literature & History",
  },
  {
    name: "Smithsonian Magazine",
    url: "https://www.smithsonianmag.com/rss/latest_articles/",
    category: "Literature & History",
  },
  {
    name: "Project Syndicate",
    url: "https://www.project-syndicate.org/rss",
    category: "Economics & Policy",
  },
];

function getRedisConfig(): { url: string; token: string } | null {
  const url =
    process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "";
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "";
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
  };
}

async function readVarcVault(): Promise<VarcVaultState> {
  const redis = getRedisConfig();
  if (!redis) return defaultVault();

  try {
    const res = await fetch(redis.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${redis.token}`,
        "Content-Type": "application/json",
      },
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
      headers: {
        Authorization: `Bearer ${redis.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(["SET", REDIS_VARC_KEY, JSON.stringify(vault)]),
    });
  } catch (err) {
    console.error("VARC Redis save error:", err);
  }
}

function stripHtml(html: string): string {
  return html
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&mdash;/g, "—")
    .replace(/&ndash;/g, "–")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function makeEssayId(url: string, title: string): string {
  const raw = (url || title).toLowerCase().replace(/[^a-z0-9]/g, "");
  return `essay_${raw.slice(0, 48)}`;
}

async function fetchFullArticleExcerpt(articleUrl: string, fallbackText: string): Promise<string> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const res = await fetch(articleUrl, {
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; CATAILabReader/1.0)",
      },
    });
    clearTimeout(timer);

    if (!res.ok) return fallbackText;
    const html = await res.text();
    const paragraphs = Array.from(html.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi))
      .map((m) => stripHtml(m[1]))
      .filter(
        (p) =>
          p.length > 90 &&
          !p.toLowerCase().includes("subscribe") &&
          !p.toLowerCase().includes("cookie") &&
          !p.toLowerCase().includes("sign up") &&
          !p.toLowerCase().includes("all rights reserved")
      );

    const combined = paragraphs.slice(0, 8).join("\n\n");
    const words = combined.split(/\s+/);
    if (words.length >= 220) {
      return words.slice(0, 650).join(" ");
    }
    return fallbackText;
  } catch {
    return fallbackText;
  }
}

async function harvestFreshEssays(excludedIds: Set<string>): Promise<VarcEssay[]> {
  const collected: VarcEssay[] = [];
  const now = Date.now();

  await Promise.all(
    RSS_SOURCES.map(async (src) => {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        const res = await fetch(src.url, {
          signal: controller.signal,
          cache: "no-store",
        });
        clearTimeout(timer);

        if (!res.ok) return;
        const xml = await res.text();
        const items = Array.from(xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)).slice(0, 4);

        for (const itemMatch of items) {
          const block = itemMatch[1];
          const titleRaw = block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || "";
          const linkRaw = block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || "";
          const encodedRaw =
            block.match(/<content:encoded>([\s\S]*?)<\/content:encoded>/i)?.[1] || "";
          const descRaw =
            block.match(/<description>([\s\S]*?)<\/description>/i)?.[1] || "";

          const title = stripHtml(titleRaw);
          const url = stripHtml(linkRaw);
          if (!title || !url) continue;

          const id = makeEssayId(url, title);
          if (excludedIds.has(id)) continue;

          let text = stripHtml(encodedRaw || descRaw);
          if (text.split(/\s+/).length < 220) {
            text = await fetchFullArticleExcerpt(url, text);
          }

          const words = text.split(/\s+/).filter(Boolean);
          if (words.length < 140) continue;

          const trimmedExcerpt = words.slice(0, 650).join(" ");
          collected.push({
            id,
            title,
            source: src.name,
            category: src.category,
            url,
            excerpt: trimmedExcerpt,
            wordCount: Math.min(words.length, 650),
            addedAt: now,
          });
          break; // Take 1–2 fresh essays per source for balanced mix
        }
      } catch {
        // Ignore single source timeout
      }
    })
  );

  // Shuffle so categories appear in a natural diverse mix
  return collected.sort(() => Math.random() - 0.5).slice(0, 8);
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const forceRefresh = searchParams.get("refresh") === "1";

  const vault = await readVarcVault();
  const now = Date.now();
  const isExpired =
    vault.queue.length < 4 || now - vault.lastRefreshedAt >= FORTY_EIGHT_HOURS_MS;

  if (forceRefresh || isExpired) {
    const excluded = new Set<string>([
      ...vault.consumedIds,
      ...vault.bookmarks.map((b) => b.id),
      ...vault.readHistory.map((r) => r.id),
    ]);

    const fresh = await harvestFreshEssays(excluded);
    if (fresh.length > 0) {
      vault.queue = fresh;
      vault.lastRefreshedAt = now;
      await writeVarcVault(vault);
    }
  }

  const msRemaining = Math.max(
    0,
    FORTY_EIGHT_HOURS_MS - (now - (vault.lastRefreshedAt || now))
  );

  return NextResponse.json({
    queue: vault.queue,
    bookmarks: vault.bookmarks,
    readHistory: vault.readHistory,
    consumedCount: vault.consumedIds.length,
    msRemaining,
  });
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const action = body.action as string;
    const vault = await readVarcVault();

    if (action === "bookmark") {
      const essay = body.essay as VarcEssay;
      if (!essay?.id) {
        return NextResponse.json({ error: "Missing essay" }, { status: 400 });
      }
      const exists = vault.bookmarks.some((b) => b.id === essay.id);
      if (exists) {
        vault.bookmarks = vault.bookmarks.filter((b) => b.id !== essay.id);
      } else {
        vault.bookmarks.unshift(essay);
      }
      await writeVarcVault(vault);
      return NextResponse.json({
        bookmarks: vault.bookmarks,
        queue: vault.queue,
      });
    }

    if (action === "mark_read") {
      const record = body.record as ReadEssayRecord;
      if (!record?.id) {
        return NextResponse.json({ error: "Missing record" }, { status: 400 });
      }

      if (!vault.consumedIds.includes(record.id)) {
        vault.consumedIds.push(record.id);
      }
      vault.queue = vault.queue.filter((q) => q.id !== record.id);
      vault.bookmarks = vault.bookmarks.filter((b) => b.id !== record.id);
      vault.readHistory = [
        record,
        ...vault.readHistory.filter((r) => r.id !== record.id),
      ];

      await writeVarcVault(vault);
      return NextResponse.json({
        queue: vault.queue,
        bookmarks: vault.bookmarks,
        readHistory: vault.readHistory,
        consumedCount: vault.consumedIds.length,
      });
    }

    if (action === "consume_for_test") {
      const essayIds = (body.essayIds as string[]) || [];
      for (const id of essayIds) {
        if (!vault.consumedIds.includes(id)) {
          vault.consumedIds.push(id);
        }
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
