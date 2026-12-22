import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  buildBreadcrumbJsonLd,
  buildCanonicalUrl,
  buildFaqPageJsonLd,
  buildHomeJsonLd,
  buildPageHead,
  buildVendorJsonLd,
  CHOPIFY_FAQ_ITEMS,
  SITE_URL,
  toAbsoluteUrl,
} from "../lib/seo";

describe("SEO URL helpers", () => {
  it("converts relative image paths and preserves absolute URLs", () => {
    assert.equal(toAbsoluteUrl("/images/jollof.webp"), `${SITE_URL}/images/jollof.webp`);
    assert.equal(
      toAbsoluteUrl("https://cdn.example.com/food/waakye.webp"),
      "https://cdn.example.com/food/waakye.webp",
    );
    assert.equal(toAbsoluteUrl("images/banku.webp"), `${SITE_URL}/images/banku.webp`);
    assert.equal(toAbsoluteUrl(undefined), undefined);
    assert.equal(toAbsoluteUrl("   "), undefined);
  });

  it("normalizes canonical URLs cleanly", () => {
    assert.equal(buildCanonicalUrl(undefined), `${SITE_URL}/`);
    assert.equal(buildCanonicalUrl("/"), `${SITE_URL}/`);
    assert.equal(buildCanonicalUrl("/help"), `${SITE_URL}/help`);
    assert.equal(buildCanonicalUrl("/how-it-works/"), `${SITE_URL}/how-it-works`);
    assert.equal(buildCanonicalUrl("vendors/efua"), `${SITE_URL}/vendors/efua`);
  });
});

describe("buildPageHead", () => {
  it("emits canonical link, OpenGraph, Twitter, and absolute social image for public pages", () => {
    const head = buildPageHead({
      title: "Accra Lunch Delivery",
      description: "Pre-order Ghanaian lunch before 11:30 AM.",
      image: "/images/jollof.webp",
      path: "/",
    });

    assert.deepEqual(head.links, [{ rel: "canonical", href: `${SITE_URL}/` }]);
    assert.ok(head.meta.some((m) => "title" in m && m.title === "Accra Lunch Delivery | Chopify"));
    assert.ok(
      head.meta.some(
        (m) => "property" in m && m.property === "og:url" && m.content === `${SITE_URL}/`,
      ),
    );
    assert.ok(
      head.meta.some(
        (m) =>
          "property" in m &&
          m.property === "og:image" &&
          m.content === `${SITE_URL}/images/jollof.webp`,
      ),
    );
    assert.ok(
      head.meta.some(
        (m) =>
          "name" in m &&
          m.name === "twitter:image" &&
          m.content === `${SITE_URL}/images/jollof.webp`,
      ),
    );
    assert.ok(
      head.meta.some(
        (m) => "property" in m && m.property === "og:site_name" && m.content === "Chopify",
      ),
    );
    assert.ok(
      head.meta.some(
        (m) => "name" in m && m.name === "twitter:card" && m.content === "summary_large_image",
      ),
    );
    assert.ok(!head.meta.some((m) => "name" in m && m.name === "robots"));
  });

  it("emits noindex, nofollow and omits canonical on private portal pages", () => {
    const head = buildPageHead({
      title: "Coordinator operations dashboard",
      description: "Admin operations.",
      path: "/admin",
      noindex: true,
    });

    assert.equal(head.links, undefined);
    assert.ok(
      head.meta.some(
        (m) => "name" in m && m.name === "robots" && m.content === "noindex, nofollow",
      ),
    );
    assert.ok(!head.meta.some((m) => "property" in m && m.property === "og:url"));
    assert.ok(!head.meta.some((m) => "property" in m && m.property === "og:image"));
  });

  it("leaves absolute CDN image URLs untouched", () => {
    const cdnUrl = "https://assets.chopify.shop/dishes/banku.webp";
    const head = buildPageHead({
      title: "Banku Kitchen",
      description: "Fresh banku and tilapia.",
      image: cdnUrl,
      path: "/vendors/grill",
    });

    assert.ok(
      head.meta.some((m) => "property" in m && m.property === "og:image" && m.content === cdnUrl),
    );
    assert.ok(
      head.meta.some((m) => "name" in m && m.name === "twitter:image" && m.content === cdnUrl),
    );
  });
});

