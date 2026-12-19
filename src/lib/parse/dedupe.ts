import { createHash } from 'node:crypto';

export type DedupeKeys = {
  emailKey: string | null;
  phoneKey: string | null;
  textHash: string;
};

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_CANDIDATE_RE = /(?<![A-Za-z0-9])\+?\d[\d\s().-]{8,}\d(?![A-Za-z0-9])/g;

export function extractEmailKey(text: string): string | null {
  const match = text.match(EMAIL_RE);
  return match ? match[0].trim().toLowerCase() : null;
}

export function extractPhoneKey(text: string): string | null {
  const matches = text.match(PHONE_CANDIDATE_RE);
  if (!matches) return null;

  for (const candidate of matches) {
    const digits = candidate.replace(/\D/g, '');
    if (digits.length >= 10) {
      return digits.slice(-10);
    }
  }
  return null;
}

export function computeTextHash(text: string): string {
  const normalized = text.toLowerCase().replace(/[^a-z0-9]/g, '');
  return createHash('sha256').update(normalized).digest('hex');
}

export function computeDedupeKeys(text: string): DedupeKeys {
  return {
    emailKey: extractEmailKey(text),
    phoneKey: extractPhoneKey(text),
    textHash: computeTextHash(text),
  };
}
