import { render } from "@testing-library/react";
import { Bike, Star, Store, UserRound } from "lucide-react";
import { describe, expect, it, vi } from "vitest";
import { DashboardHero } from "@/components/chopgate/dashboard";
import { CourierProfileHub } from "@/components/chopgate/courier-profile-hub";
import type { AccountProfile } from "@/lib/auth-types";

const mockAccount: AccountProfile = {
  id: "courier-1",
  role: "courier",
  fullName: "Mike Den",
  phone: "0241234567",
  email: "mike@chopify.shop",
  profileCompleted: true,
  passwordSet: true,
  createdAt: "2026-12-01T09:00:00.000Z",
  courierProfile: {
    vehicleType: "motorbike",
    plateNumber: "M-24-GR 4812",
    ghanaCardId: "GHA-123456789-0",
    momoNumber: "0241234567",
    guarantorName: "Kwame Mensah",
    guarantorPhone: "0201112222",
    preferredZone: "Parliament House · Osu / Ridge",
    profilePhotoUrl: "https://example.com/mike.webp",
  },
};

describe("Inline identity & verified checkmark on red hero cards", () => {
  it("places courier photo, name, and verified checkmark inline with no eyebrow or separate Verified pill", () => {
    const { container, getByAltText, getByLabelText, getByText, queryByText } = render(
      <DashboardHero
        tone="courier"
        icon={Bike}
        avatarUrl="https://example.com/mike.webp"
        avatarAlt="Mike Den"
        identityName="Mike Den"
        verified={true}
        verifiedLabel="Verified courier"
        badge={
          <div>
            <span>
              <Star size={11} /> 4.9 (14)
            </span>
            <span>3/5 probation drops</span>
          </div>
        }
      />,
    );

    const img = getByAltText("Mike Den") as HTMLImageElement;
    expect(img.src).toContain("mike.webp");
    expect(container.querySelector(".dashboard-hero-kicker.is-identity")).toBeTruthy();
    expect(getByText("Mike Den")).toBeTruthy();
    expect(getByLabelText("Verified courier")).toBeTruthy();
    expect(queryByText("COURIER DISPATCH · PARLIAMENT HOUSE")).toBeNull();
    expect(queryByText("Verified")).toBeNull();
    expect(getByText("4.9 (14)")).toBeTruthy();
    expect(getByText("3/5 probation drops")).toBeTruthy();
    expect(container.querySelector("h1")).toBeNull();
  });

  it("places customer greeting and verified checkmark inline with no MyChopify eyebrow or Chopify Verified pill", () => {
    const { container, getByLabelText, getByText, queryByText } = render(
      <DashboardHero
        tone="account"
        icon={UserRound}
        identityName="Hello, Steve Ampofo"
        verified={true}
        verifiedLabel="Verified"
      />,
    );

    expect(container.querySelector(".dashboard-hero-kicker.is-identity")).toBeTruthy();
    expect(getByText("Hello, Steve Ampofo")).toBeTruthy();
    expect(getByLabelText("Verified")).toBeTruthy();
    expect(queryByText("MY CHOPIFY · LUNCH, YOUR WAY")).toBeNull();
    expect(queryByText("Chopify Verified")).toBeNull();
    expect(container.querySelector("h1")).toBeNull();
  });

  it("places vendor kitchen name and verified checkmark inline with no workspace eyebrow", () => {
    const { container, getByLabelText, getByText, queryByText } = render(
      <DashboardHero
        tone="vendor"
        icon={Store}
        identityName="Honey Rod Food Joint"
        verified={true}
        verifiedLabel="Verified kitchen"
      />,
    );

    expect(getByText("Honey Rod Food Joint")).toBeTruthy();
    expect(getByLabelText("Verified kitchen")).toBeTruthy();
    expect(queryByText("VENDOR WORKSPACE · TODAY'S LUNCH BATCH")).toBeNull();
    expect(container.querySelector("h1")).toBeNull();
  });

  it("removes the duplicate courier identity card below the red card in My Profile hub", () => {
    const { container, getByText, queryByText } = render(
      <CourierProfileHub
        account={mockAccount}
        sec={undefined}
        courierStatus="active"
        isCourierVerifiedBadge={true}
        ratingAverage={4.9}
        ratingCount={14}
        probationGraduated={false}
        probationCompletedDrops={3}
        probationLimitDrops={5}
        requiredBondPesewas={20000}
        serviceChargePerDrop={150}
        balancePesewas={1000}
        walletLedger={[]}
        runOrders={[]}
        onOpenBondReceipt={vi.fn()}
        fullName="Mike Den"
        setFullName={vi.fn()}
        phone="0241234567"
        setPhone={vi.fn()}
        email="mike@chopify.shop"
        setEmail={vi.fn()}
        password=""
        setPassword={vi.fn()}
        confirmPassword=""
        setConfirmPassword={vi.fn()}
        vehicleType="motorbike"
        setVehicleType={vi.fn()}
        plateNumber="M-24-GR 4812"
        setPlateNumber={vi.fn()}
        ghanaCardId="GHA-123456789-0"
        setGhanaCardId={vi.fn()}
        momoNumber="0241234567"
        setMomoNumber={vi.fn()}
        guarantorName="Kwame Mensah"
        setGuarantorName={vi.fn()}
        guarantorPhone="0201112222"
        setGuarantorPhone={vi.fn()}
        preferredZone="Parliament House · Osu / Ridge"
        setPreferredZone={vi.fn()}
        profilePhotoUrl="https://example.com/mike.webp"
        uploadingPhoto={false}
        onUploadPhoto={vi.fn()}
        livenessStatus="verified"
        onLivenessSubmitted={vi.fn()}
        savingProfile={false}
        onSave={vi.fn()}
        onOpenAlertsTab={vi.fn()}
        onOpenSupport={vi.fn()}
        onSignOut={vi.fn()}
      />,
    );

    expect(getByText("Manage")).toBeTruthy();
    expect(queryByText("Mike Den")).toBeNull();
    expect(queryByText("4.9 (14)")).toBeNull();
    expect(queryByText("3/5 probation drops")).toBeNull();
    expect(container.querySelector("img[src='https://example.com/mike.webp']")).toBeNull();
  });
});