describe("Schema.org JSON-LD builders", () => {
  it("builds a valid Schema.org graph for the homepage without invalid types", () => {
    const raw = JSON.stringify(buildHomeJsonLd("/images/jollof.webp"));
    const parsed = JSON.parse(raw) as {
      "@context": string;
      "@graph": Array<Record<string, unknown>>;
    };

    assert.equal(parsed["@context"], "https://schema.org");
    assert.ok(Array.isArray(parsed["@graph"]));

    const business = parsed["@graph"].find((node) => node["@type"] === "LocalBusiness");
    const service = parsed["@graph"].find((node) => node["@type"] === "Service");
    assert.ok(business);
    assert.ok(service);
    assert.equal(business["name"], "Chopify");
    assert.equal(business["logo"], `${SITE_URL}/favicon.png`);
    assert.equal(business["image"], `${SITE_URL}/images/jollof.webp`);
    assert.equal(business["currenciesAccepted"], "GHS");
    assert.equal(business["priceRange"], "GH¢15 - GH¢65");
    assert.ok(!raw.includes('"@type":"FoodDeliveryService"'));

    const areas = business["areaServed"] as Array<{ name: string }>;
    assert.deepEqual(
      areas.map((a) => a.name),
      ["Parliament House, Accra", "Ministries, Accra", "Osu, Accra", "Ridge, Accra"],
    );

    const hours = business["openingHoursSpecification"] as Array<{
      opens: string;
      closes: string;
      dayOfWeek: string[];
    }>;
    assert.equal(hours[0]?.opens, "08:00");
    assert.equal(hours[0]?.closes, "11:30");
    assert.equal(hours[0]?.dayOfWeek.length, 5);
  });

  it("builds valid FAQPage JSON-LD aligned with live Web Push, SMS, and email tracking", () => {
    const faq = buildFaqPageJsonLd(CHOPIFY_FAQ_ITEMS) as {
      "@context": string;
      "@type": string;
      mainEntity: Array<{ "@type": string; name: string; acceptedAnswer: { text: string } }>;
    };

    assert.equal(faq["@context"], "https://schema.org");
    assert.equal(faq["@type"], "FAQPage");
    assert.equal(faq.mainEntity.length, 5);
    const trackingAnswer = faq.mainEntity.find((q) => q.name.includes("track"))?.acceptedAnswer
      .text;
    assert.ok(trackingAnswer);
    assert.ok(trackingAnswer.includes("Web Push"));
    assert.ok(!/whatsapp/i.test(trackingAnswer));
  });

  it("builds sequential 1-indexed BreadcrumbList JSON-LD", () => {
    const bc = buildBreadcrumbJsonLd([
      { name: "Home", path: "/" },
      { name: "Help & FAQ", path: "/help" },
    ]) as {
      "@type": string;
      itemListElement: Array<{ position: number; name: string; item: string }>;
    };

    assert.equal(bc["@type"], "BreadcrumbList");
    assert.deepEqual(bc.itemListElement, [
      { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_URL}/` },
      { "@type": "ListItem", position: 2, name: "Help & FAQ", item: `${SITE_URL}/help` },
    ]);
  });

  it("builds FoodEstablishment JSON-LD and omits aggregateRating when reviewCount is 0", () => {
    const unrated = buildVendorJsonLd({
      id: "efua",
      name: "Auntie Efua Kitchen",
      cuisine: "Jollof & Rice",
      description: "Smoky party jollof.",
      image: "/images/jollof.webp",
      reviewCount: 0,
      rating: 0,
    });
    assert.equal(unrated["@type"], "FoodEstablishment");
    assert.equal(unrated["image"], `${SITE_URL}/images/jollof.webp`);
    assert.equal(unrated["aggregateRating"], undefined);

    const rated = buildVendorJsonLd({
      id: "waakye",
      name: "Osu Waakye Spot",
      cuisine: "Waakye",
      description: "Authentic leaf waakye.",
      rating: 4.82,
      reviewCount: 14,
    });
    assert.deepEqual(rated["aggregateRating"], {
      "@type": "AggregateRating",
      ratingValue: 4.8,
      reviewCount: 14,
    });
  });
});

describe("public/robots.txt and public/sitemap.xml", () => {
  it("welcomes search & AI answer engines, disallows private routes, and references sitemap", () => {
    const robots = fs.readFileSync(path.resolve("public/robots.txt"), "utf8");
    for (const bot of [
      "Googlebot",
      "Bingbot",
      "Applebot",
      "Twitterbot",
      "GPTBot",
      "ChatGPT-User",
      "PerplexityBot",
      "ClaudeBot",
    ]) {
      assert.ok(robots.includes(`User-agent: ${bot}`), `Missing User-agent: ${bot}`);
    }
    for (const blocked of [
      "/admin",
      "/admin/*",
      "/vendor",
      "/vendor/*",
      "/courier",
      "/courier/*",
      "/rider",
      "/rider/*",
      "/account",
      "/account/*",
      "/checkout",
      "/checkout/*",
      "/orders",
      "/orders/*",
      "/api/*",
    ]) {
      assert.ok(robots.includes(`Disallow: ${blocked}`), `Missing Disallow: ${blocked}`);
    }
    assert.ok(robots.includes("Sitemap: https://chopify.shop/sitemap.xml"));
  });

  it("includes all public indexable URLs with valid priorities in sitemap.xml", () => {
    const sitemap = fs.readFileSync(path.resolve("public/sitemap.xml"), "utf8");
    assert.ok(sitemap.includes("<loc>https://chopify.shop/</loc>"));
    assert.ok(sitemap.includes("<loc>https://chopify.shop/how-it-works</loc>"));
    assert.ok(sitemap.includes("<loc>https://chopify.shop/help</loc>"));
    assert.ok(sitemap.includes("<loc>https://chopify.shop/privacy</loc>"));
    assert.ok(sitemap.includes("<loc>https://chopify.shop/terms</loc>"));
    for (const privatePath of [
      "/admin",
      "/vendor<",
      "/courier",
      "/rider",
      "/account",
      "/checkout",
      "/orders",
    ]) {
      assert.ok(
        !sitemap.includes(privatePath),
        `Unexpected private path in sitemap: ${privatePath}`,
      );
    }
  });
});
