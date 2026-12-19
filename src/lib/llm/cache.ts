import { canonicalJson, sha256Hex } from '@/lib/engine/sha256';

const DEFAULT_MAX_ENTRIES = 500;

export class LruCache<T> {
  private readonly store = new Map<string, T>();
  private readonly maxEntries: number;

  constructor(maxEntries = DEFAULT_MAX_ENTRIES) {
    this.maxEntries = maxEntries;
  }

  get(key: string): T | undefined {
    if (!this.store.has(key)) return undefined;
    const value = this.store.get(key) as T;
    // Refresh recency by re-inserting at the tail.
    this.store.delete(key);
    this.store.set(key, value);
    return value;
  }

  set(key: string, value: T): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldest = this.store.keys().next().value;
      if (oldest !== undefined) {
        this.store.delete(oldest);
      }
    }
    this.store.set(key, value);
  }

  clear(): void {
    this.store.clear();
  }

  get size(): number {
    return this.store.size;
  }
}

export function buildLlmCacheKey(params: {
  route: string;
  model: string;
  promptVersion: string;
  input: unknown;
}): string {
  const payload = `${params.route}|${params.model}|${params.promptVersion}|${canonicalJson(params.input)}`;
  return sha256Hex(payload);
}
