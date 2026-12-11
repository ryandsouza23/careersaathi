/**
 * Reads subjects, marks and grades from a scanned report card. Pluggable: today a MOCK that returns
 * plausible values with a confidence per field (low-confidence fields are flagged for the admin);
 * later an OCR / document-AI service. Nothing becomes a mark until an admin approves it.
 */
import crypto from 'node:crypto';

export interface ExtractInput {
  fileId?: string;
  fileName: string;
  subjects: string[];
  max: number;
}

export interface ExtractedField {
  subject: string;
  marks: number | null;
  max: number;
  confidence: number;
}

export interface ReportCardReader {
  read(input: ExtractInput): Promise<ExtractedField[]>;
}

/** MOCK reader: deterministic per file name, so the same scan always reads the same way. */
class MockReader implements ReportCardReader {
  async read({ fileName, subjects, max }: ExtractInput) {
    const seed = crypto.createHash('sha256').update(fileName).digest();
    return subjects.map((subject, i) => {
      const b = seed[i % seed.length]!;
      const unreadable = b % 11 === 3;
      return {
        subject,
        marks: unreadable ? null : Math.round(max * (0.45 + (b % 50) / 100)),
        max,
        confidence: unreadable ? 0.4 : b % 5 === 2 ? 0.62 + (b % 15) / 100 : 0.9 + (b % 9) / 100,
      };
    });
  }
}

let reader: ReportCardReader = new MockReader();

export function setReportCardReader(r: ReportCardReader) {
  reader = r;
}

export function extractReportCard(input: ExtractInput) {
  return reader.read(input);
}
