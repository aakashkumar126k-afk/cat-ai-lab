interface SentenceUnit {
  text: string;
  words: number;
  paragraphIndex: number;
  endsParagraph: boolean;
  startOffset: number;
  endOffset: number;
}

const DEPENDENT_OPENING =
  /^(?:and yet|yet|however|nevertheless|therefore|thus|moreover|furthermore|instead|still|even so|whatever|whichever|whoever|these|those|such|this|it|they|their|them|he|she|his|her|its|another|a further|an important further|the latter|the former|also|rather|similarly|likewise|by contrast|in contrast|as a result|in addition|consequently)\b/i;

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function normalizeText(text: string): string {
  return text.normalize("NFKC").replace(/\s+/g, " ").trim();
}

export function getRcPassageOpeningIssue(text: string): string | null {
  const normalized = String(text || "").trim();
  if (!normalized) return "The source passage is empty.";

  const firstSentence = normalized.match(/^.*?[.!?]+(?:["'’”)\]]+)?(?=\s|$)/)?.[0]?.trim() || normalized;
  if (DEPENDENT_OPENING.test(firstSentence)) {
    return "The article text begins mid-argument and depends on missing earlier context.";
  }
  if (firstSentence.split(/\s+/).filter(Boolean).length < 6) {
    return "The article opening is too fragmentary to stand alone.";
  }
  if (!/[.!?]["'’”)\]]?$/.test(normalized)) {
    return "The selected source passage ends before a complete sentence.";
  }
  return null;
}

/**
 * Selects an opening, contiguous, sentence-complete source passage for RC.
 * It never starts in the middle of an article and never edits the source.
 * The complete article remains untouched in the reader and archive.
 */
export function selectRcSourcePassage(
  input: string,
  minWords = 250,
  maxWords = Number.POSITIVE_INFINITY
): string | null {
  const paragraphs = String(input || "")
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  if (paragraphs.length < 2 || minWords < 1 || maxWords < minWords) return null;

  const wholeText = paragraphs.join("\n\n");
  const openingSentence =
    wholeText.match(/^.*?[.!?]+(?:["'’”)\]]+)?(?=\s|$)/)?.[0]?.trim() || "";
  if (!openingSentence || DEPENDENT_OPENING.test(openingSentence)) return null;
  if (openingSentence.split(/\s+/).filter(Boolean).length < 6) return null;

  const wholeWordCount = countWords(wholeText);
  if (wholeWordCount < minWords) return null;

  // The production RC path preserves the complete cleaned publisher excerpt.
  // A finite maxWords remains available only for callers that explicitly need it.
  if (!Number.isFinite(maxWords)) {
    if (getRcPassageOpeningIssue(wholeText)) return null;
    return wholeText;
  }

  const units: SentenceUnit[] = [];
  const segmenter = new Intl.Segmenter("en", { granularity: "sentence" });
  let paragraphOffset = 0;
  paragraphs.forEach((paragraph, paragraphIndex) => {
    const segments = Array.from(segmenter.segment(paragraph))
      .filter((part) => part.segment.trim().length > 0);

    segments.forEach((part, sentenceIndex) => {
      const raw = part.segment;
      const leading = raw.length - raw.trimStart().length;
      const trailingLength = raw.trimEnd().length;
      const sentence = raw.trim();
      units.push({
        text: sentence,
        words: countWords(sentence),
        paragraphIndex,
        endsParagraph: sentenceIndex === segments.length - 1,
        startOffset: paragraphOffset + part.index + leading,
        endOffset: paragraphOffset + part.index + trailingLength,
      });
    });
    paragraphOffset += paragraph.length + 2;
  });

  if (!units.length || units[0].startOffset !== 0) return null;

  let accumulatedWords = 0;
  let best: { text: string; score: number } | null = null;

  // Always start at the actual beginning of the article. The end is selected
  // at a complete sentence boundary, preferring a paragraph boundary.
  for (let end = 0; end < units.length; end += 1) {
    accumulatedWords += units[end].words;
    if (accumulatedWords > maxWords) break;
    if (accumulatedWords < minWords) continue;

    const text = wholeText.slice(0, units[end].endOffset).trim();
    const actualWords = countWords(text);
    if (actualWords < minWords || actualWords > maxWords) continue;
    if (getRcPassageOpeningIssue(text)) continue;

    const paragraphCount = new Set(
      units.slice(0, end + 1).map((unit) => unit.paragraphIndex)
    ).size;
    if (paragraphCount < 2) continue;

    let score = Math.abs(actualWords - 600);
    if (!units[end].endsParagraph) score += 2;
    if (paragraphCount < 3) score += 2;
    if (!best || score < best.score) best = { text, score };
  }

  if (!best) return null;
  const normalizedSource = normalizeText(wholeText);
  const normalizedSelection = normalizeText(best.text);
  if (!normalizedSource.startsWith(normalizedSelection)) return null;
  return best.text;
}
