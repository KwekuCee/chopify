import { lazy, type ComponentType } from "react";
import { isChunkLoadErrorMessage } from "./app-update.ts";

/**
 * Retries a dynamic module import once on transient fetch/chunk errors
 * (for example, during a dev-server restart or brief mobile network drop).
 */
export async function importWithRetry<T>(
  importer: () => Promise<T>,
  retries = 1,
  delayMs = 300,
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await importer();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error ?? "");
      if (attempt >= retries || !isChunkLoadErrorMessage(message)) {
        throw error;
      }
      attempt += 1;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyWithRetry<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
) {
  return lazy(() => importWithRetry(importer));
}
