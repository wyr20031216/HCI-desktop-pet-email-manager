import type { EvidenceParagraph } from "./contracts.ts";
import type { Field } from "../../shared/types.ts";

export type EvidenceState = "located" | "edited" | "unverified" | "missing";

export interface EvidenceLocation {
  state: EvidenceState;
  paragraphId: string | null;
  paragraphText: string | null;
  quote: string | null;
  start: number | null;
  end: number | null;
  message: string;
}

function allMatches(text: string, quote: string): number[] {
  const positions: number[] = [];
  let from = 0;
  while (from <= text.length - quote.length) {
    const index = text.indexOf(quote, from);
    if (index === -1) break;
    positions.push(index);
    from = index + 1;
  }
  return positions;
}

function missing(): EvidenceLocation {
  return {
    state: "missing",
    paragraphId: null,
    paragraphText: null,
    quote: null,
    start: null,
    end: null,
    message: "该字段未在邮件中识别到。",
  };
}

function unverified(message = "引文无法唯一定位，请结合原文人工核对。"): EvidenceLocation {
  return {
    state: "unverified",
    paragraphId: null,
    paragraphText: null,
    quote: null,
    start: null,
    end: null,
    message,
  };
}

/**
 * Revalidates a service result instead of trusting offsets blindly.
 * JavaScript string indexes are UTF-16 code units, matching the v1 contract.
 */
export function locateEvidence(
  field: Field,
  paragraphs: readonly EvidenceParagraph[],
): EvidenceLocation {
  if (field.check === "missing" || field.value === null) return missing();
  if (field.check === "unverified") return unverified();

  const evidence = field.evidence;
  const quote = evidence?.quote;
  const paragraph = evidence
    ? paragraphs.find((item) => item.id === evidence.paragraphId)
    : undefined;
  if (!evidence || !paragraph || !quote?.trim()) return unverified();

  const originalMatches = allMatches(paragraph.text, quote);
  if (originalMatches.length === 1) {
    const start = originalMatches[0];
    return {
      state: "located",
      paragraphId: paragraph.id,
      paragraphText: paragraph.text,
      quote,
      start,
      end: start + quote.length,
      message: "已在原邮件中唯一定位。",
    };
  }

  const sentText = paragraph.sentText ?? paragraph.text;
  const sentMatches = allMatches(sentText, quote);
  if (sentMatches.length === 1 && sentText !== paragraph.text) {
    const start = sentMatches[0];
    return {
      state: "edited",
      paragraphId: paragraph.id,
      paragraphText: sentText,
      quote,
      start,
      end: start + quote.length,
      message: "来自编辑后的选段；可重读原邮件后人工核对。",
    };
  }

  if (originalMatches.length > 1 || sentMatches.length > 1) {
    return unverified("该引文在同一段中出现多次，不能安全高亮。");
  }
  return unverified("引文与当前正文不一致，不能安全高亮。");
}

export function evidenceIsHighlightable(location: EvidenceLocation): boolean {
  return (
    (location.state === "located" || location.state === "edited") &&
    location.start !== null &&
    location.end !== null
  );
}
