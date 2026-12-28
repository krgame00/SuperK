export interface EphemeralEntry<T = unknown> {
  value: T;
  expiresAt: number | null;
}

/**
 * Pluggable ephemeral key-value store for server-side short-lived state
 * (extension settings sync, one-shot handoffs, publish-back updates).
 *
 * Local Mode uses `InMemoryEphemeralStore` with zero external dependencies.
 * Multi-instance / serverless Cloud deployments can inject a shared adapter
 * (e.g. Redis / Upstash KV) via `setServerEphemeralStore()`.
 */
export interface ServerEphemeralStore {
  get<T>(key: string, now?: number): T | undefined;
  set<T>(key: string, value: T, ttlMs?: number, now?: number): void;
  delete(key: string): boolean;
  entries<T>(prefix: string, now?: number): Array<[string, T]>;
  clear(prefix?: string): void;
  size(prefix?: string, now?: number): number;
}

export class InMemoryEphemeralStore implements ServerEphemeralStore {
  private readonly map = new Map<string, EphemeralEntry>();

  private pruneKey(key: string, now: number): boolean {
    const entry = this.map.get(key);
    if (!entry) return false;
    if (entry.expiresAt !== null && now >= entry.expiresAt) {
      this.map.delete(key);
      return false;
    }
    return true;
  }

  get<T>(key: string, now = Date.now()): T | undefined {
    if (!this.pruneKey(key, now)) return undefined;
    return this.map.get(key)?.value as T | undefined;
  }

  set<T>(key: string, value: T, ttlMs?: number, now = Date.now()): void {
    const expiresAt =
      typeof ttlMs === "number" && Number.isFinite(ttlMs) && ttlMs > 0
        ? now + ttlMs
        : null;
    // Delete first so insertion order reflects recency (LRU eviction support).
    this.map.delete(key);
    this.map.set(key, { value, expiresAt });
  }

  delete(key: string): boolean {
    return this.map.delete(key);
  }

  entries<T>(prefix: string, now = Date.now()): Array<[string, T]> {
    const results: Array<[string, T]> = [];
    for (const key of [...this.map.keys()]) {
      if (!key.startsWith(prefix)) continue;
      if (!this.pruneKey(key, now)) continue;
      const entry = this.map.get(key);
      if (entry) {
        results.push([key, entry.value as T]);
      }
    }
    return results;
  }

  clear(prefix?: string): void {
    if (!prefix) {
      this.map.clear();
      return;
    }
    for (const key of [...this.map.keys()]) {
      if (key.startsWith(prefix)) {
        this.map.delete(key);
      }
    }
  }

  size(prefix?: string, now = Date.now()): number {
    if (!prefix) {
      let count = 0;
      for (const key of [...this.map.keys()]) {
        if (this.pruneKey(key, now)) count += 1;
      }
      return count;
    }
    return this.entries(prefix, now).length;
  }
}

let activeStore: ServerEphemeralStore = new InMemoryEphemeralStore();

export function getServerEphemeralStore(): ServerEphemeralStore {
  return activeStore;
}

export function setServerEphemeralStore(store: ServerEphemeralStore): void {
  activeStore = store;
}

export function _resetServerEphemeralStoreForTest(): void {
  activeStore = new InMemoryEphemeralStore();
}
