export interface VerifiableEssay {
  id: string;
  title?: string;
  source?: string;
  url?: string;
  category?: string;
  excerpt?: string;
  provenance?: "publisher_article" | "synthetic_practice" | "legacy_unverified";
}

export interface CatVerificationResult {
  passed: boolean;
  score: number;
  wordCount: number;
  reasons: string[];
}

const BANNED_TITLE_PATTERNS = [
  /most popular/i, /top \d+/i, /best of/i, /roundup/i, /weekly digest/i,
  /daily digest/i, /newsletter/i, /stories of \d{4}/i, /podcast/i,
  /video/i, /podcast/i, /bbc audio/i, /front row/i, /bbc sounds/i, /listen now/i, /radio programme/i, /radio show/i, /episode \\d+/i, /interview:/i, /q\s*&\s*a/i, /reading list/i,
];

const CONTAMINATION_PATTERNS = [
  /more to explore/i, /courtesy(?: of)?\s+.{3,100}/i,
  /(?:photo|image|photograph) credit/i,
  /subscribe(?:\s+to)?\s+(?:our|the)\s+newsletter/i,
  /what best describes you/i, /captcha/i, /related articles/i,
  /all rights reserved/i, /sign up for .* newsletter/i,
  /read more:.*appeared first on/i,
  /ad-free reading,? full archives/i,
  /weekly deep dives for members/i,
  /jstor is a digital library/i,
  /jstor daily readers can access/i,
  /moderators are staffed during regular business hours/i,
  /for more .* stories from the bbc/i,
];

export function verifyCatEssay(essay: VerifiableEssay): CatVerificationResult {
  const title = String(essay?.title || "").trim();
  const text = String(essay?.excerpt || "").trim();
  const reasons: string[] = [];
  const wordCount = text ? text.split(/\s+/).filter(Boolean).length : 0;

  if (!title || !text) {
    return { passed: false, score: 0, wordCount, reasons: ["Missing title or essay text"] };
  }

  if (BANNED_TITLE_PATTERNS.some((pattern) => pattern.test(title))) {
    reasons.push("Listicle/roundup/digest title (not a single-argument CAT RC reading)");
  }

  if (essay.provenance !== "publisher_article") {
    reasons.push("Source provenance is not verified as a publisher article");
  }
  if (!/^https?:\/\//i.test(String(essay.url || ""))) {
    reasons.push("Missing direct publisher article URL");
  }

  const paragraphs = text.split(/\n+/).map((p) => p.trim()).filter((p) => p.length > 40);
  if (paragraphs.length < 3) reasons.push("Too few coherent paragraphs to establish an article-length argument");
  if (CONTAMINATION_PATTERNS.some((pattern) => pattern.test(text))) {
    reasons.push("Contains webpage navigation, subscription form, or publisher boilerplate");
  }

  const normalizedParagraphs = paragraphs.map((p) => p.toLowerCase().replace(/\s+/g, " "));
  if (new Set(normalizedParagraphs).size !== normalizedParagraphs.length) {
    reasons.push("Contains duplicated paragraphs");
  }

  const sentences = text.match(/[^.!?]+[.!?][”’"']?(?=\s|$)/g) || [];
  if (sentences.length < 8) reasons.push("Too few complete sentences for a sustained reading passage");
  if (!/[.!?][”’"']?$/.test(text)) reasons.push("Text appears to end mid-sentence or mid-argument");

  const firstParagraph = paragraphs[0] || "";
  if (/^(?:however|therefore|thus|moreover|furthermore|instead|for example|for instance|in addition|by contrast|although|because|while|when|if|unless|which|who|whose|where|since)\b/i.test(firstParagraph)) {
    reasons.push("Opening appears to begin in the middle of an argument");
  }

  const score = Math.max(0, 100 - reasons.length * 22);
  return { passed: reasons.length === 0, score, wordCount, reasons };
}
