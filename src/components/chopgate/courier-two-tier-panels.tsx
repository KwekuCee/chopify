import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  BellRing,
  Bike,
  Building2,
  CheckCircle2,
  Footprints,
  LocateFixed,
  MapPin,
  Navigation,
  Phone,
  Radio,
} from "lucide-react";
import { toast } from "sonner";
import { money } from "@/lib/money";
import {
  ACCRA_OPERATING_ZONES,
  SUPPORTED_INSTITUTIONS,
  getInstitutionById,
  type CourierTier,
} from "@/lib/two-tier-dispatch";
import {
  claimTwoTierGateHandoffFn,
  courierArrivedAtInstitutionGateFn,
  updateCourierOrderLiveLocationFn,
} from "@/lib/ops.functions";
import type { ConnectedOrder } from "@/lib/ops-types";
import { shouldBroadcastCourierGps, type LatLngLiteral } from "@/lib/live-tracking";

export function CourierTierProfileFields({
  idPrefix,
  courierTier,
  setCourierTier,
  vehicleType,
  setVehicleType,
  assignedInstitutionId,
  setAssignedInstitutionId,
  assignedGateIds,
  setAssignedGateIds,
  institutionAccessNote,
  setInstitutionAccessNote,
  operatingZones,
  setOperatingZones,
}: {
  idPrefix: string;
  courierTier: CourierTier;
  setCourierTier: (tier: CourierTier) => void;
  vehicleType: "motorbike" | "bicycle" | "foot";
  setVehicleType: (v: "motorbike" | "bicycle" | "foot") => void;
  assignedInstitutionId: string;
  setAssignedInstitutionId: (id: string) => void;
  assignedGateIds: string[];
  setAssignedGateIds: (ids: string[]) => void;
  institutionAccessNote: string;
  setInstitutionAccessNote: (note: string) => void;
  operatingZones: string[];
  setOperatingZones: (zones: string[]) => void;
}) {
  const selectedInstitution =
    getInstitutionById(assignedInstitutionId) ?? SUPPORTED_INSTITUTIONS[0]!;

  const toggleGate = (gateId: string) => {
    setAssignedGateIds(
      assignedGateIds.includes(gateId)
        ? assignedGateIds.filter((g) => g !== gateId)
        : [...assignedGateIds, gateId],
    );
  };

  const toggleZone = (zone: string) => {
    setOperatingZones(
      operatingZones.includes(zone)
        ? operatingZones.filter((z) => z !== zone)
        : [...operatingZones, zone],
    );
  };

  return (
    <div className="md:col-span-2 space-y-3 rounded-2xl border border-border bg-muted/35 p-4">
      <span className="auth-phone-label block">Dispatch role</span>

      <div className="grid gap-2.5 sm:grid-cols-2" role="radiogroup" aria-label="Courier role">
        <motion.button
          whileTap={{ scale: 0.98 }}
          type="button"
          role="radio"
          aria-checked={courierTier === "outside_rider"}
          onClick={() => {
            setCourierTier("outside_rider");
            if (vehicleType === "foot") setVehicleType("motorbike");
          }}
          className={`flex items-center gap-3 rounded-xl border p-3 text-left transition ${
            courierTier === "outside_rider"
              ? "border-primary bg-primary/5 ring-1 ring-primary/25"
              : "border-border bg-background hover:border-foreground/30"
          }`}
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Bike size={18} />
          </span>
          <span className="min-w-0">
            <strong className="block text-xs font-extrabold text-foreground">Outside Rider</strong>
            <span className="block text-[11px] text-muted-foreground">Motorbike · Bike</span>
          </span>
        </motion.button>

        <motion.button
          whileTap={{ scale: 0.98 }}
          type="button"
          role="radio"
          aria-checked={courierTier === "institutional_foot"}
          onClick={() => {
            setCourierTier("institutional_foot");
            setVehicleType("foot");
          }}
          className={`flex items-center gap-3 rounded-xl border p-3 text-left transition ${
            courierTier === "institutional_foot"
              ? "border-primary bg-primary/5 ring-1 ring-primary/25"
              : "border-border bg-background hover:border-foreground/30"
          }`}
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-800 dark:text-amber-300">
            <Footprints size={18} />
          </span>
          <span className="min-w-0">
            <strong className="block text-xs font-extrabold text-foreground">
              On-Foot Courier
            </strong>
            <span className="block text-[11px] text-muted-foreground">Inside institutions</span>
          </span>
        </motion.button>
      </div>

      {courierTier === "institutional_foot" ? (
        <div className="space-y-3 pt-1">
          <div>
            <label className="auth-phone-label" htmlFor={`${idPrefix}-institution`}>
              Institution
            </label>
            <select
              id={`${idPrefix}-institution`}
              className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
              value={assignedInstitutionId}
              onChange={(e) => {
                const nextId = e.target.value;
                setAssignedInstitutionId(nextId);
                const nextInst = getInstitutionById(nextId);
                setAssignedGateIds(nextInst ? nextInst.gates.map((g) => g.id) : []);
              }}
            >
              {SUPPORTED_INSTITUTIONS.map((inst) => (
                <option key={inst.id} value={inst.id}>
                  {inst.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <span className="auth-phone-label block">
              Pickup gates ({selectedInstitution.shortName})
            </span>
            <div className="mt-2 flex flex-wrap gap-2">
              {selectedInstitution.gates.map((gate) => {
                const active = assignedGateIds.includes(gate.id);
                return (
                  <motion.button
                    whileTap={{ scale: 0.96 }}
                    key={gate.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleGate(gate.id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                      active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-foreground hover:border-foreground/30"
                    }`}
                  >
                    <Building2 size={13} />
                    {gate.name}
                  </motion.button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="auth-phone-label" htmlFor={`${idPrefix}-access-note`}>
              Access badge / pass
            </label>
            <input
              id={`${idPrefix}-access-note`}
              className="auth-text-input mt-1"
              placeholder="Staff ID or gate pass"
              value={institutionAccessNote}
              onChange={(e) => setInstitutionAccessNote(e.target.value)}
            />
          </div>
        </div>
      ) : (
        <div className="space-y-2 pt-1">
          <span className="auth-phone-label block">Operating zones</span>
          <div className="flex flex-wrap gap-1.5">
            {ACCRA_OPERATING_ZONES.map((zone) => {
              const active = operatingZones.includes(zone);
              return (
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  key={zone}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleZone(zone)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-foreground hover:border-foreground/30"
                  }`}
                >
                  {zone}
                </motion.button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Institutional On-Foot Courier panel listing gate handoff alerts (Leg 2)
 * where an outside rider has arrived at Blue Gate / Main Gate / etc.
 */
export function InstitutionalGateHandoffFeed({
  courierId,
  orders,
  onMutated,
}: {
  courierId: string;
  orders: ConnectedOrder[];
  onMutated: () => Promise<void> | void;
}) {
  const [claimingId, setClaimingId] = useState<string | null>(null);

  const gateDrops = orders.filter(
    (o) =>
      o.dispatchTier === "institutional_two_tier" &&
      o.status !== "delivered" &&
      o.status !== "cancelled" &&
      (o.handoffStage === "arrived_at_gate" || o.footCourierId === courierId),
  );

  if (gateDrops.length === 0) return null;

  const handleClaim = async (order: ConnectedOrder) => {
    setClaimingId(order.id);
    try {
      await claimTwoTierGateHandoffFn({ data: { orderId: order.id } });
      await onMutated();
      toast.success(
        `Claimed ${order.orderNumber}! Meet ${order.assignedCourierName || "the outside rider"} at ${order.gateName || "the gate"}.`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not claim gate handoff.");
    } finally {
      setClaimingId(null);
    }
  };

  return (
    <section
      className="cg-courier-card mb-4 space-y-3 border-amber-500/40 bg-amber-500/[0.04]"
      aria-label="Institutional gate handoff alerts"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/15 text-amber-800 dark:text-amber-300">
            <Footprints size={16} />
          </span>
          <h2 className="text-sm font-extrabold text-foreground">Gate Handoffs</h2>
        </div>
        <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 dark:text-amber-300 tabular-nums">
          {gateDrops.length} active
        </span>
      </div>

      <div className="space-y-2.5">
        {gateDrops.map((order) => {
          const claimedByMe = order.footCourierId === courierId;
          const grossFee =
            order.footCourierGrossPesewas ?? (order.deliveryWindow === "outside_break" ? 700 : 500);
          return (
            <div
              key={order.id}
              className="rounded-xl border border-border bg-background p-3 space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <strong className="text-xs font-extrabold text-foreground tabular-nums">
                      {order.orderNumber}
                    </strong>
                    <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-bold text-primary">
                      {order.gateName || "Main Gate"}
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      · {order.institutionName || "Institution"}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    From <strong>{order.vendorName}</strong> → Deliver to{" "}
                    <strong>{order.dropPoint}</strong>
                  </p>
                  {order.assignedCourierName && (
                    <p className="mt-0.5 text-[11px] text-muted-foreground flex items-center gap-1">
                      <Bike size={12} /> Outside rider: {order.assignedCourierName}
                      {order.assignedCourierPhone ? (
                        <a
                          href={`tel:${order.assignedCourierPhone}`}
                          className="ml-1 inline-flex items-center gap-0.5 font-semibold text-primary underline"
                        >
                          <Phone size={11} /> Call
                        </a>
                      ) : null}
                    </p>
                  )}
                </div>
                <div className="text-right shrink-0">
                  <strong className="block text-xs font-extrabold text-foreground tabular-nums">
                    {money(grossFee)}
                  </strong>
                  <span className="text-[10px] text-muted-foreground">
                    {order.deliveryWindow === "outside_break" ? "Off-break foot" : "Break foot"}
                  </span>
                </div>
              </div>

              {claimedByMe ? (
                <div className="flex items-center justify-between gap-2 rounded-lg bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 size={14} /> Claimed — collect at {order.gateName || "gate"} and
                    complete delivery below with PIN/photo.
                  </span>
                </div>
              ) : (
                <button
                  type="button"
                  className="primary-button w-full min-h-[38px] text-xs"
                  disabled={claimingId === order.id}
                  onClick={() => void handleClaim(order)}
                >
                  <BellRing size={14} />
                  {claimingId === order.id
                    ? "Claiming gate handoff…"
                    : `Claim Gate Drop · ${money(grossFee)}`}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/**
 * Outside rider controls inside an expanded run card:
 * 1) Live GPS broadcaster (updates customer live Google Map & checks gate proximity)
 * 2) "Arrived at Gate — Alert Foot Couriers" selector for 2-tier institutional orders
 */
export function OutsideRiderGateAndGpsControls({
  order,
  onMutated,
}: {
  order: ConnectedOrder;
  onMutated: () => Promise<void> | void;
}) {
  const institution = getInstitutionById(order.institutionId) ?? SUPPORTED_INSTITUTIONS[0]!;
  const [selectedGateId, setSelectedGateId] = useState(
    order.gateId || institution.gates[0]?.id || "blue-gate",
  );
  const [alertingGate, setAlertingGate] = useState(false);
  const [sharingGps, setSharingGps] = useState(false);
  const [pingingGps, setPingingGps] = useState(false);
  const [lastGpsLabel, setLastGpsLabel] = useState<string | null>(
    order.courierLocationUpdatedAt
      ? `Updated ${new Date(order.courierLocationUpdatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
      : null,
  );
  const watchIdRef = useRef<number | null>(null);
  const lastSentCoordsRef = useRef<LatLngLiteral | null>(
    typeof order.courierLiveLat === "number" && typeof order.courierLiveLng === "number"
      ? { lat: order.courierLiveLat, lng: order.courierLiveLng }
      : null,
  );
  const lastSentAtMsRef = useRef<number>(
    order.courierLocationUpdatedAt ? Date.parse(order.courierLocationUpdatedAt) || 0 : 0,
  );

  useEffect(() => {
    return () => {
      if (
        watchIdRef.current !== null &&
        typeof navigator !== "undefined" &&
        navigator.geolocation
      ) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  const pushCoords = async (lat: number, lng: number, force = false) => {
    const nowMs = Date.now();
    const nextCoords = { lat, lng };
    if (
      !force &&
      !shouldBroadcastCourierGps({
        lastSentCoords: lastSentCoordsRef.current,
        lastSentAtMs: lastSentAtMsRef.current,
        nextCoords,
        nowMs,
      })
    ) {
      return;
    }
    try {
      const res = await updateCourierOrderLiveLocationFn({
        data: { orderId: order.id, lat, lng },
      });
      lastSentCoordsRef.current = nextCoords;
      lastSentAtMsRef.current = nowMs;
      setLastGpsLabel(
        `Updated ${new Date(res.updatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}${
          res.distanceMeters != null ? ` · ${res.distanceMeters}m to gate` : ""
        }`,
      );
      if (res.nearGate && order.handoffStage !== "arrived_at_gate" && !order.footCourierId) {
        toast.info(
          `You're near ${order.gateName || "the institution gate"}! Tap "Alert Foot Couriers" to hand off.`,
        );
      }
    } catch {
      // Non-fatal; retry on next position tick
    }
  };

  const handleSingleGpsPing = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      toast.error("GPS geolocation is not supported on this device.");
      return;
    }
    setPingingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        void pushCoords(pos.coords.latitude, pos.coords.longitude, true).finally(() => {
          setPingingGps(false);
          toast.success("Location sent to customer's live tracking map.");
        });
      },
      () => {
        setPingingGps(false);
        toast.error("Allow browser location permission to share your GPS position.");
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 12_000 },
    );
  };

  const toggleLiveGps = () => {
    if (sharingGps) {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      setSharingGps(false);
      toast.info("Paused live GPS broadcasting.");
      return;
    }

    if (typeof navigator === "undefined" || !navigator.geolocation) {
      toast.error("GPS geolocation is not supported on this device.");
      return;
    }
    setSharingGps(true);
    toast.success("Live GPS sharing started — customer & admin maps update every 1–2s.");
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        void pushCoords(pos.coords.latitude, pos.coords.longitude, false);
      },
      () => {
        setSharingGps(false);
        toast.error("Allow location permission to share live GPS with the customer.");
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 12_000 },
    );
  };

  const handleArriveAtGate = async () => {
    setAlertingGate(true);
    try {
      const gate = institution.gates.find((g) => g.id === selectedGateId) ?? institution.gates[0];
      const res = await courierArrivedAtInstitutionGateFn({
        data: {
          orderId: order.id,
          ...(gate ? { gateId: gate.id, gateName: gate.name, lat: gate.lat, lng: gate.lng } : {}),
        },
      });
      await onMutated();
      toast.success(
        `Reported arrival at ${gate?.name || "gate"}! Alerted ${res.alertedFootCouriersCount} institutional on-foot courier(s).`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not alert institutional couriers.");
    } finally {
      setAlertingGate(false);
    }
  };

  return (
    <div className="rounded-xl border border-border bg-background p-3 space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-bold text-foreground">
          <Navigation size={14} className="text-primary" />
          Live GPS Tracking
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={pingingGps}
            onClick={handleSingleGpsPing}
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] font-semibold text-foreground hover:bg-muted transition"
          >
            <LocateFixed size={12} />
            {pingingGps ? "Sending…" : "Ping now"}
          </button>
          <button
            type="button"
            onClick={toggleLiveGps}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
              sharingGps
                ? "border-emerald-600 bg-emerald-600 text-white"
                : "border-border bg-muted/50 text-foreground hover:border-foreground/30"
            }`}
          >
            {sharingGps ? <Radio size={12} className="animate-pulse" /> : <LocateFixed size={12} />}
            {sharingGps ? "Live GPS On" : "Share Live GPS"}
          </button>
        </div>
      </div>

      {lastGpsLabel ? (
        <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
          {lastGpsLabel} — visible on customer Google Map
        </p>
      ) : (
        <p className="text-[11px] text-muted-foreground">
          Turn on Live GPS so the customer can follow your ride in real time on Google Maps.
        </p>
      )}

      {order.dispatchTier === "institutional_two_tier" && (
        <div className="border-t border-border pt-2.5 space-y-2">
          {order.footCourierId ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-emerald-500/10 px-2.5 py-2 text-emerald-800 dark:text-emerald-300">
              <span className="font-semibold">
                On-foot courier <strong>{order.footCourierName}</strong> is coming to{" "}
                <strong>{order.gateName || "gate"}</strong>
              </span>
              {order.footCourierPhone && (
                <a
                  href={`tel:${order.footCourierPhone}`}
                  className="inline-flex items-center gap-1 font-bold underline"
                >
                  <Phone size={12} /> Call foot courier
                </a>
              )}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Arrival gate"
                  className="h-9 flex-1 min-w-[140px] rounded-lg border border-border bg-background px-2.5 text-xs font-medium"
                  value={selectedGateId}
                  onChange={(e) => setSelectedGateId(e.target.value)}
                >
                  {institution.gates.map((gate) => (
                    <option key={gate.id} value={gate.id}>
                      {gate.name}
                    </option>
                  ))}
                </select>
                <motion.button
                  whileTap={{ scale: 0.97 }}
                  type="button"
                  className="primary-button min-h-[36px] px-3 text-xs"
                  disabled={alertingGate}
                  onClick={() => void handleArriveAtGate()}
                >
                  <MapPin size={13} />
                  {alertingGate
                    ? "Alerting…"
                    : order.handoffStage === "arrived_at_gate"
                      ? "Re-alert Foot Couriers"
                      : "Alert Gate Couriers"}
                </motion.button>
              </div>
              {order.handoffStage === "arrived_at_gate" && (
                <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                  {order.gateName || "Gate"} · {order.gateHandoffAlertedCount ?? 0} alerted
                </p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
