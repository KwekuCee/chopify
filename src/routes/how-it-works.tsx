import { createFileRoute, Link } from "@tanstack/react-router";
import { Utensils, Bike, MapPin, ArrowRight } from "lucide-react";
import { BRAND_NAME, pageHead } from "@/lib/catalog";
export const Route = createFileRoute("/how-it-works")({
  head: () =>
    pageHead(
      `How ${BRAND_NAME} works`,
      "Choose a local lunch, pre-order before 11:30 and meet your courier at Parliament House main gate.",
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
        Pay food directly to the vendor by MoMo, or cash to the courier where available. No platform
        fee. Current screens are a pilot preview; no real lunch is dispatched.
      </div>
      <Link to="/" className="primary-button">
        Explore the kitchens
        <ArrowRight size={18} />
      </Link>
    </div>
  );
}
