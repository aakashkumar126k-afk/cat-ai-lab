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

const ROUNDUP_RE = /(most popular|top \d+|best of|roundup|digest|newsletter|stories of \d{4}|q&a|live updates|aeon video|watch on aeon)/i;

function decodeEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&rsquo;|&lsquo;|&#8217;|&#8216;/g, "'")
    .replace(/&rdquo;|&ldquo;|&#8220;|&#8221;/g, '"')
    .replace(/&mdash;|&#8212;/g, "—")
    .replace(/&ndash;|&#8211;/g, "–")
    .replace(/&hellip;|&#8230;/g, "…")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n) || 32));
}

function stripHtml(html: string): string {
  return decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<\/p>/gi, "\n\n")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function fetchFullArticleText(url: string): Promise<string> {
  if (!url || !/^https?:\/\//i.test(url)) return "";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "Mozilla/5.0 (compatible; CAT-AI-Lab-Reader/1.0)" },
      next: { revalidate: 3600 },
    });
    if (!res.ok) return "";
    const html = await res.text();
    const paras = Array.from(html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi))
      .map((m) => stripHtml(m[1]))
      .filter((p) => p.length >= 60 && !ROUNDUP_RE.test(p));
    return paras.join("\n\n").trim();
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
  }
}

function parseFeedItems(xml: string, sourceName: string, category: string): FeedEssay[] {
  const items: FeedEssay[] = [];
  const blocks = xml.match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) || [];

  for (const block of blocks.slice(0, 6)) {
    const titleMatch = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const linkMatch =
      block.match(/<link[^>]*href=["']([^"']+)["'][^>]*\/?>/i) ||
      block.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
    const descMatch =
      block.match(/<content:encoded[^>]*>([\s\S]*?)<\/content:encoded>/i) ||
      block.match(/<description[^>]*>([\s\S]*?)<\/description>/i) ||
      block.match(/<summary[^>]*>([\s\S]*?)<\/summary>/i);
    const dateMatch = block.match(/<(pubDate|updated|published)[^>]*>([\s\S]*?)<\/\1>/i);

    const title = stripHtml(titleMatch?.[1] || "");
    const url = stripHtml(linkMatch?.[1] || "");
    const excerpt = stripHtml(descMatch?.[1] || "");

    if (!title || ROUNDUP_RE.test(title) || ROUNDUP_RE.test(excerpt)) continue;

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
      VARC_SOURCES_20.filter((s) => !s.paywalled).map((src) =>
        fetchSingleFeed(src.feeds[0], src.name, src.category)
      )
    );

    const candidates = pickMixedUnseenEssays(results.flat(), seenIds, count * 3);

    const enriched: FeedEssay[] = [];
    for (const item of candidates) {
      if (enriched.length >= count) break;
      const fullText = await fetchFullArticleText(item.url);
      const text = fullText.length > item.excerpt.length ? fullText : item.excerpt;
      const words = text.split(/\s+/).filter(Boolean);
      if (words.length < 400) continue; // skip short summaries/videos
      const clipped = words.length > 1000 ? words.slice(0, 980).join(" ") : text;
      const finalCount = clipped.split(/\s+/).filter(Boolean).length;

      enriched.push({
        ...item,
        excerpt: clipped,
        wordCount: finalCount,
      });
    }

    return NextResponse.json({
      essays: enriched,
      sourcesUsed: enriched.map((s) => s.source),
      windowHours: 48,
    });
  } catch (err) {
    return NextResponse.json(
      { error: "Failed to load full-text VARC feed", details: String(err) },
      { status: 500 }
    );
  }
}
