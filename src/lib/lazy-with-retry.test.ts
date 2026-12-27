import assert from "node:assert/strict";
import test from "node:test";
import { importWithRetry } from "./lazy-with-retry.ts";

test("importWithRetry recovers from a transient dynamic import failure", async () => {
  let calls = 0;
  const result = await importWithRetry(
    async () => {
      calls += 1;
      if (calls === 1) {
        throw new TypeError(
          "Failed to fetch dynamically imported module: https://example.com/src/routes/courier.tsx?tsr-split=component",
        );
      }
      return { ok: true };
    },
    1,
    5,
  );
  assert.deepEqual(result, { ok: true });
  assert.equal(calls, 2);
});

test("importWithRetry does not retry non-chunk errors", async () => {
  let calls = 0;
  await assert.rejects(
    importWithRetry(
      async () => {
        calls += 1;
        throw new Error("Syntax error in component");
      },
      2,
      5,
    ),
    /Syntax error in component/,
  );
  assert.equal(calls, 1);
});

test("importWithRetry propagates error when retries are exhausted", async () => {
  let calls = 0;
  await assert.rejects(
    importWithRetry(
      async () => {
        calls += 1;
        throw new TypeError("Failed to fetch dynamically imported module: /assets/x.js");
      },
      1,
      5,
    ),
    /Failed to fetch dynamically imported module/,
  );
  assert.equal(calls, 2);
});
