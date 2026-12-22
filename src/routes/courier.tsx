import { createFileRoute } from "@tanstack/react-router";
import { pageHead } from "@/lib/catalog";
import { CourierPortal } from "@/components/chopgate/courier-portal";

export const Route = createFileRoute("/courier")({
  head: () =>
    pageHead(
      "Courier dispatch portal",
      "Receive instant order SMS alerts, accept gate or office delivery runs, notify customers on arrival, verify 4-digit handover codes, and manage Courier Credit.",
      undefined,
      "/courier",
      { noindex: true },
    ),
  component: CourierPortal,
});
