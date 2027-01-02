import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { buildHomeJsonLd, buildPageHead, buildCanonicalUrl, CHOPIFY_FAQ_ITEMS } from "@/lib/seo";

describe("Search foundations", () => {
  it("canonicalizes filtered pages to their fixed public URL", () => {
    expect(buildCanonicalUrl("/?q=jollof")).toBe("https://chopify.shop/");
    expect(buildCanonicalUrl("/help#contact")).toBe("https://chopify.shop/help");
    const head = buildPageHead({ title: "Help", description: "Order help", path: "/help" });
    expect(head.links).toEqual([{ rel: "canonical", href: "https://chopify.shop/help" }]);
    expect(head.meta).toContainEqual({ property: "og:url", content: "https://chopify.shop/help" });
  });

  it("keeps private and unavailable pages out of search results", () => {
    const head = buildPageHead({
      title: "Account",
      description: "Your account",
      path: "/account",
      noindex: true,
    });
    expect(head.links).toBeUndefined();
    expect(head.meta).toContainEqual({ name: "robots", content: "noindex, nofollow" });
  });

  it("escapes script-closing text in structured data", () => {
    const head = buildPageHead({
      title: "Kitchen",
      description: "Menu",
      jsonLd: [{ name: "</script><script>alert(1)</script>" }],
    });
    expect(head.scripts?.[0]?.children).not.toContain("</script>");
    expect(JSON.parse(head.scripts?.[0]?.children ?? "{}")).toEqual({
      name: "</script><script>alert(1)</script>",
    });
  });

  it("does not invent business premises, hours, prices or coverage", () => {
    const schema = buildHomeJsonLd();
    const raw = JSON.stringify(schema);
    expect(raw).toContain('"@type":"Organization"');
    expect(raw).toContain('"@type":"WebSite"');
    expect(raw).not.toContain("priceRange");
    expect(raw).not.toContain("openingHoursSpecification");
    expect(raw).not.toContain("PostalAddress");
    expect(raw).not.toContain("Ministries");
    expect(CHOPIFY_FAQ_ITEMS.find((item) => item.question.includes("track"))?.answer).toContain(
      "depend on",
    );
  });

  it("lists only known public pages, with no sample kitchens or fabricated timestamps", () => {
    const xml = readFileSync("public/sitemap.xml", "utf8");
    const urls = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1]);
    expect(urls).toEqual([
      "https://chopify.shop/",
      "https://chopify.shop/how-it-works",
      "https://chopify.shop/help",
      "https://chopify.shop/privacy",
      "https://chopify.shop/terms",
    ]);
    expect(xml).not.toContain("<lastmod>");
  });

  it("blocks the vendor dashboard without blocking public kitchen menus", () => {
    const robots = readFileSync("public/robots.txt", "utf8");
    const groups = robots.split(/User-agent: /).slice(1);
    for (const group of groups) {
      expect(group).toContain("Disallow: /vendor$\n");
      expect(group).not.toMatch(/Disallow: \/vendor\n/);
      expect(group).toContain("Disallow: /history");
      expect(group).toContain("Disallow: /reset-password");
      expect(group).toContain("Disallow: /_serverFn/");
    }
    expect(readFileSync("public/llms.txt", "utf8")).not.toContain("/admin");
  });
});
