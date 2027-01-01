import { getVarcRedisNamespace } from "../../../lib/varcRedisNamespace";
import { getRecentlyServedIds } from "../../../lib/varcServedLedger";
import { cleanMarginalianFeedBody, combineStanfordEntrySections } from "../../../lib/varcSourceAdapters";
﻿import { NextResponse } from "next/server";
import { VARC_SOURCES_20, essayFingerprint, pickMixedUnseenEssays } from "@/lib/varcSources";
import { verifyCatEssay } from "@/lib/catEssayVerifier";
import { getRcPassageOpeningIssue, selectRcSourcePassage } from "../../../lib/rcSourcePassage";

export const maxDuration = 60;

interface FeedEssay {
  id: string;
  title: string;
  source: string;
  category: string;
  url: string;
  imageUrl?: string;
  articleImages?: Array<{ url: string; alt?: string; caption?: string }>;
  excerpt: string;
  content?: string;
  wordCount: number;
  publishedAt?: string;
  fetchedAt?: string;
  provenance?: "publisher_article";
}

const BANNED_TITLE_RE =
  /(most popular|top \d+|best of|roundup|digest|newsletter|stories of \d{4}|q&a|live updates|puzzle|quiz|riddle|crossword|brainteaser|podcast|bbc audio|front row|bbc sounds|listen now|radio programme|radio show|episode \\d+|aeon video|watch on aeon|^\s*\d+\s+|^how to\b|\bfield guide\b|\bself[- ]help\b|\brelationship advice\b|\btips for\b)/i;

const PROMO_PARA_RE =
  /(enjoying this article|consider supporting|consider aiding its sustenance|one-time or loyal donation|reader patronage|partial to bitcoin|every wednesday,? i dive into|timeless oasis of sanity|uplift the heart|vivify the mind|salve spirit|support its sustenance|support this publication|become a patron|by subscribing|purchasing a subscription|sign up for|newsletter|all rights reserved|cookie policy|privacy policy|editorially independent publication|simons foundation|read later icon|prioritize .* in your search|search and ai results|the post .* appeared first on .*|read more:.*|related articles|one of .* best inventions|read our other picks|we.ve pulled together \d+|best inventions of \d{4}|you may also like|you might also like|recommended reading|recommended articles|read next|more from aeon|more from psyche|more from this publication|discover more stories|keep reading|ad-free reading|full archives|weekly deep dives for members|jstor is a digital library|jstor daily readers can access|moderators are staffed during regular business hours|for more .* stories from the bbc|follow us on (?:facebook|instagram|x)|©\s*aeon media group|aeon media group ltd)/i;

