import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Gift, MapPin, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { money } from "@/lib/money";
import {
  deleteMyDeliverySpotFn,
  getMyReferralSummaryFn,
  getMySavedDeliverySpotsFn,
  saveMyDeliverySpotFn,
} from "@/lib/ops.functions";

export function SavedOfficesSection({ accountId }: { accountId: string }) {
  const queryClient = useQueryClient();
  const [label, setLabel] = useState("");
  const [deliveryType, setDeliveryType] = useState<"office" | "handover_point">("office");
  const [dropPoint, setDropPoint] = useState("");
  const [officeFloor, setOfficeFloor] = useState("");
  const [officeRoom, setOfficeRoom] = useState("");

  const { data: spots = [] } = useQuery({
    queryKey: ["my-saved-delivery-spots", accountId],
    queryFn: () => getMySavedDeliverySpotsFn(),
  });

  const addSpotMutation = useMutation({
    mutationFn: () =>
      saveMyDeliverySpotFn({
        data: {
          label: label.trim(),
          deliveryType,
          dropPoint: dropPoint.trim(),
          ...(officeFloor.trim() ? { officeFloor: officeFloor.trim() } : {}),
          ...(officeRoom.trim() ? { officeRoom: officeRoom.trim() } : {}),
        },
      }),
    onSuccess: () => {
      toast.success("Delivery office saved for 1-tap checkout.");
      setLabel("");
      setDropPoint("");
      setOfficeFloor("");
      setOfficeRoom("");
      void queryClient.invalidateQueries({ queryKey: ["my-saved-delivery-spots", accountId] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Could not save office.");
    },
  });

  const deleteSpotMutation = useMutation({
    mutationFn: (spotId: string) => deleteMyDeliverySpotFn({ data: { spotId } }),
    onSuccess: () => {
      toast.success("Saved office removed.");
      void queryClient.invalidateQueries({ queryKey: ["my-saved-delivery-spots", accountId] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Could not remove saved office.");
    },
  });

  return (
    <section className="account-card space-y-4" aria-labelledby="saved-offices-heading">
      <div>
        <span className="eyebrow">FASTER CHECKOUT</span>
        <h2 id="saved-offices-heading" className="mt-0.5 flex items-center gap-2">
          <MapPin size={18} /> Saved delivery offices
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Save your frequent office floors or Parliament gates for 1-tap selection at checkout.
        </p>
      </div>

      <form
        className="grid gap-2.5 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          addSpotMutation.mutate();
        }}
      >
        <label className="text-xs font-semibold text-foreground">
          Label *
          <input
            required
            className="auth-text-input mt-1"
            placeholder="e.g. Main Office, Job 600"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
        </label>
        <label className="text-xs font-semibold text-foreground">
          Drop type
          <select
            className="auth-text-input mt-1"
            value={deliveryType}
            onChange={(e) =>
              setDeliveryType(e.target.value === "handover_point" ? "handover_point" : "office")
            }
          >
            <option value="office">Direct to office</option>
            <option value="handover_point">Handover point / gate</option>
          </select>
        </label>
        <label className="text-xs font-semibold text-foreground sm:col-span-2">
          Building / handover location *
          <input
            required
            className="auth-text-input mt-1"
            placeholder="e.g. Job 600, Speaker's Block, Ministries Tower"
            value={dropPoint}
            onChange={(e) => setDropPoint(e.target.value)}
          />
        </label>
        {deliveryType === "office" && (
          <>
            <label className="text-xs font-semibold text-foreground">
              Floor (optional)
              <input
                className="auth-text-input mt-1"
                placeholder="e.g. 4th Floor"
                value={officeFloor}
                onChange={(e) => setOfficeFloor(e.target.value)}
              />
            </label>
            <label className="text-xs font-semibold text-foreground">
              Room (optional)
              <input
                className="auth-text-input mt-1"
                placeholder="e.g. Room 408"
                value={officeRoom}
                onChange={(e) => setOfficeRoom(e.target.value)}
              />
            </label>
          </>
        )}
        <div className="sm:col-span-2">
          <button
            type="submit"
            className="primary-button min-h-[44px] w-full"
            disabled={addSpotMutation.isPending}
          >
            <Plus size={16} />
            {addSpotMutation.isPending ? "Saving…" : "Save delivery office"}
          </button>
        </div>
      </form>

      {spots.length > 0 ? (
        <div className="space-y-2 border-t border-border pt-3">
          {spots.map((spot) => (
            <div
              key={spot.id}
              className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background p-3 text-sm"
            >
              <div className="min-w-0">
                <strong className="block truncate text-foreground">{spot.label}</strong>
                <span className="text-xs text-muted-foreground">
                  {spot.dropPoint}
                  {spot.officeFloor ? ` · ${spot.officeFloor}` : ""}
                  {spot.officeRoom ? ` · ${spot.officeRoom}` : ""}
                </span>
              </div>
              <button
                type="button"
                aria-label={`Remove ${spot.label}`}
                className="outline-button min-h-[40px] px-3 text-destructive border-destructive/30 hover:bg-destructive/10"
                disabled={deleteSpotMutation.isPending}
                onClick={() => deleteSpotMutation.mutate(spot.id)}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          No saved offices yet. Add your first office above.
        </p>
      )}
    </section>
  );
}

export function ReferralsSection({ accountId }: { accountId: string }) {
  const { data: referral } = useQuery({
    queryKey: ["my-referral-summary", accountId],
    queryFn: () => getMyReferralSummaryFn(),
  });

  return (
    <section className="account-card space-y-4" aria-labelledby="referrals-heading">
      <div>
        <span className="eyebrow">COLLEAGUE REFERRALS</span>
        <h2 id="referrals-heading" className="mt-0.5 flex items-center gap-2">
          <Gift size={18} /> Invite colleagues &amp; earn{" "}
          {money(referral?.rewardPerReferralPesewas ?? 500)}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Ask colleagues to enter your code during <strong>SMS sign-up</strong>. Their very first
          lunch order automatically gets GH¢5.00 off, and you earn GH¢5.00 credit once they order.
          Chopify covers every discount so kitchens always receive 100% of their full dish price.
        </p>
      </div>

      {(referral?.pendingWelcomeDiscountPesewas ?? 0) > 0 && (
        <div className="rounded-xl border border-primary/30 bg-primary/5 p-3.5 text-sm">
          <strong className="block text-foreground">
            {money(referral?.pendingWelcomeDiscountPesewas ?? 500)} first-order colleague discount
            active
          </strong>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Linked via {referral?.pendingReferralCode}. This discount applies automatically at
            checkout on your first order (one discount per order).
          </p>
        </div>
      )}

      <div className="rounded-xl border border-border bg-muted p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-muted-foreground">Your referral code</div>
            <div className="mt-0.5 text-2xl font-extrabold tracking-wide tabular-nums text-foreground">
              {referral?.referralCode || "CHOP-XXXX-0000"}
            </div>
          </div>
          <button
            type="button"
            className="outline-button min-h-[44px]"
            disabled={!referral?.referralCode}
            onClick={async () => {
              if (!referral?.referralCode) return;
              try {
                await navigator.clipboard.writeText(referral.referralCode);
                toast.success(`Copied referral code ${referral.referralCode}.`);
              } catch {
                toast.error("Copy failed — select the code manually.");
              }
            }}
          >
            <Copy size={15} /> Copy code
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl border border-border bg-background p-3.5">
          <div className="text-xs text-muted-foreground">Available credit</div>
          <div className="mt-1 text-xl font-extrabold tabular-nums text-foreground">
            {money(referral?.creditBalancePesewas ?? 0)}
          </div>
        </div>
        <div className="rounded-xl border border-border bg-background p-3.5">
          <div className="text-xs text-muted-foreground">Colleagues referred</div>
          <div className="mt-1 text-xl font-extrabold tabular-nums text-foreground">
            {referral?.referredCount ?? 0}
          </div>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Redeem earned credit on any order at checkout. Only one discount or credit applies per
        order.
      </p>
    </section>
  );
}

export function SavedOfficesAndReferralsSection({ accountId }: { accountId: string }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <SavedOfficesSection accountId={accountId} />
      <ReferralsSection accountId={accountId} />
    </div>
  );
}
