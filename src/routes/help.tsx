import { createFileRoute } from "@tanstack/react-router";
import { BRAND_NAME, pageHead } from "@/lib/catalog";
export const Route = createFileRoute("/help")({
  head: () =>
    pageHead(
      "A little help with lunch",
      `Answers about lunch slots, gate collection, shop prices and the ${BRAND_NAME} pilot preview.`,
    ),
  component: Help,
});
function Help() {
  return (
    <div className="simple-page">
      <span className="eyebrow">WE’RE HERE TO MAKE LUNCH EASY</span>
      <h1>Need a hand?</h1>
      <p className="page-intro">A few things worth knowing before your first lunch.</p>
      <div className="faq-list">
        {[
          [
            `Is ${BRAND_NAME} taking real orders?`,
            "Not yet. This version lets you explore sample kitchens and save preview orders. No money is collected, and no vendor or rider is notified.",
          ],
          [
            "What time do I collect my lunch?",
            "The planned lunch handover is 12:30 PM, with orders closing at 11:30 AM. Live opening dates and slot availability will be confirmed for the pilot.",
          ],
          [
            "Who do I pay?",
            "Food is paid directly to the vendor by MoMo, or in cash to the rider where offered. The GH¢4.00 delivery fee is always cash to your rider. There is no customer platform fee.",
          ],
          [
            "Where do I meet my rider?",
            "The planned pilot handover point is Parliament House main gate, subject to administration and security approval.",
          ],
          [
            "Can I order from two kitchens?",
            "Each order is from one kitchen. Clear your basket before choosing a different one.",
          ],
          [
            "How can I contact support?",
            "A verified support number and WhatsApp service will be added before live launch. Please do not send payment to any sample kitchen.",
          ],
        ].map(([q, a]) => (
          <details key={q}>
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      </div>
    </div>
  );
}
