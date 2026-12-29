import { NextResponse } from "next/server";
import { VARC_SOURCES_20, essayFingerprint, pickMixedUnseenEssays } from "@/lib/varcSources";
import { verifyCatEssay } from "@/lib/catEssayVerifier";

export const maxDuration = 60;

interface FeedEssay {
  id: string;
  title: string;
  source: string;
  category: string;
  url: string;
  excerpt: string;
  content?: string;
  wordCount: number;
  publishedAt?: string;
  fetchedAt?: string;
}

const BANNED_TITLE_RE =
  /(most popular|top \d+|best of|roundup|digest|newsletter|stories of \d{4}|q&a|live updates|puzzle|quiz|riddle|crossword|brainteaser|aeon video|watch on aeon|^\s*\d+\s+|^how to\b|\bfield guide\b|\bself[- ]help\b|\brelationship advice\b|\btips for\b)/i;

const PROMO_PARA_RE =
  /(enjoying this article|consider supporting|consider aiding its sustenance|one-time or loyal donation|reader patronage|partial to bitcoin|every wednesday,? i dive into|timeless oasis of sanity|uplift the heart|vivify the mind|salve spirit|support its sustenance|support this publication|become a patron|by subscribing|purchasing a subscription|sign up for|newsletter|all rights reserved|cookie policy|privacy policy|editorially independent publication|simons foundation|read later icon|prioritize .* in your search|search and ai results|the post .* appeared first on .*|read more:.*|related articles|one of .* best inventions|read our other picks|we.ve pulled together \d+|best inventions of \d{4}|you may also like|you might also like|recommended reading|recommended articles|read next|more from aeon|more from psyche|more from this publication|discover more stories|keep reading|©\s*aeon media group|aeon media group ltd)/i;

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

async function fetchFullArticleText(url: string): Promise<string> {
  if (!url || !/^https?:\/\//i.test(url)) return "";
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
          p.trim().length > 0 &&
          !PROMO_PARA_RE.test(p) &&
          !/^(?:©|copyright|privacy policy|terms of use|subscribe|sign up|related articles|you may also like)\b/i.test(p)
        );

    const articleMatch =
      html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i) ||
      html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
    const articleParagraphs = articleMatch ? extractParagraphs(articleMatch[1]) : [];
    const pageParagraphs = extractParagraphs(html);

    const countWords = (value: string) => value.split(/\s+/).filter(Boolean).length;
    const articleText = articleParagraphs.join("\n\n").trim();
    const pageText = pageParagraphs.join("\n\n").trim();

    // Prefer the semantic article container when it contains a substantial
    // passage. Some publishers wrap only a teaser in <article> while the
    // actual editorial paragraphs live in <main> or elsewhere on the page.
    // The page-wide fallback has navigation, forms and promo modules removed
    // and still passes the same strict CAT passage verifier downstream.
    let bestText = articleMatch && countWords(articleText) >= 800
      ? articleText
      : pageText.length > articleText.length ? pageText : articleText;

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
    if (jsonLdWords >= 800 && jsonLdWords > renderedWords * 0.72) {
      bestText = jsonLdText;
    } else if (renderedWords < 800 && jsonLdWords > renderedWords) {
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
type AiFeedAssessment = { suitable: boolean; category: string; reason: string };

const AI_FEED_CATEGORIES = [
  "Philosophy & Ethics",
  "Economics & Policy",
  "Science & Tech",
  "Sociology & Culture",
  "Literature & History",
];

function parseAiFeedAssessment(raw: string): AiFeedAssessment | null {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(raw.slice(start, end + 1));
    if (typeof parsed?.suitable !== "boolean") return null;
    const category = String(parsed.category || "").trim();
    return {
      suitable: parsed.suitable,
      category: AI_FEED_CATEGORIES.includes(category) ? category : "",
      reason: String(parsed.reason || "").trim().slice(0, 240),
    };
  } catch {
    return null;
  }
}

