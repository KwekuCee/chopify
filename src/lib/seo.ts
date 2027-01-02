/**
 * Pure SEO and AEO (Answer Engine Optimization) metadata and Schema.org JSON-LD helpers.
 * Kept framework-agnostic so both TanStack Start routes and Node unit tests can import it directly.
 */

import { buildSupportWhatsappUrl, SUPPORT_WHATSAPP_NUMBER } from "./whatsapp";

export const SITE_URL = "https://chopify.shop";
export const DEFAULT_BRAND_NAME = "Chopify";

export interface FaqItem {
  question: string;
  answer: string;
}

export const CHOPIFY_FAQ_ITEMS: FaqItem[] = [
  {
    question: "What is the ordering cut-off time for Chopify lunch?",
    answer:
      "Orders must be placed before 11:30 AM on weekdays (Monday to Friday, Africa/Accra GMT) so partner kitchens can prepare batches fresh.",
  },
  {
    question: "When and where is lunch delivered?",
    answer:
      "Scheduled lunch batches target the 12:30 PM handover at Parliament House in Accra. Check the available delivery destination and time at checkout; preparation and delivery times may vary.",
  },
  {
    question: "How much does Chopify charge for delivery?",
    answer:
      "Delivery is a flat GH¢5.00 per order during the 12:00 PM – 1:00 PM lunch break, with pooled per-person rates of GH¢8.00 (1–3 orders), GH¢7.00 (4–6 orders), and GH¢6.00 (7+ orders) outside the break window. There is no customer platform fee.",
  },
  {
    question: "How can I pay for my order?",
    answer:
      "Choose from the payment options shown at checkout, including Mobile Money and cash where available. Cash food orders are limited to GH¢300.00. Only a confirmed payment counts as paid.",
  },
  {
    question: "How do I track my order or verify handover?",
    answer:
      "Open Orders to follow kitchen preparation and delivery status. Present your secure 4-digit handover code to the courier when collecting your food. SMS, WhatsApp, email, and Web Push notifications depend on your settings, browser permission, and service availability.",
  },
];

export const ACCRA_SERVICE_AREAS = ["Parliament House, Accra"];

export function toAbsoluteUrl(pathOrUrl?: string): string | undefined {
  const clean = pathOrUrl?.trim();
  if (!clean) return undefined;
  if (clean.startsWith("https://") || clean.startsWith("http://")) {
    return clean;
  }
  if (clean.startsWith("/")) {
    return `${SITE_URL}${clean}`;
  }
  return `${SITE_URL}/${clean}`;
}

