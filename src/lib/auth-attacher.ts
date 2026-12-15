import { createMiddleware } from "@tanstack/react-start";
import { getMemoryAuthToken } from "./auth-memory";

export const attachChopifyAuth = createMiddleware({ type: "function" }).client(async ({ next }) => {
  const token = getMemoryAuthToken();
  return next({
    headers: token ? { "X-Chopify-Auth": `Bearer ${token}` } : {},
  });
});
