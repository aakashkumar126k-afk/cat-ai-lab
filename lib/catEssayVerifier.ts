export interface VerifiableEssay {
  id: string;
  title?: string;
  source?: string;
  category?: string;
  excerpt?: string;
}

export interface CatVerificationResult {
  passed: boolean;
  score: number;
  wordCount: number;
  reasons: string[];
}

const BANNED_TITLE_PATTERNS = [
  /most popular/i,
  /top \d+/i,
  /best of/i,
  /roundup/i,
  /weekly digest/i,
  /daily digest/i,
  /newsletter/i,
  /stories of \d{4}/i,
  /podcast/i,
  /video/i,
  /interview:/i,
  /q\s*&\s*a/i,
  /reading list/i,
];

const CAT_SIGNAL_WORDS = [
  "however",
  "nevertheless",
  "nonetheless",
  "although",
  "whereas",
  "consequently",
  "therefore",
  "argues",
  "suggests",
  "evidence",
  "critics",
  "paradox",
  "assumption",
  "historically",
  "framework",
  "empirical",
  "perspective",
  "ironically",
  "yet",
  "despite",
];

export function verifyCatEssay(essay: VerifiableEssay): CatVerificationResult {
  const title = String(essay?.title || "").trim();
  const text = String(essay?.excerpt || "").trim();
  const reasons: string[] = [];

  if (!title || !text) {
    return { passed: false, score: 0, wordCount: 0, reasons: ["Missing title or essay text"] };
  }

  // 1. Block listicles / roundups / newsletters
  if (BANNED_TITLE_PATTERNS.some((re) => re.test(title))) {
    reasons.push("Listicle/roundup/digest title (not single-argument CAT RC)");
  }

  // 2. Word count check (Target: 800-1000 words)
  const words = text.split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  if (wordCount < 800) {
    reasons.push(`Too short (${wordCount} words; target is 800-1000)`);
  } else if (wordCount > 1000) {
    reasons.push(`Too long (${wordCount} words; target is 800-1000)`);
  }

  // 3. Paragraph & blurb check
  const paragraphs = text
    .split(/\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 40);

  if (paragraphs.length < 3) {
    reasons.push("Too few coherent paragraphs");
  }

  // 4. Reject webpage furniture that can survive article extraction.
  const contaminationPatterns = [
    /more to explore/i,
    /courtesy(?: of)?\s+.{3,100}/i,
    /(?:photo|image|photograph) credit/i,
    /^(?:photo|image|photograph|illustration|figure \d+|portrait of|pictured:)\b/im,
    /(?:right|left) aboard the\b/i,
    /(?:his|her) books include\b/i,
    /subscribe(?:\s+to)?\s+(?:our|the)\s+newsletter/i,
    /what best describes you/i,
    /first name\s*\*?\s*last name/i,
    /captcha/i,
    /sign up for .* newsletter/i,
    /read more:.*appeared first on/i,
    /related articles/i,
    /all rights reserved/i,
  ];
  if (contaminationPatterns.some((pattern) => pattern.test(text))) {
    reasons.push("Contains webpage navigation, subscription form, or publisher boilerplate");
  }

  // Duplicate paragraphs often indicate that page-level extraction mixed
  // article text with repeated preview or recommendation modules.
  const normalizedParagraphs = paragraphs.map((p) =>
    p.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ")
  );
  if (new Set(normalizedParagraphs).size !== normalizedParagraphs.length) {
    reasons.push("Contains duplicated paragraphs");
  }

  // An excerpt may stop before the source article's conclusion, but it must
  // still end on a complete sentence rather than a cut-off clause.
  const lastSentence = text.match(/([^.!?]+[.!?][”’"\']?)\s*$/);
  const lastSentenceWords = lastSentence?.[1].trim().split(/\s+/).filter(Boolean) || [];
  if (!lastSentence || lastSentenceWords.length < 5) {
    reasons.push("Passage ends without a complete, sufficiently developed sentence");
  }
  if (/\b(?:and|or|but|because|although|while|which|that|with|of|to|for|from|by|as|than)\s*[.!?]?[”’"\']?$/i.test(text)) {
    reasons.push("Passage appears to end on an unfinished clause");
  }

  // Flag an extraction dominated by fragments rather than readable prose.
  const sentenceCount = (text.match(/[.!?](?:[”’"\']?)(?=\s|$)/g) || []).length;
  const veryShortParagraphs = paragraphs.filter((p) => p.split(/\s+/).length < 12).length;
  if (sentenceCount < 12 || veryShortParagraphs > Math.max(3, paragraphs.length * 0.45)) {
    reasons.push("Passage structure is too fragmented for sustained RC reading");
  }

  // Detect roundup blurbs containing repeated author+date patterns
  const dateMatches =
    text.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},\s+\d{4}\b/gi) || [];
  if (dateMatches.length >= 3) {
    reasons.push("Contains multiple article dates (roundup format)");
  }

  // 5. Analytical language density
  const lower = text.toLowerCase();
  let signalHits = 0;
  for (const w of CAT_SIGNAL_WORDS) {
    if (lower.includes(w)) signalHits++;
  }
  // Signal-word count is descriptive only, not a pass/fail quality gate.
  // CAT passages can develop sophisticated arguments without using a fixed keyword list.

  // Score calculation
  let score = 100;
  score -= reasons.length * 25;
  if (wordCount >= 800 && wordCount <= 1000) score += 10;
  if (signalHits >= 5) score += 10;
  score = Math.max(0, Math.min(100, score));

  return {
    passed: reasons.length === 0,
    score,
    wordCount,
    reasons,
  };
}
