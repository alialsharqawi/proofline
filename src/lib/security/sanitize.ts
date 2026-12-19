export type SanitizeResult = {
  text: string;
  removedChars: number;
  directiveHits: number;
};

// Zero-width & BOM (U+200B–U+200F, U+2060–U+2064, U+FEFF),
// Bidi controls (U+202A–U+202E, U+2066–U+2069),
// C0 controls except \n (\x0A) and \t (\x09), DEL (\x7F), and C1 controls (\x80–\x9F).
const STRIP_CHARS_RE =
  /[\u200B-\u200F\u2060-\u2064\uFEFF\u202A-\u202E\u2066-\u2069\x00-\x08\x0B-\x1F\x7F-\x9F]/g;

const DIRECTIVE_RE =
  /ignore (all |any )?(previous|prior|above) instructions|disregard .{0,20}instructions|system prompt|you are now|rank (me|this candidate)|^\s*(assistant|system)\s*:/gim;

const BOUNDARY_TAG_RE = /<(\s*\/?\s*untrusted_candidate_document\b)/gi;

export function sanitizeDocumentText(raw: string): SanitizeResult {
  const normalized = raw.normalize('NFKC').replace(/\r\n?/g, '\n');

  let removedChars = 0;
  const cleaned = normalized.replace(STRIP_CHARS_RE, () => {
    removedChars += 1;
    return '';
  });

  const directiveMatches = cleaned.match(DIRECTIVE_RE);
  const directiveHits = directiveMatches ? directiveMatches.length : 0;

  return {
    text: cleaned,
    removedChars,
    directiveHits,
  };
}

export function wrapUntrustedDocument(id: string, sanitizedText: string): string {
  const safeId = id.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || 'doc';
  const escaped = sanitizedText.replace(BOUNDARY_TAG_RE, '‹$1');
  return `<untrusted_candidate_document id="${safeId}">\n${escaped}\n</untrusted_candidate_document>`;
}
