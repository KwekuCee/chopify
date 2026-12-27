import { defineConfig } from "@lovable.dev/vite-tanstack-config";

const isDevCommand = process.argv.some((arg) => arg === "dev" || arg === "serve");
const appBuildId = isDevCommand
  ? "dev"
  : process.env["APP_BUILD_ID"]?.trim() ||
    process.env["VERCEL_DEPLOYMENT_ID"]?.trim() ||
    process.env["VERCEL_GIT_COMMIT_SHA"]?.trim() ||
    `build-${Date.now()}`;

// The Lovable wrapper owns the framework plugins and deployable Worker output.
export default defineConfig({
  tanstackStart: {
    client: { entry: "client" },
    server: { entry: "server" },
  },
  vite: {
    define: {
      __APP_BUILD_ID__: JSON.stringify(appBuildId),
    },
    server: {
      allowedHosts: true,
      hmr: false,
      watch: {
        ignored: ["**/.data/**", "**/.output/**", "**/.tanstack/**", "**/.playwright-cli/**"],
      },
      warmup: {
        clientFiles: [
          "./src/client.tsx",
          "./src/router.tsx",
          "./src/routes/__root.tsx",
          "./src/routes/courier.tsx",
          "./src/routes/vendor.tsx",
          "./src/routes/admin.tsx",
        ],
      },
    },
    optimizeDeps: {
      exclude: ["sharp", "web-push"],
      include: [
        "@radix-ui/react-alert-dialog",
        "@radix-ui/react-dialog",
        "@radix-ui/react-dropdown-menu",
        "@radix-ui/react-slot",
        "@supabase/supabase-js",
        "@tanstack/history",
        "@tanstack/react-query",
        "@tanstack/react-router",
        "@tanstack/react-store",
        "@vis.gl/react-google-maps",
        "class-variance-authority",
        "clsx",
        "cookie-es",
        "framer-motion",
        "lucide-react",
        "qrcode",
        "seroval",
        "seroval-plugins/web",
        "sonner",
        "tailwind-merge",
        "zod",
      ],
    },
  },
});
