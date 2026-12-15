import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { ArrowLeft, Star, Clock3, Plus, ShieldCheck } from "lucide-react";
import {
  catalogOptions,
  foodImages,
  getVendorMenuSchedule,
  vendorImage,
  pageHead,
} from "@/lib/catalog";
import { Basket } from "@/components/chopgate/cart";
import { useChopGate } from "@/components/chopgate/provider";
import { money } from "@/lib/money";
export const Route = createFileRoute("/vendors/$vendorId")({
  loader: async ({ context, params }) => {
    const data = await context.queryClient.ensureQueryData(catalogOptions);
    if (!data.vendors.some((v) => v.id === params.vendorId)) throw notFound();
    return data.vendors.find((v) => v.id === params.vendorId);
  },
  head: ({ loaderData }) =>
    pageHead(
      loaderData?.name ?? "Kitchen menu",
      "Explore fresh local lunch dishes at the same prices as the shop.",
      loaderData ? vendorImage(loaderData.id) : undefined,
    ),
  component: Menu,
  errorComponent: () => (
    <div className="simple-page">This menu could not load. Please refresh.</div>
  ),
  notFoundComponent: () => (
    <div className="simple-page">
      <h1>This kitchen is not available.</h1>
      <Link to="/">See open kitchens</Link>
    </div>
  ),
});
function Menu() {
  const { vendorId } = Route.useParams();
  const { data } = useSuspenseQuery(catalogOptions);
  const vendor = data.vendors.find((v) => v.id === vendorId);
  const { add } = useChopGate();
  if (!vendor) return null;
  const menuSchedule = getVendorMenuSchedule(vendor.id);
  return (
    <div className="customer-layout">
      <section className="home-content">
        <Link to="/" className="back-link">
          <ArrowLeft size={17} />
          All kitchens
        </Link>
        <div className="menu-cover">
          <img src={vendorImage(vendor.id)} alt={`Lunch from ${vendor.name}`} />
          <span className="vendor-open">
            <span />
            Open for lunch
          </span>
        </div>
        <div className="menu-heading">
          <span className="eyebrow">FRESH FROM YOUR NEIGHBOURHOOD</span>
          <h1>{vendor.name}</h1>
          <p>{vendor.description}</p>
          <div className="menu-details">
            <span>
              <Star size={16} />
              {vendor.rating} ({vendor.review_count} sample ratings)
            </span>
            <span>
              <Clock3 size={16} />
              12:30 PM handover
            </span>
            <span>
              <ShieldCheck size={16} />
              Shop-price promise
            </span>
          </div>
        </div>
        <div className="slot-strip">
          <strong>Order before 11:30 AM</strong>
          <span className="cutoff-pill">GH¢4.00 cash to your rider</span>
        </div>
        <div className="section-heading">
          <div>
            <h2>{menuSchedule.heading}</h2>
            <p>{menuSchedule.subtitle}</p>
          </div>
          <span className="subtle-tag">{menuSchedule.badge}</span>
        </div>
        <div className="menu-items">
          {data.items
            .filter((i) => i.vendor_id === vendorId)
            .map((item) => (
              <article className="menu-item" key={item.id}>
                <img src={foodImages[item.image_key]} alt={item.name} loading="lazy" />
                <div>
                  <span className="eyebrow">{item.category}</span>
                  <h3>{item.name}</h3>
                  <p>{item.description}</p>
                  <div className="menu-item-bottom">
                    <b>{money(item.price_pesewas)}</b>
                    <button
                      className="add-button"
                      disabled={!item.available}
                      onClick={() => add(item)}
                    >
                      {item.available ? "Add to basket" : "Sold out"}
                      <Plus size={17} />
                    </button>
                  </div>
                </div>
              </article>
            ))}
        </div>
        <div className="home-preview-note">
          Sample kitchen and prices. Preview orders do not reach a real vendor.
        </div>
      </section>
      <Basket />
    </div>
  );
}
