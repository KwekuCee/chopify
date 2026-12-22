import { createFileRoute, redirect } from "@tanstack/react-router";
import { pageHead } from "@/lib/catalog";

export const Route = createFileRoute("/rider")({
  beforeLoad: () => {
    throw redirect({ to: "/courier", replace: true });
  },
  head: () =>
    pageHead(
      "Courier dispatch portal",
      "Redirecting to the Chopify courier dispatch portal.",
      undefined,
      "/rider",
      { noindex: true },
    ),
  component: () => null,
});
