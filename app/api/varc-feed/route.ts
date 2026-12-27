import { NextResponse } from "next/server";
import { VARC_SOURCES_20, essayFingerprint, pickMixedUnseenEssays } from "@/lib/varcSources";

interface FeedEssay {
  id: string;
  title: string;
  source: string;
  category: string;
  url: string;
  excerpt: string;
  content?: string;
  wordCount: number;
  publishedAt: string;
  fetchedAt?: string;
}

const BANNED_TITLE_RE =
  /(most popular|top \d+|best of|roundup|digest|newsletter|stories of \d{4}|q&a|live updates|puzzle|quiz|riddle|crossword|brainteaser|aeon video|watch on aeon)/i;

const PROMO_PARA_RE =
  /(enjoying this article|consider supporting|by subscribing|purchasing a subscription|sign up for|newsletter|all rights reserved|cookie policy|privacy policy|editorially independent publication|simons foundation|read later icon|prioritize .* in your search|search and ai results)/i;

function decodeEntities(text: string): string {
  return text
    .replace(/\u00e2\u20ac\u2122|\u00e2\u20ac\u02dc|\u00e2s/g, "'")
    .replace(/\u00e2\u20ac\u0153|\u00e2\u20ac\u009d|\u00e2\u20ac/g, '"')
    .replace(/\u00e2\u20ac\u201d/g, "—")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16) || 32))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec) || 32))
    .replace(/&rsquo;|&lsquo;/g, "'")
    .replace(/&rdquo;|&ldquo;/g, '"')
    .replace(/&mdash;/g, "—")
    .replace(/&ndash;/g, "–")
    .replace(/&hellip;/g, "…")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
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
    .replace(/(\b\d+)\s+(th|st|nd|rd)\s*-/gi, "$1$2-")
    .replace(/\s+([,.;:?!])/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}


function stripLeadingBoilerplate(text: string): string {
  return text
    .replace(/^An editorially independent publication supported by the Simons Foundation.s*/i, "")
    .replace(/^Create a reading list by clicking the Read Later icon[^.]*.s*/i, "")
    .replace(/^Click to tell Google to prioritize [^.]+?.s*/i, "")
    .trim();
}

function cleanEssayWords(input: string): string {
  const typoMap: Array<[RegExp, string]> = [
    [/\bteh\b/gi, "the"],
    [/\brecieve\b/gi, "receive"],
    [/\boccured\b/gi, "occurred"],
    [/\bseperate\b/gi, "separate"],
    [/\buntill\b/gi, "until"],
    [/\bdefinately\b/gi, "definitely"],
    [/\balot\b/gi, "a lot"],
    [/\b(\d+)\s+(th|st|nd|rd)\s*-/gi, "$1$2-"],
    [/\s+([,.;:?!])/g, "$1"],
    [/([(\[\{])\s+/g, "$1"],
    [/\s+([)\]\}])/g, "$1"],
  ];

  let out = decodeEntities(input);
  for (const [re, rep] of typoMap) {
    out = out.replace(re, rep);
  }
  return out
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function clipToWordRange(text: string, minWords = 800, maxWords = 1000): string | null {
  const cleanedAll = stripLeadingBoilerplate(cleanEssayWords(text));
  const paras = cleanedAll
    .split(/\n\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length >= 40 && !PROMO_PARA_RE.test(p));

  const joined = paras.join("\n\n");
  const words = joined.split(/\s+/).filter(Boolean);
  if (words.length < minWords) return null;

  const targetSlice = words.slice(0, maxWords).join(" ");
  const matches = Array.from(targetSlice.matchAll(/[.!?]["”']?(?=\s|$)/g));
  const lastSentence = matches.length > 0 ? matches[matches.length - 1] : null;

  let finalText = targetSlice;
  if (lastSentence && typeof lastSentence.index === "number" && lastSentence.index > 300) {
    finalText = targetSlice.slice(0, lastSentence.index + lastSentence[0].length).trim();
  }

  const finalWords = finalText.split(/\s+/).filter(Boolean).length;
  return finalWords >= minWords && finalWords <= maxWords ? finalText : null;
}

async function fetchFullArticleText(url: string): Promise<string> {
  if (!url || !/^https?:\/\//i.test(url)) return "";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5500);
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
      .filter((p) => p.length >= 60 && !PROMO_PARA_RE.test(p));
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

    const title = cleanEssayWords(stripHtml(titleMatch?.[1] || ""));
    const url = stripHtml(linkMatch?.[1] || "");
    const excerpt = stripHtml(descMatch?.[1] || "");

    if (!title || BANNED_TITLE_RE.test(title) || PROMO_PARA_RE.test(excerpt)) continue;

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
      fetchedAt: new Date().toISOString(),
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
    const count = Math.min(8, Math.max(6, Number(body?.count) || 6));

    const results = await Promise.all(
      VARC_SOURCES_20.filter((s) => !s.paywalled).map((src) =>
        fetchSingleFeed(src.feeds[0], src.name, src.category)
      )
    );

    const candidates = pickMixedUnseenEssays(results.flat(), seenIds, count * 4);

    const enriched: FeedEssay[] = [];
    const usedSources = new Set<string>();

    // Pass 1: strictly 1 essay per unique source for maximum diversity
    for (const item of candidates) {
      if (enriched.length >= count) break;
      const srcKey = item.source.trim().toLowerCase();
      if (usedSources.has(srcKey)) continue;

      const fullText = await fetchFullArticleText(item.url);
      const rawText = fullText.length > item.excerpt.length ? fullText : item.excerpt;
      const clipped = clipToWordRange(rawText, 800, 1000);
      if (!clipped) continue;

      const actualWords = clipped.trim().split(/\s+/).filter(Boolean).length;
      usedSources.add(srcKey);
      enriched.push({
        ...item,
        excerpt: clipped,
        content: clipped,
        wordCount: actualWords,
      });
    }

    // Pass 2: only if fewer than count unique sources had 800-1000w full text, fill remaining slots
    if (enriched.length < count) {
      const usedIds = new Set(enriched.map((e) => e.id));
      for (const item of candidates) {
        if (enriched.length >= count) break;
        if (usedIds.has(item.id)) continue;

        const fullText = await fetchFullArticleText(item.url);
        const rawText = fullText.length > item.excerpt.length ? fullText : item.excerpt;
        const clipped = clipToWordRange(rawText, 800, 1000);
        if (!clipped) continue;

        const actualWords = clipped.trim().split(/\s+/).filter(Boolean).length;
        usedIds.add(item.id);
        enriched.push({
          ...item,
          excerpt: clipped,
          content: clipped,
          wordCount: actualWords,
        });
      }
    }

    return NextResponse.json({
      essays: enriched,
      sourcesUsed: enriched.map((s) => s.source),
      windowHours: 48,
    });
  } catch (err) {
    return NextResponse.json(
      { error: "Failed to load 800-1000 word VARC feed", details: String(err) },
      { status: 500 }
    );
  }
}
