import { createFileRoute, Link } from "@tanstack/react-router";
import { Utensils, Bike, MapPin, ArrowRight } from "lucide-react";
import { BRAND_NAME, foodImages, pageHead } from "@/lib/catalog";
import { buildBreadcrumbJsonLd, buildFaqPageJsonLd, CHOPIFY_FAQ_ITEMS } from "@/lib/seo";

export const Route = createFileRoute("/how-it-works")({
  head: () =>
    pageHead(
      `How ${BRAND_NAME} Works · Accra Lunch Batch Ordering`,
      "Pre-order fresh Ghanaian lunch before 11:30 AM at walk-in shop prices for 12:30 PM delivery to Parliament House, Ministries, Osu, and Ridge.",
      foodImages["waakye"],
      "/how-it-works",
      {
        jsonLd: [
          buildFaqPageJsonLd(CHOPIFY_FAQ_ITEMS),
          buildBreadcrumbJsonLd([
            { name: "Home", path: "/" },
            { name: "How It Works", path: "/how-it-works" },
          ]),
        ],
      },
    ),
  component: How,
});

function How() {
  return (
    <div className="simple-page">
      <span className="eyebrow">LESS WALKING. MORE LUNCH.</span>
      <h1>A better lunch break, in three steps.</h1>
      <div className="how-grid">
        {[
          {
            Icon: Utensils,
            title: "Pick something good.",
          },
          {
            Icon: Bike,
            title: "One run. Fresh lunch.",
          },
          {
            Icon: MapPin,
            title: "Meet us at the gate.",
          },
        ].map(({ Icon, title }, i) => (
          <article key={title}>
            <span className="soft-icon">
              <Icon />
            </span>
            <small>0{i + 1}</small>
            <h2>{title}</h2>
          </article>
        ))}
      </div>
      <section className="faq-list" aria-label="Common lunch delivery questions">
        <h2>Quick answers</h2>
        {CHOPIFY_FAQ_ITEMS.map(({ question, answer }) => (
          <details key={question}>
            <summary>{question}</summary>
            <p>{answer}</p>
          </details>
        ))}
      </section>
      <Link to="/" className="primary-button">
        Explore the kitchens
        <ArrowRight size={18} />
      </Link>
    </div>
  );
}