function decodeEntities(text: string): string {
  return text
    // Repair common UTF-8 text that was incorrectly decoded as Windows-1252.
    .replace(/â€™/g, "’")
    .replace(/â€˜/g, "‘")
    .replace(/â€œ/g, "“")
    .replace(/â€�/g, "”")
    .replace(/â€“/g, "–")
    .replace(/â€”/g, "—")
    .replace(/Ã©/g, "é")
    .replace(/Ã¨/g, "è")
    .replace(/Ã /g, "à")
    .replace(/Ã¶/g, "ö")
    .replace(/Ã¼/g, "ü")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16) || 32))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec) || 32))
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
      // Unwrap CDATA before stripping tags; otherwise XML titles inside CDATA vanish.
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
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
  const paragraphs = text
    .split(/\n\n+/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);

  const imageCaption = /^(?:photo(?:graph)?(?: by|:)?|image:|illustration:|figure \d+|portrait of|pictured:|credit:|courtesy(?: of)?\b)/i;
  const shortCaptionWithCredit = /\b(courtesy(?: of)?|photo(?:graph) by|image credit|©)\b/i;
  const standaloneCaption = /^(?:[A-Z][^.!?]{0,100}\((?:right|left|above|below|centre|center)\)[^.!?]{0,100}|(?:a|an|the) [^.!?]{5,110}\b(?:aboard|from|at|during|outside|inside)\b[^.!?]{0,70})[.!?]?$/i;
  const authorBio = /^(?:is|was) (?:a|an|the) (?:historian|professor|writer|author|journalist|researcher|director|lecturer|fellow|editor|publisher|scientist|artist|curator)\b|^(?:his|her) books include\b|^(?:he|she) is (?:a|an|the)\b|^\w[\w .'-]{2,60} is (?:a|an|the) (?:professor|historian|writer|author|researcher|journalist)\b/i;
  const editorialInsert = /^(?:in these essays,|in this series,|our columnists|subscribe to|sign up for|read more:|more to explore|related articles|share this article|this article is part of|the views expressed here)/i;
  const clean = paragraphs.filter((paragraph) =>
    !PROMO_PARA_RE.test(paragraph) &&
    !imageCaption.test(paragraph) &&
    !(shortCaptionWithCredit.test(paragraph) && paragraph.split(/\s+/).length <= 55) &&
    !(standaloneCaption.test(paragraph) && paragraph.split(/\s+/).length <= 35) &&
    !authorBio.test(paragraph) &&
    !editorialInsert.test(paragraph)
  );

  // Strip common site furniture even when it appears between article paragraphs.
  return clean
    .join("\n\n")
    .replace(/^An editorially independent publication supported by the Simons Foundation\.\s*/i, "")
    .replace(/^Create a reading list by clicking the Read Later icon[^.]*\.\s*/i, "")
    .replace(/^Click to tell Google to prioritize [^.]+?\.\s*/i, "")
    .replace(/\bI[n]?\s+n\s+philosophy\b/gi, "In philosophy")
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

function extractBalancedHtmlElement(markup: string, tagName: "article" | "main"): string {
  const tags = new RegExp("<(/?)" + tagName + "\\b[^>]*>", "ig");
  const match = tags.exec(markup);
  if (!match || match[1] === "/") return "";
  const start = match.index + match[0].length;
  let depth = 1;
  let token: RegExpExecArray | null;
  while ((token = tags.exec(markup))) {
    if (token[1] === "/") depth -= 1;
    else depth += 1;
    if (depth === 0) return markup.slice(start, token.index);
  }
  return "";
}

const ALLOWED_ARTICLE_HOSTS = [
  "aeon.co", "psyche.co", "thereader.mitpress.mit.edu", "theconversation.com",
  "rss.sciam.com", "www.scientificamerican.com", "scientificamerican.com",
  "www.economist.com", "economist.com", "www.theatlantic.com", "theatlantic.com",
  "www.newyorker.com", "newyorker.com", "www.theguardian.com", "theguardian.com",
  "daily.jstor.org", "jstor.org", "plato.stanford.edu", "www.thehindu.com",
  "thehindu.com", "indianexpress.com", "www.indianexpress.com", "nautil.us",
  "www.quantamagazine.org", "quantamagazine.org", "api.quantamagazine.org",
  "www.nytimes.com", "nytimes.com", "rss.nytimes.com", "www.bbc.com", "bbc.com",
  "www.themarginalian.org", "themarginalian.org", "www.psypost.org", "psypost.org",
  "feeds.hbr.org", "hbr.org",
];

async function fetchFullArticleText(url: string): Promise<string> {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    return "";
  }
  const host = parsedUrl.hostname.toLowerCase();
  const allowed = ALLOWED_ARTICLE_HOSTS.some((domain) => host === domain || host.endsWith("." + domain));
  if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") return "";
  if (!allowed || parsedUrl.username || parsedUrl.password) return "";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; CAT-AI-Lab-Reader/1.0)",
        Accept: "text/html,application/xhtml+xml",
      },
      cache: "no-store",
      redirect: "manual",
    });
    if (!res.ok) return "";
    const html = await res.text();

    const removeNonArticleModules = (markup: string) => {
      let cleaned = markup;
      // Remove common recommendation, navigation, footer and promotional modules
      // before collecting paragraphs. These often live inside an article wrapper.
      const modulePattern = /<(aside|nav|footer|section|div)\b([^>]*(?:class|id)=["'][^"']*(?:related|recommend|most[-_ ]read|popular|newsletter|subscribe|sidebar|more[-_ ]stories|article[-_ ]cards|you[-_ ]may[-_ ]also|read[-_ ]more|promo|copyright|footer)[^"']*["'][^>]*)>[\s\S]*?<\/\1\s*>/gi;
      cleaned = cleaned.replace(modulePattern, " ");
      return cleaned
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<nav\b[\s\S]*?<\/nav>/gi, " ")
        .replace(/<footer\b[\s\S]*?<\/footer>/gi, " ")
        .replace(/<aside\b[\s\S]*?<\/aside>/gi, " ")
        .replace(/<form\b[\s\S]*?<\/form>/gi, " ");
    };

    const extractParagraphs = (markup: string) =>
      Array.from(removeNonArticleModules(markup).matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi))
        .map((m) => stripHtml(m[1]))
        .filter((p) =>
          p.length >= 60 &&
          !PROMO_PARA_RE.test(p) &&
          !/^(?:©|copyright|privacy policy|terms of use|subscribe|sign up|related articles|you may also like)\b/i.test(p)
        );

    const articleMarkup =
      extractBalancedHtmlElement(html, "article") ||
      extractBalancedHtmlElement(html, "main");

    // Some publishers, notably the Stanford Encyclopedia of Philosophy,
    // place the actual entry in named content divs rather than <article>/<main>.
    // Extract these balanced containers instead of falling back to every
    // paragraph on the page (which can include navigation, references and UI).
    const extractDivContainer = (
      markup: string,
      attribute: "id" | "class",
      value: string
    ): string => {
      const attrPattern = attribute === "id"
        ? new RegExp("<div\\b(?=[^>]*\\bid=[\\\"']" + value + "[\\\"'])[^>]*>", "i")
        : new RegExp("<div\\b(?=[^>]*\\bclass=[\\\"'][^\\\"']*\\b" + value + "\\b[^\\\"']*[\\\"'])[^>]*>", "i");
      const match = attrPattern.exec(markup);
      if (!match) return "";
      const tags = /<\/?div\b[^>]*>/gi;
      tags.lastIndex = match.index;
      let depth = 0;
      let token: RegExpExecArray | null;
      while ((token = tags.exec(markup))) {
        if (/^<\//.test(token[0])) depth -= 1;
        else if (!/\/\s*>$/.test(token[0])) depth += 1;
        if (depth === 0) return markup.slice(match.index + match[0].length, token.index);
      }
      return "";
    };

    const articleParagraphs = articleMarkup ? extractParagraphs(articleMarkup) : [];
    const countWords = (value: string) => value.split(/\s+/).filter(Boolean).length;
    // Prefer the exact publisher article body where a site exposes one;
    // these selectors avoid including the page footer and publication metadata.
    // Publishers use several different content wrappers. Evaluate every
    // known wrapper independently instead of stopping at the first selector:
    // a short metadata/sidebar container must not hide the actual article body.
    const namedArticleMarkups = [
      ...[
        "entry_content", "entry-content", "post_content", "post-content",
        "article-content", "article__content", "article-body", "article__body",
        "article-body-content", "article-text", "articleText", "articleBody",
        "content-body", "content__body", "content__article-body", "story-body",
        "story__body", "post-body", "post__content", "article__text",
        "article__content-body", "main-content", "main-text"
      ].map((value) => extractDivContainer(html, "class", value)),
      ...[
        "article-content", "main-text", "article", "articleText", "articleBody",
        "article-body", "content", "main-content", "content-main", "article-body-content"
      ].map((value) => extractDivContainer(html, "id", value)),
    ].filter(Boolean);
    const namedArticleCandidates = namedArticleMarkups
      .map((markup) => extractParagraphs(markup))
      .filter((paragraphs) => paragraphs.length > 0)
      .map((paragraphs) => paragraphs.join("\n\n").trim())
      .sort((left, right) => countWords(right) - countWords(left));
    const namedArticleText = namedArticleCandidates[0] || "";
    const namedArticleParagraphs = namedArticleText ? namedArticleText.split(/\n\n+/) : [];
    // Stanford Encyclopedia entries put the opening overview in #preamble
    // and the numbered argument in #main-text. The largest container alone
    // starts at section 1 and loses the entry's introduction.
    const isStanfordEntry = /(^|\.)plato\.stanford\.edu$/i.test(new URL(url).hostname);
    const stanfordEntryText = isStanfordEntry
      ? combineStanfordEntrySections(
          extractParagraphs(extractDivContainer(html, "id", "preamble")).join("\n\n"),
          extractParagraphs(extractDivContainer(html, "id", "main-text")).join("\n\n"),
        )
      : "";

    const articleText = articleParagraphs.join("\n\n").trim();
    // Prefer bounded publisher article containers. Do not promote every
    // paragraph on the page to article text: that fallback can pull in
    // recommendation cards, navigation, references, and unrelated stories.
    // If a publisher has no recognizable article container, let the structured
    // Article/NewsArticle body below provide the fallback rather than guessing.
    const semanticTexts = [articleText, namedArticleText]
      .filter((candidate) => countWords(candidate) > 0)
      .sort((left, right) => countWords(right) - countWords(left));
    let bestText = stanfordEntryText || semanticTexts[0] || "";

    // Prefer publisher-provided Article/NewsArticle JSON-LD when it contains
    // a full-length body. It is usually cleaner than rendered page markup,
    // where recommendation cards may sit inside semantic article wrappers.
    let jsonLdText = "";
        const scripts = Array.from(html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi));
    for (const script of scripts) {
      try {
        const parsed = JSON.parse(script[1]);
        const stack: unknown[] = Array.isArray(parsed) ? [...parsed] : [parsed];
        while (stack.length) {
          const node = stack.pop();
          if (!node || typeof node !== "object") continue;
          if (Array.isArray(node)) {
            stack.push(...node);
            continue;
          }
          const record = node as Record<string, unknown>;
          const typeValue = record["@type"];
          const isArticleNode = !typeValue ||
            (Array.isArray(typeValue) ? typeValue : [typeValue]).some((type) =>
              /article|blogposting|reportage/i.test(String(type))
            );
          if (isArticleNode && typeof record.articleBody === "string" && record.articleBody.length > jsonLdText.length) {
            jsonLdText = stripLeadingBoilerplate(stripHtml(record.articleBody));
          }
          if (record["@graph"]) stack.push(record["@graph"]);
          if (record.mainEntity) stack.push(record.mainEntity);
          if (record.mainEntityOfPage) stack.push(record.mainEntityOfPage);
        }
      } catch {}
    }

    const jsonLdWords = countWords(jsonLdText);
    const renderedWords = countWords(bestText);
    // Full-length structured article text takes priority over page markup.
    // Metadata teasers never replace a richer rendered article extraction.
    if (!stanfordEntryText && jsonLdWords > 0 && jsonLdWords > renderedWords * 0.72) {
      bestText = jsonLdText;
    }
    return bestText;
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
  }
}
function isStudyNewsBrief(title: string, articleText: string): boolean {
  const opening = articleText.slice(0, 5200).toLowerCase();
  const researchReportingSignals = [
    /\b(?:three|two|several|multiple|recent) (?:new )?studies?\b/i,
    /\b(?:a|the) (?:new |recent )?study (?:found|shows|suggests|reports|examined|concluded)\b/i,
    /\b(?:according to|in) (?:a|the) (?:new )?(?:study|research)\b/i,
    /\bresearch published in\b/i,
    /\b(?:the )?researchers? (?:found|reported|analysed|analyzed|examined)\b/i,
    /\bparticipants? (?:were asked|were recruited|rated|reported)\b/i,
    /\brespondents? (?:were asked|reported)\b/i,
    /\bsurvey(?:ed)? of? \d+\b/i,
    /\bdata from \d+\b/i,
    /\bsample of \d+\b/i,
    /\bworking paper\b/i,
    /\bcohort\b/i,
    /\bthe findings? (?:show|suggest|indicate)\b/i,
    /\b(?:an )?analysis of data from\b/i,
    /\b(?:new|recent) research (?:shows|suggests|finds|indicates)\b/i,
    /\bdata from (?:thousands|hundreds|a large sample)\b/i,
    /\bfindings from (?:a|the) (?:large )?(?:study|survey|analysis)\b/i,
  ];
  const argumentSignals = [
    /\bhowever|nevertheless|yet|by contrast|on the other hand|although\b/i,
    /\bthe assumption|this assumption|the argument|the broader implication|the paradox|a competing explanation\b/i,
    /\bcritics|proponents|one objection|an alternative explanation|this raises the question\b/i,
    /\bwe should distinguish|it is tempting to|the problem with this view|the question is not\b/i,
  ];
  const researchHits = researchReportingSignals.filter((pattern) => pattern.test(opening)).length;
  const argumentHits = argumentSignals.filter((pattern) => pattern.test(opening)).length;
  const titleSignalsFinding =
    /\b(linked to|associated with|correlates? with|tied to|predicts? .+|increases? risk|reduces? risk|three studies|study points|studies point)\b/i.test(title);
  return (researchHits >= 3 && argumentHits < 2) ||
    (researchHits >= 2 && argumentHits === 0) ||
    (titleSignalsFinding && researchHits >= 1 && argumentHits < 2);
}

