import mammoth from 'mammoth';
import { extractText } from 'unpdf';
import { computeDedupeKeys } from '@/lib/parse/dedupe';
import { assessParseQuality } from '@/lib/parse/quality';
import { ParseResultSchema, type ParseResult } from '@/lib/schemas';
import { sanitizeDocumentText } from '@/lib/security/sanitize';

export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024; // 4 MB
export const MAX_PDF_PAGES = 6;
export const MAX_EXTRACTED_CHARS = 30_000;

const PDF_MAGIC = Buffer.from('%PDF-', 'ascii');
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_DIR_SIGNATURE = 0x02014b50;

export class UnsupportedFileError extends Error {
  readonly code = 'bad_request' as const;

  constructor(message: string) {
    super(message);
    this.name = 'UnsupportedFileError';
  }
}

export class FileTooLargeError extends Error {
  readonly code = 'payload_too_large' as const;

  constructor(message = 'Uploaded file exceeds the 4 MB limit.') {
    super(message);
    this.name = 'FileTooLargeError';
  }
}

export function isPdfBuffer(buffer: Buffer): boolean {
  return buffer.length >= PDF_MAGIC.length && buffer.subarray(0, 5).equals(PDF_MAGIC);
}

/**
 * Inspects a ZIP buffer's Central Directory to verify an exact entry path exists.
 * Used to confirm a PK\x03\x04 archive is actually a DOCX containing `word/document.xml`.
 */
export function zipHasEntry(buffer: Buffer, targetEntry: string): boolean {
  if (buffer.length < 22 || !buffer.subarray(0, 4).equals(ZIP_MAGIC)) {
    return false;
  }

  const minEocdOffset = Math.max(0, buffer.length - 65_557);
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= minEocdOffset; i -= 1) {
    if (buffer.readUInt32LE(i) === EOCD_SIGNATURE) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    return false;
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const centralDirSize = buffer.readUInt32LE(eocdOffset + 12);
  const centralDirOffset = buffer.readUInt32LE(eocdOffset + 16);

  if (centralDirOffset + centralDirSize > buffer.length) {
    return false;
  }

  let cursor = centralDirOffset;
  for (let i = 0; i < totalEntries; i += 1) {
    if (cursor + 46 > buffer.length) {
      return false;
    }
    if (buffer.readUInt32LE(cursor) !== CENTRAL_DIR_SIGNATURE) {
      return false;
    }

    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const nameStart = cursor + 46;
    const nameEnd = nameStart + nameLength;

    if (nameEnd > buffer.length) {
      return false;
    }

    const entryName = buffer.subarray(nameStart, nameEnd).toString('utf8');
    if (entryName === targetEntry) {
      return true;
    }

    cursor = nameEnd + extraLength + commentLength;
  }

  return false;
}

export function isDocxBuffer(buffer: Buffer): boolean {
  return zipHasEntry(buffer, 'word/document.xml');
}

function finalizeParseResult(
  rawText: string,
  kind: 'pdf' | 'docx' | 'paste',
  pages: number | null,
  densityPages: number | null,
  truncatedByPages: boolean,
): ParseResult {
  const sanitized = sanitizeDocumentText(rawText);
  const truncatedByChars = sanitized.text.length > MAX_EXTRACTED_CHARS;
  const finalText = truncatedByChars
    ? sanitized.text.slice(0, MAX_EXTRACTED_CHARS)
    : sanitized.text;

  const quality = assessParseQuality(finalText, densityPages);
  const dedupe = computeDedupeKeys(finalText);

  return ParseResultSchema.parse({
    text: finalText,
    truncated: truncatedByPages || truncatedByChars,
    pages,
    kind,
    quality,
    sanitizer: {
      removedChars: sanitized.removedChars,
      directiveHits: sanitized.directiveHits,
    },
    dedupe,
  });
}

export function parsePasteText(pasteText: string): ParseResult {
  return finalizeParseResult(pasteText, 'paste', null, null, false);
}

export async function parseResumeBuffer(buffer: Buffer): Promise<ParseResult> {
  if (buffer.byteLength === 0) {
    throw new UnsupportedFileError('Uploaded file is empty.');
  }
  if (buffer.byteLength > MAX_UPLOAD_BYTES) {
    throw new FileTooLargeError();
  }

  if (isPdfBuffer(buffer)) {
    const pageSelection = Array.from({ length: MAX_PDF_PAGES }, (_, idx) => idx + 1);
    const bytes = new Uint8Array(buffer);
    const extracted = await extractText(bytes, {
      mergePages: false,
      pages: pageSelection,
    });
    const pageTexts = Array.isArray(extracted.text) ? extracted.text : [extracted.text];
    const totalPages = extracted.totalPages;
    const densityPages = totalPages > 0 ? Math.min(totalPages, MAX_PDF_PAGES) : 1;
    const combined = pageTexts.join('\n\n');
    return finalizeParseResult(
      combined,
      'pdf',
      totalPages,
      densityPages,
      totalPages > MAX_PDF_PAGES,
    );
  }

  if (isDocxBuffer(buffer)) {
    const { value } = await mammoth.extractRawText({ buffer });
    return finalizeParseResult(value, 'docx', null, null, false);
  }

  throw new UnsupportedFileError(
    'Unsupported file format. Please upload a valid PDF (%PDF-) or DOCX file, or paste resume text directly.',
  );
}
