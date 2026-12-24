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
      "All scheduled lunch batch orders arrive at 12:30 PM at Parliament House Gate 1 and designated office drop hubs across Ministries, Osu, and Ridge in Accra.",
  },
  {
    question: "How much does Chopify charge for delivery?",
    answer:
      "Delivery is a flat GH¢5.00 per order during the 12:00 PM – 1:00 PM lunch break, with pooled per-person rates of GH¢8.00 (1–3 orders), GH¢7.00 (4–6 orders), and GH¢6.00 (7+ orders) outside the break window. There is no customer platform fee.",
  },
  {
    question: "How can I pay for my order?",
    answer:
      "You can pay via Mobile Money (MTN, Telecel, AT), bank card via Moolre, or Cash on Delivery for food orders up to GH¢300.00.",
  },
  {
    question: "How do I track my order or verify handover?",
    answer:
      "You receive live Web Push notifications (even when signed out), SMS updates, and verified email confirmations, along with a secure 4-digit handover code to present to your dispatch rider upon collection.",
  },
];

export const ACCRA_SERVICE_AREAS = [
  "Parliament House, Accra",
  "Ministries, Accra",
  "Osu, Accra",
  "Ridge, Accra",
];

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
  const withLeadingSlash = clean.startsWith("/") ? clean : `/${clean}`;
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
      children: JSON.stringify(schema),
    }));
  }
  return result;
}

/**
 * Valid Schema.org JSON-LD graph for the Chopify homepage.
 * Uses official Schema.org types (LocalBusiness + FoodEstablishment additionalType and Service)
 * so both Google Rich Results and AI answer engines parse operational facts cleanly.
 */
export function buildHomeJsonLd(imageUrl?: string): Record<string, unknown> {
  const areaServed = ACCRA_SERVICE_AREAS.map((name) => ({
    "@type": "AdministrativeArea",
    name,
  }));

  const offerCatalog = {
    "@type": "OfferCatalog",
    name: "Lunch Batch Delivery",
    itemListElement: [
      {
        "@type": "Offer",
        itemOffered: {
          "@type": "Service",
          name: "Batch Lunch Drop Delivery",
          description:
            "Synchronized 12:30 PM lunch drop to Parliament House Gate 1 and corporate offices in Ministries, Osu, and Ridge.",
        },
        price: "5.00",
        priceCurrency: "GHS",
      },
    ],
  };

  const absoluteImage = toAbsoluteUrl(imageUrl) ?? `${SITE_URL}/images/jollof.webp`;

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "LocalBusiness",
        "@id": `${SITE_URL}/#business`,
        additionalType: "https://schema.org/FoodEstablishment",
        name: DEFAULT_BRAND_NAME,
        url: `${SITE_URL}/`,
        logo: `${SITE_URL}/favicon.png`,
        image: absoluteImage,
        telephone: SUPPORT_WHATSAPP_NUMBER,
        contactPoint: [
          {
            "@type": "ContactPoint",
            contactType: "customer support",
            telephone: SUPPORT_WHATSAPP_NUMBER,
            email: "support@chopify.shop",
            url: buildSupportWhatsappUrl(),
            areaServed: "GH",
            availableLanguage: "English",
          },
        ],
        description:
          "Pre-order Ghanaian lunch favourites at local kitchen prices delivered directly to Parliament House and central Accra corporate hubs.",
        address: {
          "@type": "PostalAddress",
          addressLocality: "Accra",
          addressRegion: "Greater Accra",
          addressCountry: "GH",
        },
        areaServed,
        currenciesAccepted: "GHS",
        paymentAccepted: "Cash on Delivery, Mobile Money, Card via Moolre",
        priceRange: "GH¢15 - GH¢65",
        hasOfferCatalog: offerCatalog,
        openingHoursSpecification: [
          {
            "@type": "OpeningHoursSpecification",
            dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
            opens: "08:00",
            closes: "11:30",
          },
        ],
      },
      {
        "@type": "Service",
        "@id": `${SITE_URL}/#delivery-service`,
        serviceType: "Food Delivery Service",
        name: `${DEFAULT_BRAND_NAME} Lunch Batch Delivery`,
        url: `${SITE_URL}/`,
        provider: {
          "@id": `${SITE_URL}/#business`,
        },
        areaServed,
        hasOfferCatalog: offerCatalog,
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
    address: {
      "@type": "PostalAddress",
      addressLocality: "Accra",
      addressRegion: "Greater Accra",
      addressCountry: "GH",
    },
    areaServed: ACCRA_SERVICE_AREAS.map((name) => ({
      "@type": "AdministrativeArea",
      name,
    })),
    priceRange: "GH¢15 - GH¢65",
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
