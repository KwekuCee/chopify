import { useCallback, useRef, useState } from "react";

/**
 * Generates a compact, collision-resistant idempotency key for a single
 * user-initiated mutation (order placement, payment start, booking, ticket).
 */
export function createClientIdempotencyKey(scope: string): string {
  const cleanScope = scope.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "req";
  const randomPart =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${cleanScope}_${randomPart}`;
}

/**
 * Normalizes a client-supplied idempotency key on the server.
 */
export function normalizeIdempotencyKey(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_.:-]/g, "");
  if (cleaned.length < 8 || cleaned.length > 128) return null;
  return cleaned;
}

type IdempotencyRecord<T> = {
  status: "pending" | "resolved";
  createdAt: number;
  promise?: Promise<T>;
  value?: T;
};

/**
 * Pure, testable idempotency gate for server mutations.
 * - While a key is in flight, concurrent duplicate calls await the same promise.
 * - After success, retries within ttlMs return the original result without re-running work.
 * - If the attempt throws/rejects, the key is immediately evicted so the user can retry cleanly.
 */
export class IdempotencyStore {
  private readonly records = new Map<string, IdempotencyRecord<unknown>>();
  private readonly ttlMs: number;
  private readonly maxEntries: number;

  constructor(options?: { ttlMs?: number; maxEntries?: number }) {
    this.ttlMs = options?.ttlMs ?? 10 * 60 * 1000;
    this.maxEntries = options?.maxEntries ?? 1000;
  }

  private prune(now: number): void {
    if (this.records.size < this.maxEntries) return;
    for (const [key, rec] of this.records.entries()) {
      if (rec.status === "resolved" && now - rec.createdAt > this.ttlMs) {
        this.records.delete(key);
      }
    }
    if (this.records.size >= this.maxEntries) {
      const oldestKey = this.records.keys().next().value;
      if (oldestKey) this.records.delete(oldestKey);
    }
  }

  async run<T>(
    scope: string,
    rawKey: string | null | undefined,
    task: () => Promise<T>,
  ): Promise<T> {
    const key = normalizeIdempotencyKey(rawKey);
    if (!key) {
      return task();
    }

    const compositeKey = `${scope}:${key}`;
    const now = Date.now();
    const existing = this.records.get(compositeKey);
    if (existing) {
      if (existing.status === "pending" && existing.promise) {
        return existing.promise as Promise<T>;
      }
      if (existing.status === "resolved" && now - existing.createdAt <= this.ttlMs) {
        return existing.value as T;
      }
      this.records.delete(compositeKey);
    }

    this.prune(now);

    const promise = (async () => {
      try {
        const result = await task();
        this.records.set(compositeKey, {
          status: "resolved",
          createdAt: Date.now(),
          value: result,
        });
        return result;
      } catch (err) {
        // Evict failed attempt so user can retry immediately after an error.
        this.records.delete(compositeKey);
        throw err;
      }
    })();

    this.records.set(compositeKey, {
      status: "pending",
      createdAt: now,
      promise,
    });

    return promise;
  }

  clear(): void {
    this.records.clear();
  }
}

const globalIdempotencyHost = globalThis as typeof globalThis & {
  __chopifyServerIdempotencyStore?: IdempotencyStore;
};

export function getServerIdempotencyStore(): IdempotencyStore {
  if (!globalIdempotencyHost.__chopifyServerIdempotencyStore) {
    globalIdempotencyHost.__chopifyServerIdempotencyStore = new IdempotencyStore();
  }
  return globalIdempotencyHost.__chopifyServerIdempotencyStore;
}

/**
 * React hook that guards keyed async actions against rapid double-taps,
 * tracks per-key busy state for UI spinners/disabling, and always re-enables
 * the button when the promise finishes or throws.
 */
export function useActionLock() {
  const activeSetRef = useRef<Set<string>>(new Set());
  const [busyKeys, setBusyKeys] = useState<Record<string, boolean>>({});

  const isBusy = useCallback((key: string) => Boolean(busyKeys[key]), [busyKeys]);

  const runLocked = useCallback(
    async <T>(key: string, fn: () => Promise<T>): Promise<T | undefined> => {
      if (activeSetRef.current.has(key)) {
        return undefined;
      }
      activeSetRef.current.add(key);
      setBusyKeys((prev) => ({ ...prev, [key]: true }));
      try {
        return await fn();
      } finally {
        activeSetRef.current.delete(key);
        setBusyKeys((prev) => {
          if (!prev[key]) return prev;
          const next = { ...prev };
          delete next[key];
          return next;
        });
      }
    },
    [],
  );

  return { isBusy, runLocked, busyKeys };
}

/**
 * Holds a stable idempotency key for the current checkout/booking/form attempt.
 * Reuses the same key across retries of the same attempt, and rotates to a fresh
 * key once the attempt succeeds or the user edits key inputs.
 */
export function useIdempotencyKey(scope: string) {
  const keyRef = useRef<string>(createClientIdempotencyKey(scope));

  const getKey = useCallback(() => {
    if (!keyRef.current) {
      keyRef.current = createClientIdempotencyKey(scope);
    }
    return keyRef.current;
  }, [scope]);

  const rotateKey = useCallback(() => {
    keyRef.current = createClientIdempotencyKey(scope);
    return keyRef.current;
  }, [scope]);

  return { getKey, rotateKey };
}