export function buildCanonicalUrl(path?: string): string {
  const clean = path?.trim() ?? "";
  if (!clean || clean === "/") {
    return `${SITE_URL}/`;
  }
  const pathOnly = clean.split(/[?#]/, 1)[0] ?? "/";
  const withLeadingSlash = pathOnly.startsWith("/") ? pathOnly : `/${pathOnly}`;
  const withoutTrailingSlash =
    withLeadingSlash.length > 1 ? withLeadingSlash.replace(/\/+$/, "") : withLeadingSlash;
  return `${SITE_URL}${withoutTrailingSlash}`;
}

export type HeadMetaEntry =
  { title: string } | { name: string; content: string } | { property: string; content: string };

export interface HeadLinkEntry {
  rel: string;
  href: string;
}

export interface HeadScriptEntry {
  type: string;
  children: string;
}

export interface RouteHeadResult {
  meta: HeadMetaEntry[];
  links?: HeadLinkEntry[];
  scripts?: HeadScriptEntry[];
}

export interface BuildPageHeadOptions {
  title: string;
  description: string;
  image?: string | undefined;
  path?: string | undefined;
  brandName?: string | undefined;
  noindex?: boolean | undefined;
  jsonLd?: Array<Record<string, unknown>> | undefined;
}

export function buildPageHead(options: BuildPageHeadOptions): RouteHeadResult {
  const brandName = options.brandName ?? DEFAULT_BRAND_NAME;
  const fullTitle = `${options.title} | ${brandName}`;
  const canonicalUrl = buildCanonicalUrl(options.path);
  const absoluteImage = toAbsoluteUrl(options.image);

  const meta: HeadMetaEntry[] = [
    { title: fullTitle },
    { name: "description", content: options.description },
    ...(options.noindex ? [{ name: "robots", content: "noindex, nofollow" }] : []),
    { property: "og:title", content: fullTitle },
    { property: "og:description", content: options.description },
    ...(!options.noindex ? [{ property: "og:url", content: canonicalUrl }] : []),
    { property: "og:type", content: "website" },
    { property: "og:site_name", content: brandName },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: fullTitle },
    { name: "twitter:description", content: options.description },
    ...(absoluteImage
      ? [
          { property: "og:image", content: absoluteImage },
          { name: "twitter:image", content: absoluteImage },
        ]
      : []),
  ];

  const result: RouteHeadResult = { meta };
  if (!options.noindex) {
    result.links = [{ rel: "canonical", href: canonicalUrl }];
  }
  if (options.jsonLd && options.jsonLd.length > 0) {
    result.scripts = options.jsonLd.map((schema) => ({
      type: "application/ld+json",
      children: JSON.stringify(schema).replace(/</g, "\\u003c"),
    }));
  }
  return result;
}

/** Public business identity and service facts; no invented address, hours or ratings. */
export function buildHomeJsonLd(imageUrl?: string): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${SITE_URL}/#business`,
        name: DEFAULT_BRAND_NAME,
        url: `${SITE_URL}/`,
        logo: `${SITE_URL}/images/chopify-logo.png`,
        contactPoint: [
          {
            "@type": "ContactPoint",
            contactType: "customer support",
            telephone: SUPPORT_WHATSAPP_NUMBER,
            email: "support@chopify.shop",
            url: buildSupportWhatsappUrl(),
            availableLanguage: "English",
          },
        ],
      },
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        name: DEFAULT_BRAND_NAME,
        url: `${SITE_URL}/`,
        inLanguage: "en-GH",
        publisher: { "@id": `${SITE_URL}/#business` },
      },
      {
        "@type": "Service",
        "@id": `${SITE_URL}/#delivery-service`,
        serviceType: "Scheduled lunch delivery",
        name: `${DEFAULT_BRAND_NAME} Lunch Delivery`,
        url: `${SITE_URL}/`,
        description:
          "Order Ghanaian meals from partner kitchens for scheduled lunch delivery to Parliament House in Accra. Available destinations, fees and times are shown at checkout.",
        provider: { "@id": `${SITE_URL}/#business` },
        areaServed: ACCRA_SERVICE_AREAS.map((name) => ({ "@type": "Place", name })),
        ...(toAbsoluteUrl(imageUrl) ? { image: toAbsoluteUrl(imageUrl) } : {}),
      },
    ],
  };
}

export function buildFaqPageJsonLd(items: FaqItem[] = CHOPIFY_FAQ_ITEMS): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };
}

export function buildBreadcrumbJsonLd(
  items: Array<{ name: string; path: string }>,
): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      item: buildCanonicalUrl(item.path),
    })),
  };
}

export function buildVendorJsonLd(input: {
  id: string;
  name: string;
  cuisine: string;
  description: string;
  image?: string | undefined;
  rating?: number | undefined;
  reviewCount?: number | undefined;
}): Record<string, unknown> {
  const vendorUrl = buildCanonicalUrl(`/vendors/${input.id}`);
  const absoluteImage = toAbsoluteUrl(input.image);

  return {
    "@context": "https://schema.org",
    "@type": "FoodEstablishment",
    name: input.name,
    url: vendorUrl,
    description: input.description,
    servesCuisine: input.cuisine,
    ...(absoluteImage ? { image: absoluteImage } : {}),
    areaServed: ACCRA_SERVICE_AREAS.map((name) => ({
      "@type": "AdministrativeArea",
      name,
    })),
    acceptsReservations: false,
    hasMenu: vendorUrl,
    ...(input.reviewCount && input.reviewCount > 0 && input.rating && input.rating > 0
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: Number(input.rating.toFixed(1)),
            reviewCount: input.reviewCount,
          },
        }
      : {}),
  };
}
