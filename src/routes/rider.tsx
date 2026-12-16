import { createFileRoute } from "@tanstack/react-router";
import { pageHead } from "@/lib/catalog";
import { CourierPortal } from "@/components/chopgate/courier-portal";

export const Route = createFileRoute("/rider")({
  head: () =>
    pageHead(
      "Courier dispatch portal",
      "Preview assigned Parliament House gate runs, 4-digit handover verification, Courier Credit, and cash limits.",
    ),
  component: CourierPortal,
});