async function assessFeedEssayWithAI(
  title: string,
  source: string,
  completeArticle: string
): Promise<AiFeedAssessment | null> {
  const prompt = [
    "Assess whether this COMPLETE article is suitable for difficult CAT Reading Comprehension practice.",
    "Do not rewrite, summarize, shorten, or alter the article. Judge its actual argument, reasoning, conceptual depth, evidence, counterarguments and conclusion.",
    "Reject short study-news reports, listicles, how-to guides, promotional copy, simple announcements and pieces without a sustained argument.",
    "A suitable article may come from any academic/editorial subject; do not prefer one category.",
    "Choose exactly one category from: " + AI_FEED_CATEGORIES.join(", ") + ".",
    'Return only JSON: {"suitable":true,"category":"one exact category","reason":"one concise reason"}',
    "Title: " + title,
    "Publication: " + source,
    "COMPLETE ARTICLE:",
    completeArticle,
  ].join("\n");

  const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY || "";
  if (geminiKey) {
    try {
      const response = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=" + encodeURIComponent(geminiKey),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.1, responseMimeType: "application/json", maxOutputTokens: 512 },
          }),
          signal: AbortSignal.timeout(7000),
        }
      );
      const data = await response.json().catch(() => ({}));
      const raw = String(data?.candidates?.[0]?.content?.parts?.[0]?.text || "");
      if (response.ok && raw) {
        const assessment = parseAiFeedAssessment(raw);
        if (assessment) return assessment;
      }
    } catch (error) {
      console.warn("VARC feed Gemini assessment unavailable:", String(error));
    }
  }

  const groqKey = process.env.GROQ_API_KEY || "";
  if (groqKey) {
    for (const model of ["openai/gpt-oss-20b", "openai/gpt-oss-120b"]) {
      try {
        const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: { Authorization: "Bearer " + groqKey, "Content-Type": "application/json" },
          body: JSON.stringify({
            model,
            messages: [
              { role: "system", content: "Assess only the complete supplied article. Return strict JSON. Never rewrite or invent article content." },
              { role: "user", content: prompt },
            ],
            response_format: { type: "json_object" },
            temperature: 0.1,
            max_tokens: 512,
          }),
          signal: AbortSignal.timeout(7000),
        });
        const data = await response.json().catch(() => ({}));
        const raw = String(data?.choices?.[0]?.message?.content || "");
        if (response.ok && raw) {
          const assessment = parseAiFeedAssessment(raw);
          if (assessment) return assessment;
        }
        if (response.status === 429) break;
      } catch (error) {
        console.warn("VARC feed Groq assessment unavailable:", String(error));
      }
    }
  }
  return null;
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
    .filter((paragraph) => paragraph.length > 0 && !PROMO_PARA_RE.test(paragraph));

  // Reflow publishers' single-block articleBody text into readable paragraphs
  // without changing, shortening, or reordering any sentence.
  if (paragraphs.length === 1) {
    const normalizedParagraph = paragraphs[0].replace(/\s+/g, " ").trim();
    const sentences = splitSentences(paragraphs[0]);
    const reconstructed = sentences.join(" ").replace(/\s+/g, " ").trim();
    // Reflow only when every character-level word sequence is retained.
    // If the sentence parser cannot account for a fragment, keep the original block.
    if (sentences.length >= 8 && reconstructed === normalizedParagraph) {
      const reflowed: string[] = [];
      let buffer: string[] = [];
      let bufferWords = 0;
      for (const sentence of sentences) {
        const sentenceWords = sentence.split(/\s+/).filter(Boolean).length;
        if (buffer.length > 0 && bufferWords + sentenceWords > 125) {
          reflowed.push(buffer.join(" "));
          buffer = [];
          bufferWords = 0;
        }
        buffer.push(sentence);
        bufferWords += sentenceWords;
      }
      if (buffer.length) reflowed.push(buffer.join(" "));
      paragraphs = reflowed;
    }
  }
  const complete = paragraphs.join("\n\n").trim();
  const words = complete.split(/\s+/).filter(Boolean);
  const sentenceCount = splitSentences(complete).length;

  // Keep the whole extracted article. If extraction is too thin or structurally
  // incomplete, reject it rather than inventing text or cutting off its ending.
  if (words.length < 250 || paragraphs.length < 3 || sentenceCount < 8) return null;
  if (!/[.!?][”’"']?$/.test(complete)) return null;
  return complete;
}

async function fetchSitemapText(url: string, timeoutMs = 7000): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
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

const VARC_REDIS_PREFIX = (process.env.VARC_REDIS_PREFIX || "cat_ai_lab").replace(/[^a-zA-Z0-9:_-]/g, "_");
const REDIS_VARC_ARTICLE_SET = `${VARC_REDIS_PREFIX}:varc_served_article_ids_v1`;
const REDIS_VARC_ARTICLE_HASH = `${VARC_REDIS_PREFIX}:varc_served_articles_v1`;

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
  });
  if (!response.ok) throw new Error("VARC article ledger Redis request failed: " + response.status);
  const payload = await response.json();
  if (payload?.error) throw new Error(String(payload.error));
  return payload?.result ?? null;
}

async function getPersistentlyServedIds(ids: string[]): Promise<Set<string> | null> {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (!unique.length || !getVarcRedisConfig()) return new Set();
  try {
    const result = await redisCommand(["SMISMEMBER", REDIS_VARC_ARTICLE_SET, ...unique]);
    if (!Array.isArray(result) || result.length !== unique.length) {
      throw new Error("VARC duplicate ledger returned an invalid membership response");
    }
    return new Set(unique.filter((_, index) => Boolean(result[index])));
  } catch (error) {
    console.error("VARC persistent duplicate lookup failed:", String(error));
    return null;
  }
}

