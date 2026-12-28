interface SentenceUnit {
  text: string;
  words: number;
  paragraphIndex: number;
  startsParagraph: boolean;
  endsParagraph: boolean;
  startOffset: number;
  endOffset: number;
}

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/**
 * Selects a contiguous, sentence-complete source passage for RC generation.
 * The full article remains untouched in the reading queue and archive.
 */
export function selectRcSourcePassage(
  input: string,
  minWords = 400,
  maxWords = 450
): string | null {
  const paragraphs = String(input || "")
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  if (!paragraphs.length || minWords < 1 || maxWords < minWords) return null;

  const wholeText = paragraphs.join("\n\n");
  const wholeWordCount = countWords(wholeText);
  if (wholeWordCount >= minWords && wholeWordCount <= maxWords) return wholeText;
  if (wholeWordCount < minWords) return null;

  const units: SentenceUnit[] = [];
  let paragraphOffset = 0;
  paragraphs.forEach((paragraph, paragraphIndex) => {
    const matches = Array.from(
      paragraph.matchAll(/[^.!?]+[.!?]+[”’"')\]]*(?=\s|$)/g)
    );
    matches.forEach((match, sentenceIndex) => {
      const raw = match[0];
      const leading = raw.length - raw.trimStart().length;
      const trailingLength = raw.trimEnd().length;
      const matchOffset = match.index || 0;
      const sentence = raw.trim();
      units.push({
        text: sentence,
        words: countWords(sentence),
        paragraphIndex,
        startsParagraph: sentenceIndex === 0,
        endsParagraph: sentenceIndex === matches.length - 1,
        startOffset: paragraphOffset + matchOffset + leading,
        endOffset: paragraphOffset + matchOffset + trailingLength,
      });
    });
    paragraphOffset += paragraph.length + 2;
  });
  if (units.length < 8) return null;

  const continuationOpening =
    /^(?:however|nevertheless|therefore|thus|moreover|furthermore|instead|for example|for instance|in addition|by contrast|although|because|while|whereas|yet|consequently|accordingly)\b/i;

  let best: { text: string; score: number } | null = null;
  for (let start = 0; start < units.length; start += 1) {
    let words = 0;
    for (let end = start; end < units.length; end += 1) {
      words += units[end].words;
      if (words > maxWords) break;
      if (words < minWords) continue;

      const first = units[start];
      const last = units[end];
      const paragraphCount = new Set(
        units.slice(start, end + 1).map((unit) => unit.paragraphIndex)
      ).size;
      // Slice the original normalized article text by sentence offsets. This
      // preserves every source character between the chosen boundary sentences,
      // including quotations and punctuation that sentence splitting may not parse.
      const text = wholeText.slice(units[start].startOffset, units[end].endOffset).trim();
      const actualWords = countWords(text);
      if (actualWords < minWords || actualWords > maxWords) continue;

      let score = Math.abs(actualWords - 425);
      if (!first.startsParagraph) score += 5;
      if (!last.endsParagraph) score += 3;
      if (continuationOpening.test(first.text)) score += 18;
      if (paragraphCount < 2) score += 8;
      if (paragraphCount >= 3) score -= 2;

      if (!best || score < best.score) best = { text, score };
    }
  }

  if (!best) return null;
  const normalizedSource = wholeText.replace(/\s+/g, " ").trim();
  const normalizedSelection = best.text.replace(/\s+/g, " ").trim();
  // Never join non-adjacent pieces or silently skip unpunctuated source text.
  if (!normalizedSource.includes(normalizedSelection)) return null;
  return best.text;
}
