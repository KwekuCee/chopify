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
      <p className="page-intro">We bring local kitchens closer. Without changing their prices.</p>
      <div className="how-grid">
        {[
          {
            Icon: Utensils,
            title: "Pick something good.",
            text: "Choose one local kitchen and add your favourites. Pre-order before the 11:30 AM cut-off.",
          },
          {
            Icon: Bike,
            title: "One run. Fresh lunch.",
            text: "The kitchen cooks your order with the lunch batch. Your courier picks it up for the scheduled run.",
          },
          {
            Icon: MapPin,
            title: "Meet us at the gate.",
            text: "Collect at 12:30 PM at Parliament House main gate. Show your four-digit code and pay GH¢5.00 cash to your courier (or pooled rates of GH¢8.00 / GH¢7.00 / GH¢6.00 outside the 12–1 PM break).",
          },
        ].map(({ Icon, title, text }, i) => (
          <article key={title}>
            <span className="soft-icon">
              <Icon />
            </span>
            <small>0{i + 1}</small>
            <h2>{title}</h2>
            <p>{text}</p>
          </article>
        ))}
      </div>
      <div className="checkout-info">
        Pay food via instant Mobile Money PIN prompt (MTN, Telecel, AT), card via KoraPay, or Cash
        on Delivery up to GH¢300.00—with zero customer platform fee. Need something off-menu?
        Request a Custom Order for an itemized kitchen quote. Ordering from an outside vendor? Book
        a flat GH¢7.00 Blue Gate Pickup from My Account.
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
