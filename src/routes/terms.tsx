import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Bike, Headphones, MessageCircle, Scale, Store, Utensils } from "lucide-react";
import { BRAND_NAME, foodImages, pageHead } from "@/lib/catalog";
import { useChopGate } from "@/components/chopgate/provider";
import { buildBreadcrumbJsonLd } from "@/lib/seo";
import { buildSupportWhatsappUrl, SUPPORT_WHATSAPP_DISPLAY } from "@/lib/whatsapp";
import {
  BLUE_GATE_PICKUP_FEE_PESEWAS,
  COURIER_PROBATION_COD_CAP_PESEWAS,
  COURIER_PROBATION_DROPS_LIMIT,
  DEFAULT_VENDOR_COMMISSION_BPS,
  DELIVERY_FEE_PESEWAS,
  MAX_COURIER_TIP_PESEWAS,
  MIN_COURIER_TIP_PESEWAS,
  RIDER_CASH_CAP_PESEWAS,
  RIDER_MIN_ONLINE_PESEWAS,
  RIDER_SERVICE_CHARGE_PESEWAS,
  money,
} from "@/lib/money";

export const Route = createFileRoute("/terms")({
  head: () =>
    pageHead(
      "Terms of Service · Accra Lunch Delivery Rules",
      `Ordering cut-off times, GH¢5.00 break delivery fees, cash caps, kitchen price parity, and partner terms for ${BRAND_NAME} in Accra, Ghana.`,
      foodImages["jollof"],
      "/terms",
      {
        jsonLd: [
          buildBreadcrumbJsonLd([
            { name: "Home", path: "/" },
            { name: "Terms of Service", path: "/terms" },
          ]),
        ],
      },
    ),
  component: TermsOfServicePage,
});

