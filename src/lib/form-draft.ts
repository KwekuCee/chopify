import { useCallback, useEffect, useRef, useState } from "react";

export const FORM_DRAFT_PREFIX = "chopify_draft:";

const SENSITIVE_KEY_PATTERN =
  /(pass(word|code)?|otp|pin|card|cvv|cvc|pan|secret|token|auth|momo_?pin|handover_?code)/i;

export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

function getBrowserStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function isSensitiveDraftField(key: string): boolean {
  return SENSITIVE_KEY_PATTERN.test(key);
}

/**
 * Strips any sensitive fields (passwords, OTPs, PINs, card numbers, secrets)
 * recursively before a form draft can ever be persisted to storage.
 */
export function sanitizeDraftPayload<T extends Record<string, unknown>>(payload: T): Partial<T> {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (isSensitiveDraftField(key)) continue;
    if (value === undefined) continue;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      clean[key] = sanitizeDraftPayload(value as Record<string, unknown>);
    } else {
      clean[key] = value;
    }
  }
  return clean as Partial<T>;
}

export function buildDraftStorageKey(draftId: string): string {
  return `${FORM_DRAFT_PREFIX}${draftId}`;
}

export function loadFormDraft<T extends Record<string, unknown>>(
  draftId: string,
  storage: StorageLike | null = getBrowserStorage(),
): Partial<T> | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(buildDraftStorageKey(draftId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return sanitizeDraftPayload(parsed as Record<string, unknown>) as Partial<T>;
  } catch {
    return null;
  }
}

export function saveFormDraft<T extends Record<string, unknown>>(
  draftId: string,
  payload: T,
  storage: StorageLike | null = getBrowserStorage(),
): void {
  if (!storage) return;
  try {
    const sanitized = sanitizeDraftPayload(payload);
    const hasMeaningfulValue = Object.values(sanitized).some((v) => {
      if (typeof v === "string") return v.trim().length > 0;
      if (typeof v === "boolean") return v;
      if (typeof v === "number") return Number.isFinite(v) && v !== 0;
      if (Array.isArray(v)) return v.length > 0;
      return Boolean(v);
    });
    const key = buildDraftStorageKey(draftId);
    if (!hasMeaningfulValue) {
      storage.removeItem(key);
      return;
    }
    storage.setItem(key, JSON.stringify(sanitized));
  } catch {
    // Ignore quota or private-browsing storage errors.
  }
}

export function clearFormDraft(
  draftId: string,
  storage: StorageLike | null = getBrowserStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(buildDraftStorageKey(draftId));
  } catch {
    // Ignore storage errors.
  }
}

/**
 * Removes every Chopify form draft from storage (called on sign-out).
 */
export function clearAllFormDrafts(storage: StorageLike | null = getBrowserStorage()): number {
  if (!storage) return 0;
  const keysToDelete: string[] = [];
  try {
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i);
      if (k && k.startsWith(FORM_DRAFT_PREFIX)) {
        keysToDelete.push(k);
      }
    }
    for (const key of keysToDelete) {
      storage.removeItem(key);
    }
  } catch {
    // Ignore storage errors.
  }
  return keysToDelete.length;
}

/**
 * Persists a non-sensitive form draft to localStorage across back navigation,
 * refresh, and mobile app switching. Sensitive keys are stripped automatically.
 */
export function useFormDraftPersistence<T extends Record<string, unknown>>(
  draftId: string,
  values: T,
  enabled = true,
): { clearDraft: () => void } {
  const mountedRef = useRef(false);

  useEffect(() => {
    if (!enabled) return;
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    saveFormDraft(draftId, values);
  }, [draftId, enabled, values]);

  const clearDraft = useCallback(() => {
    clearFormDraft(draftId);
  }, [draftId]);

  return { clearDraft };
}

/**
 * Convenience state hook backed by a sanitized localStorage draft.
 */
export function useDraftState<T extends Record<string, unknown>>(
  draftId: string,
  defaults: T,
  enabled = true,
) {
  const [state, setState] = useState<T>(() => {
    if (!enabled) return defaults;
    const saved = loadFormDraft<T>(draftId);
    if (!saved) return defaults;
    return { ...defaults, ...saved };
  });

  const defaultsRef = useRef(defaults);
  defaultsRef.current = defaults;

  useFormDraftPersistence(draftId, state, enabled);

  const patch = useCallback((partial: Partial<T>) => {
    setState((prev) => ({ ...prev, ...partial }));
  }, []);

  const resetDraft = useCallback(
    (nextValues?: T) => {
      clearFormDraft(draftId);
      setState(nextValues ?? defaultsRef.current);
    },
    [draftId],
  );

  return { state, setState, patch, resetDraft };
}