function scoreCatRelevance(title: string, excerpt: string): number {
  const titleText = title.toLowerCase();
  const text = (title + " " + excerpt).toLowerCase();
  const positive = [
    /\b(philosoph|ethic|morality|consciousness|free will|justice|identity|human nature|virtue|aesthetic)\b/g,
    /\b(psycholog|cognit|memory|perception|behavio[u]?r|emotion|social norm|collective action)\b/g,
    /\b(evolution|biology|genetic|neurosci|physics|quantum|climate|ecology|energy|technology|mathemat)\b/g,
    /\b(econom|inequalit|capitalism|labou?r|institutions|democra|governance|geopolit|public policy)\b/g,
    /\b(history|civilisation|civilization|colonial|culture|literature|anthropolog|language|education|art|music)\b/g,
    /\b(argument|however|therefore|although|whereas|in contrast|nevertheless|paradox|evidence|hypothesis|assumption|framework|interpretation)\b/g,
  ];
  const negative = [
    /\b(match report|live score|transfer news|celebrity gossip|box office|horoscope|recipe|product review)\b/g,
    /\b(obituary|stock picks|share price target|earnings call|coupon|shopping deals)\b/g,
  ];
  const lowFitTitle = [
    /\b(how to|tips for|ways to|guide to|field guide|self[- ]help|fall in love|relationship advice|dating)\b/i,
    /\b(new study|study finds|research finds|researchers found|linked to|associated with|predicts? a|predictors? of|survey finds|poll finds)\b/i,
    /\b(survey|poll|questionnaire|clinical trial|case-control study|cohort study)\b/i,
    /\b(symptoms|treatment|diagnosis|clinical trial|patients?)\b/i,
    /\b(personality test|what your .* says about you|daily horoscope)\b/i,
  ];
  const positives = positive.reduce((sum, re) => sum + (text.match(re) || []).length, 0);
  const negatives = negative.reduce((sum, re) => sum + (text.match(re) || []).length, 0);
  const titlePenalty = lowFitTitle.reduce((sum, re) => sum + (re.test(titleText) ? 1 : 0), 0);
  const opening = excerpt.split(/\n{2,}/).slice(0, 5).join(" ").toLowerCase();
  const studySignals = [
    /\b(according to a new study|a new study|the study found|researchers found|researchers reported)\b/g,
    /\b(participants|respondents|survey data|survey of (?:adults|people|participants)|sample of \d+|published in the journal)\b/g,
    /\b(the researchers|the study suggests|the findings show|the findings suggest|data from \d+)\b/g,
    /\b(odds ratio|statistically significant|correlation coefficient|p-value|regression analysis)\b/g,
  ].reduce((sum, re) => sum + (opening.match(re) || []).length, 0);
  const argumentSignals = [
    /\b(the central argument|this suggests that|the broader implication|one explanation|the problem with this view|the assumption that|in this sense)\b/g,
    /\b(however|nevertheless|yet|by contrast|on the other hand|this distinction|the paradox)\b/g,
    /\b(we must distinguish|it is tempting to|a more useful way|the question is not|this raises the question)\b/g,
  ].reduce((sum, re) => sum + (opening.match(re) || []).length, 0);
  const empiricalNewsLead =
    /\b(a survey of|surveyed \d+|researchers surveyed|a study of \d+|the study included|participants were asked|respondents were asked|according to the study|the findings were published)\b/i.test(opening);
  const studyPenalty = studySignals >= 2 && argumentSignals < 3 ? 42 : 0;
  const empiricalNewsPenalty = empiricalNewsLead && argumentSignals < 3 ? 38 : 0;
  const personalAdvicePenalty = /\b(you can|try these|start by|your relationship|your partner|your daily routine)\b/i.test(opening) ? 12 : 0;
  const argumentDensity = [
    /\b(however|nevertheless|yet|although|whereas|by contrast|on the other hand)\b/gi,
    /\b(the argument|the assumption|the paradox|the implication|this distinction|a competing explanation|the problem with this view)\b/gi,
    /\b(we should distinguish|it is tempting to|this raises the question|the question is not|in this sense|therefore)\b/gi,
  ].reduce((sum, pattern) => sum + (excerpt.match(pattern) || []).length, 0);
  const weakArgumentPenalty = argumentDensity < 3 ? 12 : 0;
  const eventReportTitlePenalty = /\b(week|today|latest|photos of|came for|plans to|seeks|airport|controversy|announces|what happened|saved for sunday|year in review|honor .{0,30} name)\b/i.test(title) ? 18 : 0;
  const newsLeadPenalty = /^(?:on (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|\w+ \d{1,2})|this week|in a move|the announcement|the latest)\b/i.test(opening) ? 10 : 0;
  return positives - negatives * 4 - titlePenalty * 15 - studyPenalty - empiricalNewsPenalty - personalAdvicePenalty - weakArgumentPenalty - eventReportTitlePenalty - newsLeadPenalty;
}

