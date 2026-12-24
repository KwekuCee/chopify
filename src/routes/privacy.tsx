import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight,
  CreditCard,
  Database,
  FileCheck2,
  Headphones,
  Lock,
  MessageCircle,
  ShieldCheck,
} from "lucide-react";
import { BRAND_NAME, foodImages, pageHead } from "@/lib/catalog";
import { RIDER_CASH_CAP_PESEWAS, money } from "@/lib/money";
import { useChopGate } from "@/components/chopgate/provider";
import { buildBreadcrumbJsonLd } from "@/lib/seo";
import { buildSupportWhatsappUrl, SUPPORT_WHATSAPP_DISPLAY } from "@/lib/whatsapp";

export const Route = createFileRoute("/privacy")({
  head: () =>
    pageHead(
      "Privacy Policy · Ghana Data Protection Act (Act 843)",
      `How ${BRAND_NAME} protects customer, partner kitchen, and courier data for lunch delivery across Accra under the Ghana Data Protection Act, 2012.`,
      foodImages["jollof"],
      "/privacy",
      {
        jsonLd: [
          buildBreadcrumbJsonLd([
            { name: "Home", path: "/" },
            { name: "Privacy Policy", path: "/privacy" },
          ]),
        ],
      },
    ),
  component: PrivacyPolicyPage,
});

const PRIVACY_SECTIONS = [
  {
    number: "01",
    Icon: Database,
    title: "Data we collect",
    summary:
      "Only what is needed to verify accounts, cook lunch, and reach the right gate or office.",
    bullets: [
      "Account identity & OTP verification: your full name and Ghanaian phone number verified via mNotify BMS SMS and WhatsApp (WasenderAPI) one-time passcodes (OTP).",
      "Email notifications: your email address when added for permanent access, password recovery, and Resend transactional welcome and order alerts.",
      "Web Push device subscriptions: when you enable browser alerts, your device's encrypted push endpoint and public keys are stored so live order progress updates can reach your device even when signed out. Active order tracking alerts stay pinned until the order is marked delivered or cancelled, and you can disable alerts on any device at any time.",
      "Delivery drop details: your selected handover gate or office building, floor, room number, and contact number for dispatch.",
      "Partner verification: Ghana Card details, liveness verification status, kitchen street location, delivery handover proof photos, and Mobile Money payout accounts for vendors and couriers.",
    ],
  },
  {
    number: "02",
    Icon: FileCheck2,
    title: "How we use your data",
    summary: "Operational dispatch, delivery verification, and transparent settlement accounting.",
    bullets: [
      "Coordinating lunch batch preparation before the 11:30 AM cut-off and dispatching runs for the 12:30 PM handover window.",
      "Sending live order status updates, ready-for-pickup courier alerts, and arrival confirmations via persistent Web Push alerts, SMS, WhatsApp, and verified email.",
      "Generating and validating single-use 4-digit handover codes between customer and courier at collection.",
      "Maintaining immutable Courier Credit ledgers, vendor weekly commission statements, and cash-on-delivery settlement audits.",
    ],
  },
  {
    number: "03",
    Icon: CreditCard,
    title: "Payment privacy",
    summary: "No card numbers or mobile money PINs are stored on Chopify servers.",
    bullets: [
      "Mobile Money (MoMo) and card transactions are processed externally through Moolre’s encrypted payment checkout.",
      `Cash-on-delivery orders remain strictly capped at ${money(RIDER_CASH_CAP_PESEWAS)} per order and per active courier run.`,
      "Chopify stores transaction references, settlement amounts in integer pesewas, and payment status only—never financial PINs, CVVs, or wallet secrets.",
    ],
  },
  {
    number: "04",
    Icon: Lock,
    title: "Analytics, storage & retention",
    summary: "Minimal operational storage with strict retention timelines.",
    bullets: [
      "Essential browser storage keeps your signed-in role session, active basket, and chosen delivery point intact across page loads.",
      "Notification delivery logs mask phone numbers and email addresses before storage and keep only delivery status metadata for operational troubleshooting.",
      "Partner Ghana Card verification records and courier handover proof photos are retained only for active compliance, dispute resolution, and safety audits, then deleted or anonymised within 90 days after account closure unless Ghanaian law requires longer financial retention.",
      "First-party operational health metrics are retained for up to 90 days. Chopify uses zero third-party advertising cookies, behavioural ad pixels, or cross-site tracking brokers.",
    ],
  },
  {
    number: "05",
    Icon: ShieldCheck,
    title: "Your rights & contact",
    summary: "Protected under the Ghana Data Protection Act, 2012 (Act 843).",
    bullets: [
      "Access & portability: download a full JSON copy of your profile, saved orders, and preview orders at any time from My Account.",
      "Correction & deletion: update inaccurate phone, drop point, or profile records directly, or submit an account deletion request in My Account. Coordinator Operations reviews deletion requests within 7 business days and completes eligible personal-data erasure within 30 days.",
      "Push controls: revoke Web Push notifications immediately from Account, Orders, Vendor, or Courier settings—or through your browser's site permissions.",
      "Support channel: submit any privacy request, correction notice, or compliance question through our Help & Support desk.",
    ],
  },
];

function PrivacyPolicyPage() {
  const { openSupportModal } = useChopGate();
  return (
    <div className="simple-page legal-page">
      <header className="legal-header">
        <span className="eyebrow">GHANA DATA PROTECTION ACT, 2012 (ACT 843)</span>
        <h1>Privacy Policy</h1>
        <p className="page-intro">
          How {BRAND_NAME} collects, protects, and uses personal data for customers, partner
          kitchens, and dispatch couriers across Ghana.
        </p>
        <p className="legal-meta">
          Applies to Customer, Vendor, Courier &amp; Operations portals · Zero third-party ad
          trackers · Retention audited under Act 843
        </p>
      </header>

      <div className="legal-sections">
        {PRIVACY_SECTIONS.map(({ number, Icon, title, summary, bullets }) => (
          <section key={number} className="checkout-section legal-card">
            <div className="legal-card-head">
              <span className="soft-icon">
                <Icon size={18} />
              </span>
              <div>
                <span className="legal-number">Section {number}</span>
                <h2>{title}</h2>
                <p className="legal-summary">{summary}</p>
              </div>
            </div>
            <ul className="legal-list">
              {bullets.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <section className="checkout-section legal-footer-callout">
        <div>
          <h2>Questions or data deletion requests?</h2>
          <p className="page-intro">
            Export your order records in My Account or open a privacy request with our support team.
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
            href={buildSupportWhatsappUrl("Hi Chopify Support, I have a privacy or data question.")}
            target="_blank"
            rel="noreferrer"
            className="outline-button"
          >
            <MessageCircle size={16} />
            WhatsApp Support ({SUPPORT_WHATSAPP_DISPLAY})
          </a>
          <Link to="/account" className="outline-button">
            My Account &amp; Data Export
            <ArrowRight size={16} />
          </Link>
          <Link to="/terms" className="outline-button">
            Read Terms of Service
          </Link>
        </div>
      </section>
    </div>
  );
}
