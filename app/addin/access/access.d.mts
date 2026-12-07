import type { AnalysisResponse, Paragraph } from "../../shared/types.ts";

interface MailMetadata {
  accountId?: string;
  locale: string;
  timeZone: string;
  sentAt?: string | null;
}

interface MailParagraph extends Paragraph {
  selected: boolean;
  start: number;
  end: number;
}

type Mail<Metadata extends MailMetadata = MailMetadata> = Metadata & {
  body: string;
  paragraphs: MailParagraph[];
};

interface Selection<Metadata extends MailMetadata = MailMetadata> {
  mail: Mail<Metadata>;
  paragraphs: readonly Paragraph[];
  originals: Map<string, { start: number; end: number; text: string; edited: boolean }>;
}

export function readMail<Metadata extends MailMetadata>(metadata: Metadata, source: string): Mail<Metadata>;

export function prepareSelection<Metadata extends MailMetadata>(
  mail: Mail<Metadata>,
  edits: ReadonlyMap<string, { selected: boolean; text: string }>,
): Selection<Metadata>;

export function createAccess(endpoint: string, send?: typeof fetch): {
  setMail(mail: Mail | undefined): void;
  invalidate(): void;
  analyzeSelection(selection: Selection): Promise<AnalysisResponse | null>;
  getCurrentMail(): Mail | undefined;
  getAccountContext(): string | undefined;
  onMailChanged(listener: (mail: Mail | undefined) => void): () => void;
};
