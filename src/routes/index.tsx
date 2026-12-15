import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  Search,
  ArrowRight,
  Star,
  Clock3,
  ShieldCheck,
  Bike,
  Utensils,
  Leaf,
  ChevronRight,
  Flame,
  Sun,
} from "lucide-react";
import {
  catalogOptions,
  foodImages,
  getVendorMenuSchedule,
  vendorImage,
  pageHead,
  getCutOffCountdown,
} from "@/lib/catalog";
import { Basket } from "@/components/chopgate/cart";
import { useChopGate } from "@/components/chopgate/provider";
import { money } from "@/lib/money";
import { z } from "zod";
export const Route = createFileRoute("/")({
  validateSearch: z.object({ q: z.string().optional(), category: z.string().optional() }),
  loader: ({ context }) => context.queryClient.ensureQueryData(catalogOptions),
  head: () =>
    pageHead(
      "Lunch, without the long walk",
      "Pre-order local Ghanaian favourites at shop prices and collect your lunch at Parliament House main gate.",
      foodImages["jollof"],
    ),
  component: Home,
  errorComponent: ({ reset }) => (
    <div className="simple-page">
      <h1>The kitchens could not load.</h1>
      <button
        className="primary-button"
        onClick={() => {
          window.location.reload();
          reset();
        }}
      >
        Try again
      </button>
    </div>
  ),
  notFoundComponent: () => <div className="simple-page">This menu is not available.</div>,
});
function Home() {
  const { data } = useSuspenseQuery(catalogOptions);
  const [countdown, setCountdown] = useState(() => getCutOffCountdown());
  useEffect(() => {
    const timer = window.setInterval(() => setCountdown(getCutOffCountdown()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { add } = useChopGate();
  const categories = [
    { name: "All kitchens", icon: Utensils },
    { name: "Rice dishes", icon: Flame },
    { name: "Local dishes", icon: Leaf },
    { name: "Grills", icon: Flame },
    { name: "Waakye", icon: Sun },
  ];
  const filtered = data.vendors.filter((v) => {
    const matches =
      !search.q ||
      `${v.name} ${v.cuisine} ${data.items
        .filter((i) => i.vendor_id === v.id)
        .map((i) => i.name)
        .join(" ")}`
        .toLowerCase()
        .includes(search.q.toLowerCase());
    return (
      matches &&
      (!search.category ||
        search.category === "All kitchens" ||
        data.items.some((i) => i.vendor_id === v.id && i.category === search.category))
    );
  });
  const usual = data.items.find((i) => i.id === "jollof");
  return (
    <div className="customer-layout">
      <section className="home-content">
        <div className="greeting">
          <div>
            <span className="eyebrow">A GOOD AFTERNOON STARTS WITH GOOD FOOD</span>
            <h1>
              Lunch, without the long walk<span>.</span>
            </h1>
            <p>Your favourite local kitchens. One easy gate pickup.</p>
          </div>
          <span className="greeting-sun">
            <Sun size={29} />
          </span>
        </div>
        <section className="lunch-banner">
          <div className="banner-text">
            <span className="banner-eyebrow">
              <span />
              YOUR NEXT LUNCH RUN
            </span>
            <h2>
              Made fresh.
              <br />
              Meet you at <span>12:30.</span>
            </h2>
            <p>
              Order before 11:30 AM. We’ll bring
              <br />
              the good stuff to Parliament’s main gate.
            </p>
            <a href="#kitchens" className="banner-button">
              Find your lunch
              <ArrowRight size={17} />
            </a>
            <div className="banner-bottom">
              <ShieldCheck size={15} />
              Same shop prices<span>·</span>
              <Bike size={16} />
              GH¢4.00 delivery
            </div>
          </div>
          <div className="banner-photo-wrap">
            <img
              src={foodImages["jollof"]}
              className="banner-photo"
              alt="Ghanaian jollof rice with grilled chicken and golden plantain"
              fetchPriority="high"
            />
            <div className="photo-caption">
              <span className="caption-icon">
                <Utensils size={19} />
              </span>
              <span>
                Good food. Local hands.<small>Fresh from Auntie Efua’s Kitchen</small>
              </span>
            </div>
          </div>
          <span className="banner-doodle">✳</span>
        </section>
        <div className="slot-strip">
          <div>
            <span className="soft-icon">
              <Clock3 size={20} />
            </span>
            <span>
              <strong>12:30 PM handover</strong>
              <small>Parliament House · Main gate</small>
            </span>
          </div>
          <span className="cutoff-pill">
            <Clock3 size={14} />
            {countdown.label}
          </span>
        </div>
        <section className="usual-section">
          <div className="section-heading">
            <h2>Your usual, one tap away</h2>
            <span className="subtle-tag">A LITTLE INSPIRATION</span>
          </div>
          {usual && (
            <div className="usual-card">
              <img src={foodImages["jollof"]} alt="Jollof rice and chicken" loading="lazy" />
              <div>
                <span className="usual-label">THE LUNCH-BREAK FAVOURITE</span>
                <h3>Jollof & grilled chicken</h3>
                <p>
                  Auntie Efua’s Kitchen <span>·</span> {money(usual.price_pesewas)}
                </p>
              </div>
              <button className="usual-button" onClick={() => add(usual)}>
                Add to basket
                <PlusIcon />
              </button>
            </div>
          )}
        </section>
        <section id="kitchens" className="kitchens-section">
          <div className="section-heading">
            <div>
              <h2>Good kitchens, close by</h2>
              <p>Local favourites worth looking forward to.</p>
            </div>
            <span className="open-count">
              <span />
              {data.vendors.length} kitchens open
            </span>
          </div>
          <div className="search-field">
            <Search size={19} />
            <input
              aria-label="Search kitchens or dishes"
              placeholder="What are you craving? Search kitchens or dishes"
              value={search.q ?? ""}
              onChange={(e) =>
                navigate({
                  to: ".",
                  search: (prev) => ({ ...prev, q: e.target.value || undefined }),
                  replace: true,
                })
              }
            />
            <span className="search-shortcut">Find your favourite</span>
          </div>
          <div className="category-chips">
            {categories.map(({ name, icon: Icon }) => (
              <button
                key={name}
                className={(search.category ?? "All kitchens") === name ? "selected" : ""}
                onClick={() =>
                  navigate({
                    to: ".",
                    search: (prev) => ({
                      ...prev,
                      category: name === "All kitchens" ? undefined : name,
                    }),
                  })
                }
              >
                <Icon size={16} />
                {name}
              </button>
            ))}
          </div>
          <div className="vendor-grid">
            {filtered.map((v) => {
              const items = data.items.filter((i) => i.vendor_id === v.id);
              const min = Math.min(...items.map((i) => i.price_pesewas));
              const schedule = getVendorMenuSchedule(v.id);
              return (
                <Link
                  to="/vendors/$vendorId"
                  params={{ vendorId: v.id }}
                  key={v.id}
                  className="vendor-card"
                >
                  <div className="vendor-photo">
                    <img
                      src={vendorImage(v.id)}
                      alt={`Fresh lunch from ${v.name}`}
                      loading="lazy"
                    />
                    <span className="vendor-open">
                      <span />
                      Open for lunch
                    </span>
                    {v.id === "efua" && (
                      <span className="popular-badge">
                        <Flame size={12} />
                        LOCAL FAVOURITE
                      </span>
                    )}
                  </div>
                  <div className="vendor-info">
                    <div className="vendor-name">
                      <h3>{v.name}</h3>
                      <span className="rating">
                        <Star size={13} fill="currentColor" />
                        {v.rating}
                      </span>
                    </div>
                    <p>
                      {v.cuisine} · {schedule.mode === "daily" ? "Today's menu" : "Weekly menu"}
                    </p>
                    <div className="vendor-meta">
                      <span>
                        From <b>{money(min)}</b>
                      </span>
                      <span>
                        <Clock3 size={13} />
                        12:30 PM
                        <ChevronRight size={16} />
                      </span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
          {filtered.length === 0 && (
            <div className="empty-results">
              <Search size={26} />
              <h3>No kitchens match that craving.</h3>
              <button className="text-button" onClick={() => navigate({ to: ".", search: {} })}>
                Show all kitchens
              </button>
            </div>
          )}
        </section>
        <div className="home-preview-note">
          You’re exploring a pilot preview. Kitchens, ratings and menus are sample content; no real
          orders are sent.
        </div>
      </section>
      <Basket />
    </div>
  );
}
function PlusIcon() {
  return <span className="plus-icon">+</span>;
}
