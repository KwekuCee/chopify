import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeDishLineTotalPesewas,
  extractVendorMenuCategories,
  filterVendorsByQueryAndCategory,
  matchesFoodCategory,
  selectHomeTopPicks,
} from "./home-discovery";
import type { MenuItem, Vendor } from "./catalog";

const sampleVendors: Vendor[] = [
  {
    id: "v-ama",
    name: "Aunty Ama Kitchen",
    cuisine: "Ghanaian Rice & Grill",
    description: "Smoky party jollof and grilled chicken",
    rating: 4.9,
    review_count: 42,
    created_at: "2026-01-01T00:00:00Z",
    is_open: true,
    lead_time_mins: 25,
    minimum_order_pesewas: 2500,
    slug: "aunty-ama",
  } as unknown as Vendor,
  {
    id: "v-yaw",
    name: "Papa Yaw Waakye",
    cuisine: "Waakye & Stew",
    description: "Classic waakye leaves with shito and gari",
    rating: 4.7,
    review_count: 18,
    created_at: "2026-01-01T00:00:00Z",
    is_open: true,
    lead_time_mins: 20,
    minimum_order_pesewas: 2000,
    slug: "papa-yaw",
  } as unknown as Vendor,
];

const sampleItems: MenuItem[] = [
  {
    id: "i-1",
    vendor_id: "v-ama",
    name: "Smoky Party Jollof & Chicken",
    description: "Served with coleslaw and fried plantain",
    category: "Rice",
    price_pesewas: 4500,
    image_key: "jollof",
    available: true,
    stock_limit: null,
  } as unknown as MenuItem,
  {
    id: "i-2",
    vendor_id: "v-ama",
    name: "Banku & Grilled Tilapia",
    description: "Fresh tilapia with hot pepper sauce",
    category: "Grill",
    price_pesewas: 6500,
    image_key: "banku",
    available: true,
    stock_limit: null,
  } as unknown as MenuItem,
  {
    id: "i-3",
    vendor_id: "v-yaw",
    name: "Special Waakye Pack",
    description: "Waakye with egg, beef, wele and plantain",
    category: "Waakye",
    price_pesewas: 4000,
    image_key: "waakye",
    available: true,
    stock_limit: null,
  } as unknown as MenuItem,
];

const getVendorItems = (vendorId: string) => sampleItems.filter((i) => i.vendor_id === vendorId);

describe("home-discovery helpers", () => {
  it("matches food categories accurately across dish and kitchen fields", () => {
    assert.equal(matchesFoodCategory("all", ["Anything"]), true);
    assert.equal(matchesFoodCategory("jollof", ["Smoky Party Jollof"]), true);
    assert.equal(matchesFoodCategory("waakye", ["Smoky Party Jollof"]), false);
    assert.equal(matchesFoodCategory("banku", ["Fresh Grilled Tilapia"]), true);
  });

  it("filters vendors by combined search query and category", () => {
    const waakyeOnly = filterVendorsByQueryAndCategory({
      vendors: sampleVendors,
      getVendorItems,
      categoryId: "waakye",
      query: "",
    });
    assert.deepEqual(
      waakyeOnly.map((v) => v.id),
      ["v-yaw"],
    );

    const tilapiaSearch = filterVendorsByQueryAndCategory({
      vendors: sampleVendors,
      getVendorItems,
      categoryId: "all",
      query: "tilapia",
    });
    assert.deepEqual(
      tilapiaSearch.map((v) => v.id),
      ["v-ama"],
    );
  });

  it("ranks and interleaves top picks across open kitchens", () => {
    const picks = selectHomeTopPicks({
      vendors: sampleVendors,
      getVendorItems,
      categoryId: "all",
      limit: 6,
    });
    assert.equal(picks.length, 3);
    // First two should represent distinct kitchens so one vendor doesn't crowd out the strip
    assert.notEqual(picks[0]?.vendor.id, picks[1]?.vendor.id);
  });

  it("extracts unique vendor categories and computes safe dish totals", () => {
    assert.deepEqual(extractVendorMenuCategories(sampleItems), ["Rice", "Grill", "Waakye"]);
    assert.equal(computeDishLineTotalPesewas(4500, 2), 9000);
    assert.equal(computeDishLineTotalPesewas(4500, 0), 4500);
    assert.equal(computeDishLineTotalPesewas(4500, 99), 90000);
  });

  it("supports price sorting and max-price filtering on Popular Picks", () => {
    const budgetPicks = selectHomeTopPicks({
      vendors: sampleVendors,
      getVendorItems,
      categoryId: "all",
      sortMode: "price_asc",
      maxPricePesewas: 4500,
    });
    assert.deepEqual(
      budgetPicks.map((p) => p.item.id),
      ["i-3", "i-1"],
    );
  });
});