function TermsOfServicePage() {
  const { openSupportModal } = useChopGate();
  return (
    <div className="simple-page legal-page">
      <header className="legal-header">
        <span className="eyebrow">PLATFORM STANDARDS &amp; OPERATING RULES</span>
        <h1>Terms of Service</h1>
        <p className="page-intro">
          Clear rules governing lunch pre-orders, courier dispatch wallets, kitchen price parity,
          and platform operations on {BRAND_NAME}.
        </p>
        <p className="legal-meta">
          11:30 AM cut-off · 12:30 PM handover · {money(DELIVERY_FEE_PESEWAS)} standard break
          delivery · {money(RIDER_MIN_ONLINE_PESEWAS)} min courier deposit
        </p>
      </header>

      <div className="legal-summary-grid">
        <article className="checkout-section legal-stat">
          <span className="legal-number">Lunch batch</span>
          <strong className="tabular-nums">11:30 AM → 12:30 PM</strong>
          <p>Pre-orders freeze at 11:30 AM for coordinated 12:30 PM handover.</p>
        </article>
        <article className="checkout-section legal-stat">
          <span className="legal-number">Standard delivery</span>
          <strong className="tabular-nums">{money(DELIVERY_FEE_PESEWAS)}</strong>
          <p>
            Break-window delivery fee; cash-on-delivery capped at {money(RIDER_CASH_CAP_PESEWAS)}.
          </p>
        </article>
        <article className="checkout-section legal-stat">
          <span className="legal-number">Courier online min</span>
          <strong className="tabular-nums">{money(RIDER_MIN_ONLINE_PESEWAS)}</strong>
          <p>
            Available credit required to go online; {money(RIDER_SERVICE_CHARGE_PESEWAS)} per drop.
          </p>
        </article>
        <article className="checkout-section legal-stat">
          <span className="legal-number">Vendor commission</span>
          <strong className="tabular-nums">
            {Number((DEFAULT_VENDOR_COMMISSION_BPS / 100).toFixed(2))}%
          </strong>
          <p>Standard food-sale commission (8%–15% by partner tier) with walk-in price parity.</p>
        </article>
      </div>

      <div className="legal-sections">
        <section className="checkout-section legal-card">
          <div className="legal-card-head">
            <span className="soft-icon">
              <Utensils size={18} />
            </span>
            <div>
              <span className="legal-number">Role 01 · Customers</span>
              <h2>Customer ordering &amp; collection</h2>
              <p className="legal-summary">
                Predictable batch scheduling, transparent fees, and verified handovers.
              </p>
            </div>
          </div>
          <ul className="legal-list">
            <li>
              <strong>Pre-order cut-off:</strong> Lunch orders for the scheduled 12:30 PM batch must
              be placed before the 11:30 AM cut-off. Orders cannot be modified after kitchen prep
              freezes at 11:30 AM.
            </li>
            <li>
              <strong>Delivery fees &amp; Blue Gate pickups:</strong> Standard delivery during the
              12:00 PM – 1:00 PM lunch break is {money(DELIVERY_FEE_PESEWAS)} per order. Deliveries
              outside the break window follow pooled per-person rates (1–3 orders: GH¢8.00 each; 4–6
              orders: GH¢7.00 each; 7+ orders: GH¢6.00 each). Outside-vendor pickups dropped at
              Parliament&apos;s Blue Gate carry a flat {money(BLUE_GATE_PICKUP_FEE_PESEWAS)} courier
              pickup fee. There is no customer platform fee.
            </li>
            <li>
              <strong>Cash-on-delivery cap &amp; optional courier tips:</strong> Cash food orders
              are capped at {money(RIDER_CASH_CAP_PESEWAS)} per order. Orders above{" "}
              {money(RIDER_CASH_CAP_PESEWAS)} require Moolre MoMo or card prepayment. After
              delivery, customers may optionally tip their courier between{" "}
              {money(MIN_COURIER_TIP_PESEWAS)} and {money(MAX_COURIER_TIP_PESEWAS)} via Mobile Money
              or Moolre (100% goes to the courier).
            </li>
            <li>
              <strong>Mandatory 4-digit handover code:</strong> You must present your 4-digit order
              handover code to the courier at collection to confirm delivery and release order
              completion.
            </li>
            <li>
              <strong>Server-verified pricing &amp; live alerts:</strong> All order totals, item
              availability, order numbers, and handover codes are verified server-side when you
              place an order. If you enable browser notifications on your device, live tracking
              updates continue across each kitchen and dispatch stage—even if you sign out—until
              your order is delivered or cancelled.
            </li>
            <li>
              <strong>Account closure &amp; data retention:</strong> Requesting account deletion
              removes access after Coordinator review within 7 business days. Identity verification
              records and delivery proof photos are handled strictly according to our Privacy Policy
              and the Ghana Data Protection Act, 2012 (Act 843).
            </li>
          </ul>
        </section>

        <section className="checkout-section legal-card">
          <div className="legal-card-head">
            <span className="soft-icon">
              <Bike size={18} />
            </span>
            <div>
              <span className="legal-number">Role 02 · Couriers</span>
              <h2>Courier wallet, dispatch &amp; remittance</h2>
              <p className="legal-summary">
                Verified identity, funded dispatch credit, and strict cash accountability.
              </p>
            </div>
          </div>
          <ul className="legal-list">
            <li>
              <strong>Minimum online deposit:</strong> Approved couriers must hold at least{" "}
              {money(RIDER_MIN_ONLINE_PESEWAS)} in available Courier Credit to go online and claim
              dispatch runs.
            </li>
            <li>
              <strong>Platform service charge:</strong> {money(RIDER_SERVICE_CHARGE_PESEWAS)} is
              reserved and settled from Courier Credit per completed drop. On standard{" "}
              {money(DELIVERY_FEE_PESEWAS)} break drops, the courier retains GH¢3.50 net per drop.
            </li>
            <li>
              <strong>Handover verification lockout:</strong> Entering an incorrect 4-digit handover
              code three times locks the order handover and notifies Coordinator Operations for
              manual verification.
            </li>
            <li>
              <strong>New-courier probation:</strong> For their first{" "}
              {COURIER_PROBATION_DROPS_LIMIT} completed drops, new couriers are limited to gate
              handovers only (no office-floor deliveries), a maximum of 2 orders per run, and a{" "}
              {money(COURIER_PROBATION_COD_CAP_PESEWAS)} cash-on-delivery cap before graduating to
              the standard {money(RIDER_CASH_CAP_PESEWAS)} cap.
            </li>
            <li>
              <strong>Cash-on-delivery remittance:</strong> Couriers may never hold more than{" "}
              {money(RIDER_CASH_CAP_PESEWAS)} in cumulative unremitted vendor cash and must settle
              all collected food cash with partner kitchens before accepting additional COD runs.
            </li>
          </ul>
        </section>

        <section className="checkout-section legal-card">
          <div className="legal-card-head">
            <span className="soft-icon">
              <Store size={18} />
            </span>
            <div>
              <span className="legal-number">Role 03 · Vendors</span>
              <h2>Partner kitchens, parity &amp; billing</h2>
              <p className="legal-summary">
                Walk-in counter prices paired with scheduled batch predictability.
              </p>
            </div>
          </div>
          <ul className="legal-list">
            <li>
              <strong>Platform commission:</strong> Partner kitchens pay a standard{" "}
              {Number((DEFAULT_VENDOR_COMMISSION_BPS / 100).toFixed(2))}% platform commission (or
              their agreed partner tier up to 15%) on completed food subtotals—deducted at source on
              Moolre next-day payouts or billed weekly for direct Cash/MoMo orders. Delivery fees
              are excluded, and Chopify absorbs all platform promo/referral discounts and Moolre
              gateway fees.
            </li>
            <li>
              <strong>Menu price parity commitment:</strong> Listed dish prices on {BRAND_NAME} must
              match the kitchen’s regular walk-in shop prices without inflation or hidden
              surcharges.
            </li>
            <li>
              <strong>11:30 AM prep freeze:</strong> Menus, availability flags, and batch pricing
              lock at 11:30 AM so confirmed lunch orders are fulfilled cleanly on schedule.
            </li>
          </ul>
        </section>

        <section className="checkout-section legal-card">
          <div className="legal-card-head">
            <span className="soft-icon">
              <Scale size={18} />
            </span>
            <div>
              <span className="legal-number">Section 04 · Jurisdiction</span>
              <h2>Governing Law</h2>
              <p className="legal-summary">Applicable legal framework across all platform roles.</p>
            </div>
          </div>
          <ul className="legal-list">
            <li>
              These Terms of Service, together with our{" "}
              <Link
                to="/privacy"
                className="underline underline-offset-2 text-foreground font-medium"
              >
                Privacy Policy
              </Link>{" "}
              and partner onboarding agreements, are governed by and construed in accordance with
              the <strong>Laws of the Republic of Ghana</strong>.
            </li>
            <li>
              Disputes relating to order fulfilment, courier ledger settlements, or vendor billing
              may first be escalated via the{" "}
              <Link to="/help" className="underline underline-offset-2 text-foreground font-medium">
                {BRAND_NAME} Help &amp; Support Desk
              </Link>{" "}
              for Coordinator Operations review.
            </li>
          </ul>
        </section>
      </div>

      <section className="checkout-section legal-footer-callout">
        <div>
          <h2>Need clarification on a policy?</h2>
          <p className="page-intro">
            Review how {BRAND_NAME} handles personal data or reach out to Coordinator support.
          </p>
        </div>
        <div className="ops-actions flex-wrap">
          <button
            type="button"
            className="primary-button"
            onClick={() => openSupportModal("general")}
          >
            <Headphones size={16} />
            Contact Support
          </button>
          <a
            href={buildSupportWhatsappUrl(
              "Hi Chopify Support, I have a question about your Terms of Service.",
            )}
            target="_blank"
            rel="noreferrer"
            className="outline-button"
          >
            <MessageCircle size={16} />
            WhatsApp Support ({SUPPORT_WHATSAPP_DISPLAY})
          </a>
          <Link to="/privacy" className="outline-button">
            Read Privacy Policy
            <ArrowRight size={16} />
          </Link>
          <Link to="/help" className="outline-button">
            Help &amp; FAQ
          </Link>
          <Link to="/" className="outline-button">
            Back to Kitchens
          </Link>
        </div>
      </section>
    </div>
  );
}
