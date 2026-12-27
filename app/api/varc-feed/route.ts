import { NextResponse } from "next/server";
import { VARC_SOURCES_20, essayFingerprint, pickMixedUnseenEssays } from "@/lib/varcSources";

interface FeedEssay {
  id: string;
  title: string;
  source: string;
  category: string;
  url: string;
  excerpt: string;
  wordCount: number;
  publishedAt: string;
}

const ROUNDUP_RE = /(most popular|top \d+|best of|roundup|digest|newsletter|stories of \d{4}|q&a|live updates)/i;

function stripHtml(html: string): string {
  return html
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function parseFeedItems(xml: string, sourceName: string, category: string): FeedEssay[] {
  const items: FeedEssay[] = [];
  const blocks = xml.match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) || [];

  for (const block of blocks.slice(0, 8)) {
    const titleMatch = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const linkMatch =
      block.match(/<link[^>]*href=["']([^"']+)["'][^>]*\/?>/i) ||
      block.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
    const descMatch =
      block.match(/<content:encoded[^>]*>([\s\S]*?)<\/content:encoded>/i) ||
      block.match(/<description[^>]*>([\s\S]*?)<\/description>/i) ||
      block.match(/<summary[^>]*>([\s\S]*?)<\/summary>/i);
    const dateMatch =
      block.match(/<(pubDate|updated|published)[^>]*>([\s\S]*?)<\/\1>/i);

    const title = stripHtml(titleMatch?.[1] || "");
    const url = stripHtml(linkMatch?.[1] || "");
    const excerpt = stripHtml(descMatch?.[1] || "");

    if (!title || ROUNDUP_RE.test(title) || excerpt.length < 120) continue;

    const wordCount = excerpt.split(/\s+/).filter(Boolean).length;
    const id = essayFingerprint({ title, source: sourceName, url });

    items.push({
      id,
      title,
      source: sourceName,
      category,
      url,
      excerpt,
      wordCount,
      publishedAt: stripHtml(dateMatch?.[2] || new Date().toISOString()),
    });
  }
  return items;
}

async function fetchSingleFeed(url: string, sourceName: string, category: string): Promise<FeedEssay[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "CAT-AI-Lab-VARC-Reader/1.0" },
      next: { revalidate: 3600 },
    });
    if (!res.ok) return [];
    const xml = await res.text();
    return parseFeedItems(xml, sourceName, category);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const seenIds = new Set<string>(Array.isArray(body?.seenIds) ? body.seenIds.map(String) : []);
    const count = Math.min(12, Math.max(1, Number(body?.count) || 6));

    const results = await Promise.all(
      VARC_SOURCES_20.map((src) => fetchSingleFeed(src.feeds[0], src.name, src.category))
    );

    const allEssays = results.flat();
    const selected = pickMixedUnseenEssays(allEssays, seenIds, count);

    return NextResponse.json({
      essays: selected,
      totalFetched: allEssays.length,
      sourcesUsed: selected.map((s) => s.source),
      windowHours: 48,
    });
  } catch (err) {
    return NextResponse.json({ error: "Failed to load multi-source VARC feed", details: String(err) }, { status: 500 });
  }
}