function inferEssayCategory(title: string, excerpt: string): FeedEssay["category"] {
  const titleText = title.toLowerCase();
  const bodyText = excerpt.toLowerCase();
  if (/\b(artist|painter|sculptor|composer|musician|poet|novelist|literary|painting|artwork|aesthetic|creative work|music)\b/i.test(titleText)) return "Literature & History";
  if (/\b(philosoph|ethic|morality|moral|consciousness|free will|epistemolog|metaphysic|ibn .?arabi|arabi)\b/i.test(titleText)) return "Philosophy & Ethics";
  if (/\b(econom|inflation|trade|capitalism|inequalit|public policy|government|democra|geopolit|taxation|welfare)\b/i.test(titleText)) return "Economics & Policy";
  if (/\b(physics|quantum|biology|genetic|evolution|climate|artificial intelligence|algorithm|neurosci|space|mathemat|energy|ecolog|astronom|computer science)\b/i.test(titleText)) return "Science & Tech";

  const rules: Array<[FeedEssay["category"], RegExp]> = [
    ["Philosophy & Ethics", /\b(philosoph|ethic|morality|moral|consciousness|meaning of life|free will|justice|virtue|existential|aesthetic|epistemolog|metaphysic)\b/gi],
    ["Economics & Policy", /\b(econom|inflation|trade|market|capitalism|inequalit|policy|politic|government|democra|geopolit|labou?r|welfare|taxation|public finance|fiscal|monetary)\b/gi],
    ["Science & Tech", /\b(scien|physics|quantum|biology|genetic|evolution|climate|technology|artificial intelligence|algorithm|neurosci|space|medicine|mathemat|energy|ecolog|astronom|comput|robot)\b/gi],
    ["Sociology & Culture", /\b(societ|culture|cultural|identity|gender|race|family|education|psycholog|behavio[u]?r|social media|community|religion|anthropolog|migration|class|inequalit)\b/gi],
    ["Literature & History", /\b(history|historical|literature|novel|poet|writer|author|essayist|artwork|museum|civilisation|civilization|medieval|ancient|colonial|archive|music|musician|composer|painting|fiction|poetry|theatre|theater)\b/gi],
  ];
  const scores = rules.map(([category, pattern]) => {
    const titleHits = (titleText.match(new RegExp(pattern.source, "gi")) || []).length;
    const bodyHits = (bodyText.match(new RegExp(pattern.source, "gi")) || []).length;
    return { category, score: titleHits * 5 + Math.min(bodyHits, 8) };
  });
  scores.sort((left, right) => right.score - left.score);
  return scores[0]?.score > 0 ? scores[0].category : "Sociology & Culture";
}
function parseFeedItems(xml: string, sourceName: string): FeedEssay[] {
  const items: FeedEssay[] = [];
  const blocks = xml.match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) || [];

  for (const block of blocks.slice(0, 18)) {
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
    const imageCandidate =
      block.match(/<media:content[^>]+url=["']([^"']+)["']/i)?.[1] ||
      block.match(/<enclosure[^>]+url=["']([^"']+)["']/i)?.[1] ||
      block.match(/<img[^>]+src=["']([^"']+)["']/i)?.[1] || "";
    const imageUrl = imageCandidate.startsWith("https://") ? decodeEntities(imageCandidate) : undefined;

    // Feed descriptions often append publisher navigation or newsletter text.
    // Do not discard a potentially useful essay because its short RSS excerpt
    // contains a promotional phrase; the full-article cleaner handles boilerplate.
    if (!title || BANNED_TITLE_RE.test(title) || /\/videos?\//i.test(url)) continue;

    const wordCount = excerpt.split(/\s+/).filter(Boolean).length;
    const id = essayFingerprint({ title, source: sourceName, url });

    items.push({
      id,
      title,
      source: sourceName,
      category: inferEssayCategory(title, excerpt),
      url,
      imageUrl,
      excerpt,
      wordCount,
      publishedAt: dateMatch?.[2] ? stripHtml(dateMatch[2]) : undefined,
      fetchedAt: new Date().toISOString(),
    });
  }
  return items;
}

interface FeedFetchResult {
  source: string;
  feedUrl: string;
  items: FeedEssay[];
  status: number | "error";
  error?: string;
}

