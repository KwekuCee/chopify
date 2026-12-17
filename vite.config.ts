import { defineConfig } from "@lovable.dev/vite-tanstack-config";

// The Lovable wrapper owns the framework plugins and deployable Worker output.
export default defineConfig({
  tanstackStart: {
    server: { entry: "server" },
  },
});
