import { defineConfig } from "@lovable.dev/vite-tanstack-config";

// The Lovable wrapper owns the framework plugins and deployable Worker output.
export default defineConfig({
  tanstackStart: {
    client: { entry: "client" },
    server: { entry: "server" },
  },
  vite: {
    server: {
      allowedHosts: [".run.app"],
    },
    optimizeDeps: {
      exclude: ["sharp", "web-push"],
      include: [
        "@radix-ui/react-alert-dialog",
        "@radix-ui/react-dialog",
        "@radix-ui/react-dropdown-menu",
        "@radix-ui/react-slot",
        "@supabase/supabase-js",
        "@tanstack/react-query",
        "@tanstack/react-router",
        "@vis.gl/react-google-maps",
        "class-variance-authority",
        "clsx",
        "framer-motion",
        "lucide-react",
        "qrcode",
        "sonner",
        "tailwind-merge",
        "zod",
      ],
    },
  },
});