async function fetchSingleFeed(url: string, sourceName: string): Promise<FeedFetchResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "CAT-AI-Lab-VARC-Reader/1.0" },
      cache: "no-store",
      redirect: "manual",
    });
    if (!res.ok) {
      return { source: sourceName, feedUrl: url, items: [], status: res.status, error: `HTTP ${res.status}` };
    }
    const xml = await res.text();
    const items = parseFeedItems(xml, sourceName);
    return { source: sourceName, feedUrl: url, items, status: res.status };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { source: sourceName, feedUrl: url, items: [], status: "error", error: message };
  } finally {
    clearTimeout(timer);
  }
}


function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .match(/[^.!?]+[.!?]["”']?(?=\s|$)/g)?.map((s) => s.trim()).filter(Boolean) || [];
}

function condenseToCatPassage(rawText: string): string | null {
  const cleaned = stripLeadingBoilerplate(cleanEssayWords(rawText));
  let paragraphs = cleaned
    .split(/\n\n+/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length >= 40 && !PROMO_PARA_RE.test(paragraph));

  if (paragraphs.length < 3) {
    const sourceText = paragraphs.join(" ").replace(/\s+/g, " ").trim();
    // Intl.Segmenter preserves the publisher's sentence text while handling
    // abbreviations and quoted punctuation more reliably than a regex split.
    const sentences = Array.from(
      new Intl.Segmenter("en", { granularity: "sentence" }).segment(sourceText)
    ).map((part) => part.segment.trim()).filter(Boolean);
    const reconstructed = sentences.join(" ").replace(/\s+/g, " ").trim();
    const sourceWithoutWhitespace = sourceText.replace(/\s+/g, "");
    const reconstructedWithoutWhitespace = sentences.join("").replace(/\s+/g, "");

    // Segmenter may attach boundary whitespace differently around publisher
    // punctuation. Compare the complete character stream ignoring whitespace,
    // so a harmless spacing difference cannot reject an otherwise full article.
    if (sentences.length >= 8 && reconstructedWithoutWhitespace === sourceWithoutWhitespace) {
      const chunkSize = Math.ceil(sentences.length / 3);
      const reflowed: string[] = [];
      for (let index = 0; index < sentences.length; index += chunkSize) {
        reflowed.push(sentences.slice(index, index + chunkSize).join(" "));
      }
      paragraphs = reflowed;
    }
  }

  const complete = paragraphs.join("\n\n").trim();
  if (!complete || paragraphs.length < 3 || !/[.!?][”’"']?$/.test(complete)) return null;
  return complete;
}

async function fetchSitemapText(url: string, timeoutMs = 7000): Promise<string> {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    return "";
  }
  const host = parsedUrl.hostname.toLowerCase();
  const allowed = ALLOWED_ARTICLE_HOSTS.some((domain) => host === domain || host.endsWith("." + domain));
  if ((parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") || !allowed ||
      parsedUrl.username || parsedUrl.password) return "";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(parsedUrl.toString(), {
      signal: controller.signal,
      redirect: "manual",
      headers: { "User-Agent": "Mozilla/5.0 (compatible; CAT-AI-Lab-Discovery/1.0)", Accept: "application/xml,text/xml,text/plain,*/*" },
      cache: "no-store",
    });
    return response.ok ? await response.text() : "";
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
  }
}

const VARC_LEDGER_NAMESPACE = getVarcRedisNamespace(process.env.VERCEL_ENV);
const REDIS_VARC_ARTICLE_SET = `cat_ai_lab:varc_served_article_ids_v1${VARC_LEDGER_NAMESPACE}`;
const REDIS_VARC_ARTICLE_HASH = `cat_ai_lab:varc_served_articles_v1${VARC_LEDGER_NAMESPACE}`;

function getVarcRedisConfig(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "";
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "";
  return url && token ? { url: url.replace(/\/$/, ""), token } : null;
}

async function redisCommand(command: unknown[]): Promise<unknown> {
  const redis = getVarcRedisConfig();
  if (!redis) return null;
  const response = await fetch(redis.url, {
    method: "POST",
    headers: { Authorization: "Bearer " + redis.token, "Content-Type": "application/json" },
    body: JSON.stringify(command),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error("VARC article ledger Redis request failed: " + response.status);
  const payload = await response.json();
  if (payload?.error) throw new Error(String(payload.error));
  return payload?.result ?? null;
}

async function getPersistentlyServedIds(ids: string[]): Promise<Set<string>> {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (!unique.length) return new Set();
  if (!getVarcRedisConfig()) throw new Error("The persistent VARC duplicate ledger is unavailable; feed generation was stopped to prevent repeats.");
  try {
    // Read each record's servedAt timestamp rather than the legacy permanent
    // SET membership. The SET remains intact for backwards compatibility, but
    // it must not hide articles forever after the 48-hour rotation window.
    const records = await redisCommand(["HMGET", REDIS_VARC_ARTICLE_HASH, ...unique]);
    if (!Array.isArray(records)) return new Set();
    return getRecentlyServedIds(unique, records);
  } catch (error) {
    console.error("VARC persistent duplicate lookup failed:", String(error));
    throw new Error("The persistent VARC duplicate ledger could not be checked safely; feed generation was stopped to prevent repeats.");
  }
}

async function persistServedArticles(items: FeedEssay[]): Promise<void> {
  if (!items.length) return;
  if (!getVarcRedisConfig()) throw new Error("The persistent VARC duplicate ledger is unavailable; the batch cannot be safely marked as served.");
  const records = items.map((item) => ({
    id: essayFingerprint(item),
    title: item.title,
    source: item.source,
    url: item.url,
    category: item.category,
    wordCount: item.wordCount,
    servedAt: new Date().toISOString(),
  }));
  try {
    await redisCommand(["SADD", REDIS_VARC_ARTICLE_SET, ...records.map((record) => record.id)]);
    const hashArgs = records.flatMap((record) => [record.id, JSON.stringify(record)]);
    await redisCommand(["HSET", REDIS_VARC_ARTICLE_HASH, ...hashArgs]);
  } catch (error) {
    console.error("VARC persistent article save failed:", String(error));
    throw new Error("The persistent VARC duplicate ledger could not save this batch; the batch was not confirmed as served.");
  }
}

function sitemapLocs(xml: string): string[] {
  return Array.from(xml.matchAll(/<loc[^>]*>([\s\S]*?)<\/loc>/gi))
    .map((match) => decodeEntities(match[1].trim()).trim())
    .filter((url) => /^https?:\/\//i.test(url));
}

async function discoverSitemapCandidates(source: { name: string; feeds: string[] }, seenIds: Set<string>): Promise<FeedEssay[]> {
  let origin = "";
  try { origin = new URL(source.feeds[0]).origin; } catch { return []; }

  const robots = await fetchSitemapText(origin + "/robots.txt", 5000);
  const declaredMaps = Array.from(robots.matchAll(/^\s*Sitemap:\s*(https?:\/\/\S+)/gim)).map((match) => match[1]);
  const sitemapUrls = Array.from(new Set([...declaredMaps, origin + "/sitemap_index.xml", origin + "/sitemap.xml"])).slice(0, 3);
  const sitemapResponses = await Promise.all(sitemapUrls.map((url) => fetchSitemapText(url)));
  const articleUrls: string[] = [];

  for (const xml of sitemapResponses) {
    if (!xml) continue;
    const locs = sitemapLocs(xml);
    if (/<sitemapindex\b/i.test(xml)) {
      const startIndex = seenIds.size % Math.max(1, locs.length);
      const selectedMaps = Array.from({ length: Math.min(2, locs.length) }, (_, index) => locs[(startIndex + index) % locs.length]);
      const children = await Promise.all(selectedMaps.map((url) => fetchSitemapText(url, 6000)));
      articleUrls.push(...children.flatMap(sitemapLocs));
    } else {
      articleUrls.push(...locs);
    }
  }

  const excludedPath = /\/(tag|category|author|authors|search|page|feed|wp-json|wp-content|wp-admin|about|contact|privacy|terms|subscribe|newsletter|events?|podcasts?|videos?|topics?)\//i;
  const cleanUrls = Array.from(new Set(articleUrls)).filter((url) => {
    try {
      const parsed = new URL(url);
      return parsed.origin === origin && !excludedPath.test(parsed.pathname) &&
        !/\.(?:xml|jpg|jpeg|png|gif|webp|pdf|mp4|mp3)$/i.test(parsed.pathname);
    } catch {
      return false;
    }
  });
  if (!cleanUrls.length) return [];

  const startIndex = seenIds.size % cleanUrls.length;
  const selectedUrls = Array.from({ length: Math.min(5, cleanUrls.length) }, (_, index) => cleanUrls[(startIndex + index) % cleanUrls.length]);
  const candidates = await Promise.all(selectedUrls.map(async (url): Promise<FeedEssay | null> => {
    const html = await fetchSitemapText(url, 6500);
    if (!html) return null;

    const metaTags = Array.from(html.matchAll(/<meta\b[^>]*>/gi)).map((match) => match[0]);
    const meta = (wanted: string) => {
      for (const tag of metaTags) {
        const key = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase();
        const value = tag.match(/\bcontent\s*=\s*["']([^"']+)["']/i)?.[1];
        if (key === wanted.toLowerCase() && value) return cleanEssayWords(stripHtml(value));
      }
      return "";
    };

    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = meta("og:title") || cleanEssayWords(stripHtml(titleMatch?.[1] || ""));
    if (!title || BANNED_TITLE_RE.test(title)) return null;
    const excerpt = meta("description") || meta("og:description");
    const imageCandidate = meta("og:image") || meta("twitter:image");
    const imageUrl = imageCandidate.startsWith("https://") ? imageCandidate : undefined;
    const id = essayFingerprint({ title, source: source.name, url });
    if (seenIds.has(id)) return null;

    return {
      id,
      title,
      source: source.name,
      category: inferEssayCategory(title, excerpt),
      url,
      imageUrl,
      excerpt,
      wordCount: excerpt.split(/\s+/).filter(Boolean).length,
      publishedAt: meta("article:published_time") || undefined,
      fetchedAt: new Date().toISOString(),
    };
  }));

  return candidates.filter((item): item is FeedEssay => Boolean(item));
}


/**
 * Resolve the article's own hero image from its canonical page.
 * Prefer publisher Open Graph metadata over RSS media thumbnails, which
 * frequently point to logos, author portraits, or tiny feed crops.
 */
// Fetch publisher-owned article imagery for both the queue card and full reading view.
async function fetchArticleMedia(articleUrl: string): Promise<{ hero?: string; images: Array<{ url: string; alt?: string; caption?: string }> }> {
  const html = await fetchSitemapText(articleUrl, 6500);
  if (!html) return { images: [] };
  const tags = Array.from(html.matchAll(/<meta\b[^>]*>/gi)).map((match) => match[0]);
  const readMeta = (key: string) => {
    for (const tag of tags) {
      const name = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase();
      const content = tag.match(/\bcontent\s*=\s*["']([^"']+)["']/i)?.[1];
      if (name === key && content) return decodeEntities(content.trim());
    }
    return "";
  };
  const structuredImages: string[] = [];
  const scriptBlocks = Array.from(html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi));
  for (const block of scriptBlocks) {
    const openingTag = block[0].slice(0, block[0].indexOf(">") + 1);
    if (!/application\/ld\+json/i.test(openingTag)) continue;
    try {
      const parsed = JSON.parse(block[1].replace(/^<!--|-->$/g, "").trim());
      const collect = (value: unknown) => {
        if (!value || typeof value !== "object") return;
        if (Array.isArray(value)) { value.forEach(collect); return; }
        const record = value as Record<string, unknown>;
        const image = record.image;
        if (typeof image === "string") structuredImages.push(image);
        else if (Array.isArray(image)) image.forEach((entry) => {
          if (typeof entry === "string") structuredImages.push(entry);
          else if (entry && typeof entry === "object" && typeof (entry as Record<string, unknown>).url === "string") structuredImages.push(String((entry as Record<string, unknown>).url));
        });
        else if (image && typeof image === "object" && typeof (image as Record<string, unknown>).url === "string") structuredImages.push(String((image as Record<string, unknown>).url));
        if (record["@graph"]) collect(record["@graph"]);
      };
      collect(parsed);
    } catch {
      // Ignore invalid JSON-LD blocks.
    }
  }
  const articleMarkup =
    html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1] ||
    html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] || "";
  const images: Array<{ url: string; alt?: string; caption?: string }> = [];
  const seenImageUrls = new Set<string>();
  const addImage = (rawUrl: string, alt = "", caption = "", width = 0) => {
    try {
      const parsed = new URL(decodeEntities(rawUrl), articleUrl);
      if (parsed.protocol !== "https:" || seenImageUrls.has(parsed.toString())) return;
      if (width > 0 && width < 500) return;
      if (/\b(?:logo|avatar|favicon|sprite|icon|author|profile|tracking|pixel)\b/i.test(parsed.pathname)) return;
      if (/\b(?:logo|avatar|profile photo|author photo|site icon)\b/i.test(alt)) return;
      seenImageUrls.add(parsed.toString());
      images.push({ url: parsed.toString(), alt: alt.trim(), caption: caption.trim() });
    } catch {
      // Ignore invalid or non-web image URLs.
    }
  };
  for (const figure of articleMarkup.matchAll(/<figure\b[^>]*>([\s\S]*?)<\/figure>/gi)) {
    const markup = figure[1];
    const img = markup.match(/<img\b[^>]*>/i)?.[0];
    if (!img) continue;
    const attr = (name: string) => { const found = Array.from(img.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)).find((entry) => entry[1].toLowerCase() === name); return found?.[2] || found?.[3] || ""; };
    const rawSrc = attr("src") || attr("data-src") || attr("data-original") || attr("data-lazy-src");
    const srcset = attr("srcset") || attr("data-srcset");
    const bestSrc = rawSrc || srcset.split(",").map((part) => part.trim().split(/\s+/)[0]).filter(Boolean).pop() || "";
    const caption = stripHtml(markup.match(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i)?.[1] || "");
    addImage(bestSrc, attr("alt"), caption, Number(attr("width")) || 0);
    if (images.length >= 5) break;
  }
  if (images.length < 3) {
    for (const match of articleMarkup.matchAll(/<img\b[^>]*>/gi)) {
      const img = match[0];
    const attr = (name: string) => { const found = Array.from(img.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)).find((entry) => entry[1].toLowerCase() === name); return found?.[2] || found?.[3] || ""; };
      const rawSrc = attr("src") || attr("data-src") || attr("data-original") || attr("data-lazy-src");
      const srcset = attr("srcset") || attr("data-srcset");
      const bestSrc = rawSrc || srcset.split(",").map((part) => part.trim().split(/\s+/)[0]).filter(Boolean).pop() || "";
      addImage(bestSrc, attr("alt"), "", Number(attr("width")) || 0);
      if (images.length >= 5) break;
    }
  }
  const width = Number(readMeta("og:image:width") || readMeta("twitter:image:width") || 0);
  const candidates = [
    readMeta("og:image"),
    readMeta("twitter:image"),
    readMeta("og:image:url"),
    ...structuredImages,
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      const image = new URL(candidate, articleUrl);
      if (image.protocol !== "https:") continue;
      if (/\b(?:logo|avatar|favicon|sprite|icon|author|profile)\b/i.test(image.pathname)) continue;
      if (width > 0 && width < 600) continue;
      return { hero: image.toString(), images };
    } catch {
      // Ignore malformed publisher metadata and try the next candidate.
    }
  }
  return { images };
}