async function persistServedArticles(items: FeedEssay[]): Promise<boolean> {
  if (!items.length || !getVarcRedisConfig()) return true;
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
    return true;
  } catch (error) {
    console.error("VARC persistent article save failed:", String(error));
    return false;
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
    const id = essayFingerprint({ title, source: source.name, url });
    if (seenIds.has(id)) return null;

    return {
      id,
      title,
      source: source.name,
      category: inferEssayCategory(title, excerpt),
      url,
      excerpt,
      wordCount: excerpt.split(/\s+/).filter(Boolean).length,
      publishedAt: meta("article:published_time") || undefined,
      fetchedAt: new Date().toISOString(),
    };
  }));

  return candidates.filter((item): item is FeedEssay => Boolean(item));
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const seenIds = new Set<string>(Array.isArray(body?.seenIds) ? body.seenIds.map(String) : []);
    // CAT AI LAB's VARC feed contract is exactly six essays per batch.
    // If fewer than six eligible, unseen publications pass validation, return an honest shortfall.
    const count = 6;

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
    if (persistentIds === null) {
      return NextResponse.json(
        { error: "VARC duplicate protection is temporarily unavailable. No feed batch was served; please retry." },
        { status: 503, headers: { "Cache-Control": "no-store, max-age=0" } }
      );
    }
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
    const candidates = pickMixedUnseenEssays(relevanceRanked, seenIds, count * 20);

    const enriched: FeedEssay[] = [];
    const usedSources = new Set<string>();
    const diagnostics: Array<{ source: string; title: string; status: string; detail?: string }> = [];

    for (let offset = 0; offset < candidates.length && enriched.length < count; offset += 24) {
      const batch = candidates.slice(offset, offset + 24);
      const checked = await Promise.all(batch.map(async (item) => {
        const fullText = await fetchFullArticleText(item.url);
        // RSS descriptions are discovery metadata, never a substitute for the
        // article itself. Reject failed/blocked extraction instead of presenting
        // a teaser as a complete CAT reading passage.
        if (!fullText.trim()) {
          return { item, passage: null as string | null, reason: "Full article text could not be extracted; RSS excerpt is not accepted as passage text" };
        }
        const rawText = fullText;
        if (isStudyNewsBrief(item.title, rawText)) {
          return { item, passage: null as string | null, reason: "Study-news report format is not suitable for CAT RC argument practice" };
        }
        const relevanceScore = scoreCatRelevance(item.title, rawText);
        if (relevanceScore < 0) {
          return { item, passage: null as string | null, reason: "Low CAT-RC relevance after full-article review (score " + relevanceScore + ")" };
        }
        const sourceWords = rawText.trim().split(/\s+/).filter(Boolean).length;
        const passage = condenseToCatPassage(rawText);
        if (!passage) {
          return { item, passage: null as string | null, reason: "Only " + sourceWords + " extractable source words or the extracted article was structurally incomplete" };
        }
        const actualWords = passage.trim().split(/\s+/).filter(Boolean).length;
        const quality = verifyCatEssay({
          id: item.id,
          title: item.title,
          source: item.source,
          category: item.category,
          excerpt: passage,
        });
        if (!quality.passed || actualWords !== quality.wordCount) {
          return { item, passage: null as string | null, reason: quality.reasons.join("; ") || "Word-count verification mismatch" };
        }
        return {
          item: { ...item, category: inferEssayCategory(item.title, passage) },
          passage,
          reason: "",
        };
      }));

      const reviewable = checked.filter((result) => Boolean(result.passage)).slice(
        0,
        Math.min(8, count - enriched.length + 2)
      );
      const aiReviews = await Promise.all(reviewable.map(async (result) => ({
        id: result.item.id,
        assessment: await assessFeedEssayWithAI(result.item.title, result.item.source, result.passage || ""),
      })));
      const aiReviewById = new Map(aiReviews.map((review) => [review.id, review.assessment]));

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
        // Never accept a passage that was outside this batch's AI review set.
        // A null assessment still counts as reviewed and falls back to deterministic checks.
        if (!aiReviewById.has(result.item.id)) {
          diagnostics.push({
            source: result.item.source,
            title: result.item.title,
            status: "deferred",
            detail: "Deferred until a later candidate batch receives AI suitability review",
          });
          continue;
        }
        const aiReview = aiReviewById.get(result.item.id);
        if (aiReview && !aiReview.suitable) {
          diagnostics.push({
            source: result.item.source,
            title: result.item.title,
            status: "rejected",
            detail: "AI suitability review: " + (aiReview.reason || "Not sufficiently suitable for CAT RC"),
          });
          continue;
        }
        const actualWords = result.passage.trim().split(/\s+/).filter(Boolean).length;
        usedSources.add(srcKey);
        enriched.push({
          ...result.item,
          category: aiReview?.category || result.item.category,
          excerpt: result.passage,
          content: result.passage,
          wordCount: actualWords,
        });
        diagnostics.push({ source: result.item.source, title: result.item.title, status: "accepted", detail: actualWords + " words" });
        if (enriched.length >= count) break;
      }
    }
    const ledgerSaved = await persistServedArticles(enriched);
    if (!ledgerSaved) {
      return NextResponse.json(
        { error: "VARC duplicate protection could not save this batch. No feed batch was returned; please retry." },
        { status: 503, headers: { "Cache-Control": "no-store, max-age=0" } }
      );
    }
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
      { error: "Failed to load complete-source VARC feed", details: String(err) },
      { status: 500 }
    );
  }
}
