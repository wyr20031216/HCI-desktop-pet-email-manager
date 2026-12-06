import assert from "node:assert/strict";
import test from "node:test";
import type { Field } from "../../../shared/types.ts";
import type { EvidenceParagraph } from "../contracts.ts";
import { evidenceIsHighlightable, locateEvidence } from "../evidence.ts";

const located = (quote: string, start: number): Field => ({
  value: quote,
  check: "located",
  evidence: { paragraphId: "P1", quote, start, end: start + quote.length },
});

test("locates unique evidence against the original paragraph", () => {
  const paragraphs: EvidenceParagraph[] = [{ id: "P1", text: "请组长提交初稿。" }];
  const result = locateEvidence(located("提交初稿", 3), paragraphs);
  assert.equal(result.state, "located");
  assert.equal(result.start, 3);
  assert.equal(result.end, 7);
  assert.equal(result.paragraphText, "请组长提交初稿。");
  assert.equal(evidenceIsHighlightable(result), true);
});

test("does not highlight an unverified field even when the quote exists", () => {
  const paragraphs: EvidenceParagraph[] = [{ id: "P1", text: "请提交，再提交。" }];
  const field: Field = {
    value: "提交",
    check: "unverified",
    evidence: { paragraphId: "P1", quote: "提交", start: 1, end: 3 },
  };
  const result = locateEvidence(field, paragraphs);
  assert.equal(result.state, "unverified");
  assert.equal(result.start, null);
});

test("does not highlight a quote that occurs twice", () => {
  const paragraphs: EvidenceParagraph[] = [{ id: "P1", text: "请提交，再提交。" }];
  const result = locateEvidence(located("提交", 1), paragraphs);
  assert.equal(result.state, "unverified");
  assert.match(result.message, /多次/);
});

test("detects overlapping duplicate matches", () => {
  const paragraphs: EvidenceParagraph[] = [{ id: "P1", text: "aaa" }];
  const result = locateEvidence(located("aa", 0), paragraphs);
  assert.equal(result.state, "unverified");
});

test("preserves significant whitespace inside evidence quotes", () => {
  const paragraphs: EvidenceParagraph[] = [{ id: "P1", text: "A  B" }];
  const result = locateEvidence(located("  B", 1), paragraphs);
  assert.equal(result.state, "located");
  assert.equal(result.paragraphText, "A  B");
});

test("marks evidence only available in edited text", () => {
  const paragraphs: EvidenceParagraph[] = [
    { id: "P1", text: "请提交旧稿。", sentText: "请提交新稿。" },
  ];
  const result = locateEvidence(located("新稿", 3), paragraphs);
  assert.equal(result.state, "edited");
  assert.equal(result.paragraphText, "请提交新稿。");
  assert.match(result.message, /编辑后的选段/);
});

test("normalizes a missing field", () => {
  const result = locateEvidence(
    { value: null, evidence: null, check: "missing" },
    [{ id: "P1", text: "没有期限。" }],
  );
  assert.equal(result.state, "missing");
  assert.equal(result.paragraphId, null);
});
