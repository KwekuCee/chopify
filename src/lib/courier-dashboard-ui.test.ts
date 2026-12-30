import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeBondCoverage,
  filterCourierRuns,
  getCourierFirstName,
  getCourierOnboardingSteps,
  getDeliveryTimelineStage,
} from "./courier-dashboard-ui";

describe("courier-dashboard-ui helpers", () => {
  it("guides couriers through Profile -> Admin Approval -> Security Bond in exact order", () => {
    const step1 = getCourierOnboardingSteps({
      profileCompleted: false,
      livenessStatus: "not_submitted",
      courierStatus: "pending",
      bondSatisfied: false,
    });
    assert.equal(step1.nextAction, "complete_profile");
    assert.equal(step1.steps[0]?.state, "current");
    assert.equal(step1.steps[1]?.state, "locked");
    assert.equal(step1.steps[2]?.state, "locked");

    const step2 = getCourierOnboardingSteps({
      profileCompleted: true,
      livenessStatus: "submitted",
      courierStatus: "pending",
      bondSatisfied: false,
    });
    assert.equal(step2.nextAction, "await_admin");
    assert.equal(step2.steps[0]?.state, "done");
    assert.equal(step2.steps[1]?.state, "current");
    assert.equal(step2.steps[2]?.state, "locked");

    const step3 = getCourierOnboardingSteps({
      profileCompleted: true,
      livenessStatus: "verified",
      courierStatus: "active",
      bondSatisfied: false,
    });
    assert.equal(step3.nextAction, "deposit_bond");
    assert.equal(step3.steps[1]?.state, "done");
    assert.equal(step3.steps[2]?.state, "current");

    const approvedWithoutLiveness = getCourierOnboardingSteps({
      profileCompleted: true,
      livenessStatus: "submitted",
      courierStatus: "active",
      bondSatisfied: false,
    });
    assert.equal(approvedWithoutLiveness.nextAction, "deposit_bond");
    assert.equal(approvedWithoutLiveness.steps[1]?.state, "done");
    assert.equal(approvedWithoutLiveness.steps[2]?.state, "current");

    const done = getCourierOnboardingSteps({
      profileCompleted: true,
      livenessStatus: "submitted",
      courierStatus: "active",
      bondSatisfied: true,
    });
    assert.equal(done.allReady, true);
    assert.equal(done.nextAction, "ready");
  });

  it("maps delivery timeline stages accurately for visual route cards", () => {
    assert.equal(
      getDeliveryTimelineStage({
        assignedCourierId: null,
        liveStatus: "ready",
        state: "pending",
      }).badgeLabel,
      "Available",
    );
    assert.equal(
      getDeliveryTimelineStage({
        assignedCourierId: "c1",
        liveStatus: "picked_up",
        state: "pending",
      }).badgeLabel,
      "In transit",
    );
    assert.equal(
      getDeliveryTimelineStage({
        assignedCourierId: "c1",
        liveStatus: "at_gate",
        state: "pending",
      }).progressPct,
      82,
    );
    assert.equal(
      getDeliveryTimelineStage({
        assignedCourierId: "c1",
        liveStatus: "delivered",
        state: "delivered",
      }).progressPct,
      100,
    );
  });

  it("filters runs by tab and live search query", () => {
    const runs = [
      {
        orderNumber: "CH-4582",
        vendorName: "Aunty Ama Kitchen",
        customerName: "Kwame Mensah",
        dropPoint: "Main Gate Lobby",
        liveStatus: "picked_up",
        state: "pending" as const,
        assignedCourierId: "cour-1",
      },
      {
        orderNumber: "CH-4583",
        vendorName: "Papa Yaw Waakye",
        customerName: "Abena Osei",
        dropPoint: "Job 600 Reception",
        liveStatus: "ready",
        state: "pending" as const,
        assignedCourierId: null,
      },
    ];

    assert.equal(
      filterCourierRuns(runs, { filter: "alerts", query: "", accountId: "cour-1" }).length,
      1,
    );
    assert.equal(
      filterCourierRuns(runs, { filter: "all", query: "waakye", accountId: "cour-1" })[0]
        ?.orderNumber,
      "CH-4583",
    );
    assert.equal(
      filterCourierRuns(runs, { filter: "mine", query: "main gate", accountId: "cour-1" })[0]
        ?.orderNumber,
      "CH-4582",
    );
  });

  it("computes security bond coverage and first name cleanly", () => {
    const cov = computeBondCoverage({
      bondPostedPesewas: 1500,
      requiredBondPesewas: 1500,
      serviceChargePerDropPesewas: 150,
    });
    assert.equal(cov.progressPct, 100);
    assert.equal(cov.dropsCovered, 10);
    assert.equal(cov.funded, true);

    const partial = computeBondCoverage({
      bondPostedPesewas: 500,
      requiredBondPesewas: 1500,
      serviceChargePerDropPesewas: 150,
    });
    assert.equal(partial.shortfallPesewas, 1000);
    assert.equal(partial.funded, false);

    assert.equal(getCourierFirstName("Kojo Asante"), "Kojo");
    assert.equal(getCourierFirstName(""), "Courier");
  });
});