export async function POST(req: Request) {
  try {
    const declaredLength = Number(req.headers.get("content-length") || 0);
    if (declaredLength > 100_000) {
      return NextResponse.json({ error: "VARC feed request is too large." }, { status: 413 });
    }
    const rawBody = await req.text();
    if (rawBody.length > 100_000) {
      return NextResponse.json({ error: "VARC feed request is too large." }, { status: 413 });
    }
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = rawBody.trim() ? JSON.parse(rawBody) : {};
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Expected an object.");
      body = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: "Invalid VARC feed JSON request body." }, { status: 400 });
    }
    // Client exclusions represent this user's completed/read/currently queued
    // essays. Bound their size and reject malformed values before discovery.
    if (body.seenIds !== undefined && (
      !Array.isArray(body.seenIds) ||
      body.seenIds.length > 2000 ||
      body.seenIds.some((id) => typeof id !== "string" || !id.trim() || id.length > 200)
    )) {
      return NextResponse.json({ error: "seenIds must contain at most 2,000 valid essay IDs." }, { status: 400 });
    }
    if (body.count !== undefined && (
      typeof body.count !== "number" || !Number.isFinite(body.count) || body.count < 6 || body.count > 8
    )) {
      return NextResponse.json({ error: "Feed count must be between 6 and 8." }, { status: 400 });
    }
    const clientSeenIds = new Set<string>((body.seenIds as string[] | undefined) || []);
    const seenIds = new Set<string>(clientSeenIds);
    const count = body.count === undefined ? 6 : body.count as number;

    const activeSources = VARC_SOURCES_20.filter((s) => !s.paywalled);
    const feedResults = await Promise.all(
      activeSources.map(async (src) => {
        const perFeed = await Promise.all(
          src.feeds.map((feedUrl) => fetchSingleFeed(feedUrl, src.name))
        );
        const seenUrls = new Set<string>();
        const items = perFeed.flatMap((result) => result.items).filter((item) => {
          const key = item.url.trim().toLowerCase();
          if (!key || seenUrls.has(key)) return false;
          seenUrls.add(key);
          return true;
        });
        return { source: src.name, items, feeds: perFeed.map(({ feedUrl, status, error, items: feedItems }) => ({
          feedUrl, status, error, itemCount: feedItems.length,
        })) };
      })
    );
    // RSS is the fast discovery layer. Supplement it with rotating sitemap/archive
    // discovery so older articles remain reachable after recent RSS entries are seen.
    // Always rotate archive discovery across publications. A source can have
    // six unseen RSS entries that all fail full-text extraction, so RSS count
    // alone is not evidence that the candidate pool is healthy.
    const archiveSources = activeSources;
    const archiveStart = seenIds.size % Math.max(1, archiveSources.length);
    const rotatingArchiveSources = Array.from(
      { length: Math.min(8, archiveSources.length) },
      (_, index) => archiveSources[(archiveStart + index) % archiveSources.length]
    );
    const archiveResults = await Promise.all(rotatingArchiveSources.map(async (source) => ({
      source: source.name,
      items: await discoverSitemapCandidates(source, seenIds),
    })));
    for (const archive of archiveResults) {
      const target = feedResults.find((result) => result.source === archive.source);
      if (!target || !archive.items.length) continue;
      const known = new Set(target.items.map((item) => item.url.toLowerCase()));
      target.items.push(...archive.items.filter((item) => !known.has(item.url.toLowerCase())));
    }

    const sourceFeedStats = feedResults.map(({ source, items, feeds }) => ({
      source, candidateCount: items.length, feeds,
    }));

    const flatItems = feedResults.flatMap((result) => result.items);
    const persistentIds = await getPersistentlyServedIds(flatItems.map((item) => essayFingerprint(item)));
    for (const id of persistentIds) seenIds.add(id);
    const bySource = new Map<string, FeedEssay[]>();
    for (const it of flatItems) {
      const k = it.source.trim().toLowerCase();
      const arr = bySource.get(k) || [];
      arr.push(it);
      bySource.set(k, arr);
    }
    const roundRobin: FeedEssay[] = [];
    let added = true;
    while (added && roundRobin.length < count * 30) {
      added = false;
      for (const [, arr] of bySource) {
        const next = arr.shift();
        if (next) {
          roundRobin.push(next);
          added = true;
        }
      }
    }
    const relevanceRanked = [...roundRobin].sort((left, right) => scoreCatRelevance(right.title, right.excerpt) - scoreCatRelevance(left.title, left.excerpt));
    // Search the full discovered pool when necessary; the previous 20-per-slot
    // cap could stop before usable articles later in the ranked source rotation.
    const candidates = pickMixedUnseenEssays(relevanceRanked, seenIds, count * 40);
    // First prefer articles not served anywhere in the last 48 hours. If that
    // shared rotation pool cannot supply six complete essays, fall back to
    // publisher-verified articles that this user has not read or queued.
    // This preserves personal deduplication without allowing other refreshes
    // or users to exhaust the feed for everyone.
    const primaryIds = new Set(candidates.map((item) => essayFingerprint(item)));
    const fallbackCandidates = pickMixedUnseenEssays(relevanceRanked, clientSeenIds, count * 40)
      .filter((item) => !primaryIds.has(essayFingerprint(item)));
    const candidatePool = [...candidates, ...fallbackCandidates];

    const enriched: FeedEssay[] = [];
    const usedSources = new Set<string>();
    const diagnostics: Array<{ source: string; title: string; status: string; detail?: string }> = [];

    // Inspect a wider candidate pool without opening every publisher request
    // at once. A 24-article wave is processed at a time, and later waves are
    // skipped as soon as six distinct, verified publications are available.
    const candidateWindow = candidatePool.slice(0, Math.min(candidatePool.length, count * 32));
    const candidateBatches = Array.from({ length: Math.ceil(candidateWindow.length / 24) }, (_, index) =>
      candidateWindow.slice(index * 24, (index + 1) * 24)
    );

    for (const batch of candidateBatches) {
      const checked = await Promise.all(batch.map(async (item) => {
        const fetchedText = await fetchFullArticleText(item.url);
        // The Marginalian publishes its essay in RSS content:encoded. Its
        // rendered page may expose only a partial body, so prefer the fuller
        // publisher feed body after removing the newsletter/donation footer.
        const marginalianFeedText = item.source === "The Marginalian"
          ? cleanMarginalianFeedBody(item.excerpt)
          : "";
        const rawText = marginalianFeedText.split(/\s+/).filter(Boolean).length > fetchedText.split(/\s+/).filter(Boolean).length
          ? marginalianFeedText
          : fetchedText;
        if (isStudyNewsBrief(item.title, rawText)) {
          return { item, passage: null as string | null, reason: "Study-news report format is not suitable for CAT RC argument practice" };
        }
        const relevanceScore = scoreCatRelevance(item.title, rawText);
        if (relevanceScore < -20) {
          return { item, passage: null as string | null, reason: "Low CAT-RC relevance after full-article review (score " + relevanceScore + ")" };
        }
        const sourceWords = rawText.trim().split(/\s+/).filter(Boolean).length;
        const passage = condenseToCatPassage(rawText);
        if (!passage) {
          return { item, passage: null as string | null, reason: rawText ? "Full article extraction did not yield a complete, coherent article body (" + sourceWords + " words)" : "Full article could not be extracted; RSS metadata is not accepted as article text" };
        }
        const contextIssue = getRcPassageOpeningIssue(passage);
        if (contextIssue) return { item, passage: null as string | null, reason: contextIssue };
        // An essay is feed-eligible only when the same selector used by RC
        // generation can validate its real opening and complete source text.
        // Do not impose a word ceiling: preserve the publisher's full argument.
        const rcPassage = selectRcSourcePassage(passage, 250);
        if (!rcPassage) {
          return {
            item,
            passage: null as string | null,
            reason: "Publisher article does not contain a standalone, contiguous source passage of at least 250 words from its opening",
          };
        }
        const actualWords = passage.trim().split(/\s+/).filter(Boolean).length;
        const quality = verifyCatEssay({
          id: item.id, title: item.title, source: item.source, url: item.url,
          category: item.category, excerpt: passage, provenance: "publisher_article",
        });
        if (!quality.passed || actualWords !== quality.wordCount) {
          return { item, passage: null as string | null, reason: quality.reasons.join("; ") || "Word-count verification mismatch" };
        }
        const articleMedia = await fetchArticleMedia(item.url);
        return {
          item: { ...item, imageUrl: articleMedia.hero, articleImages: articleMedia.images, category: inferEssayCategory(item.title, passage) },
          passage, reason: "",
        };
      }));

      for (const result of checked) {
        const srcKey = result.item.source.trim().toLowerCase();
        if (!result.passage) {
          diagnostics.push({ source: result.item.source, title: result.item.title, status: "rejected", detail: result.reason });
          continue;
        }
        if (usedSources.has(srcKey)) {
          diagnostics.push({ source: result.item.source, title: result.item.title, status: "rejected", detail: "Another essay from this publication is already in this batch" });
          continue;
        }
        const actualWords = result.passage.trim().split(/\s+/).filter(Boolean).length;
        usedSources.add(srcKey);
        enriched.push({
          ...result.item, excerpt: result.passage, content: result.passage,
          wordCount: actualWords, provenance: "publisher_article",
        });
        diagnostics.push({ source: result.item.source, title: result.item.title, status: "accepted", detail: actualWords + " words" });
        if (enriched.length >= count) break;
      }
      if (enriched.length >= count) break;
    }

    await persistServedArticles(enriched);
    const sourceStats = activeSources.map((source) => {
      const sourceCandidates = flatItems.filter((item) => item.source === source.name);
      const sourceChecks = diagnostics.filter((item) => item.source === source.name);
      return {
        source: source.name,
        discovered: sourceCandidates.length,
        accepted: sourceChecks.filter((item) => item.status === "accepted").length,
        rejected: sourceChecks.filter((item) => item.status === "rejected").length,
        rejectionReasons: Array.from(new Set(sourceChecks.filter((item) => item.status === "rejected").map((item) => item.detail || "Not eligible"))).slice(0, 2),
      };
    }).filter((item) => item.discovered > 0 || item.accepted > 0 || item.rejected > 0);
    return NextResponse.json({
      essays: enriched,
      sourcesUsed: enriched.map((s) => s.source),
      requestedCount: count,
      returnedCount: enriched.length,
      shortfall: Math.max(0, count - enriched.length),
      diagnostics,
      sourceFeedStats,
      sourceStats,
      persistentDuplicateCount: persistentIds.size,
      persistentLedgerEnabled: Boolean(getVarcRedisConfig()),
      windowHours: 48,
    });
  } catch (err) {
    return NextResponse.json(
      { error: "Failed to load the VARC editorial feed", details: String(err) },
      { status: 500 }
    );
  }
}
