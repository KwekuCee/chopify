import assert from "node:assert/strict";
import test from "node:test";
import {
  buildBondReceiptFilename,
  buildBondReceiptPdf,
  buildBondReceiptText,
  formatBondReceiptTimestamp,
  isDownloadableBondDepositEntry,
  type CourierBondReceiptData,
} from "../lib/bond-receipt.ts";

const sampleReceipt: CourierBondReceiptData = {
  id: "bond-88a1b2c3",
  reference: "CHOP9F21A8E344",
  amountPesewas: 5000,
  balanceAfterPesewas: 6500,
  requiredBondPesewas: 1500,
  serviceChargePerDropPesewas: 150,
  note: "Moolre bond deposit verified (+GH¢50.00).",
  createdAt: "2026-12-25T14:22:00.000Z",
  courierName: "Kofi Mensah (Rider)",
  courierPhone: "+233550160237",
  courierEmail: "kofi@chopify.shop",
  ghanaCardId: "GHA-123456789-0",
  vehicleLabel: "motorbike · GR-4421-24",
  paymentProvider: "Moolre",
};

test("isDownloadableBondDepositEntry allows confirmed deposits only", () => {
  assert.equal(
    isDownloadableBondDepositEntry({
      id: "1",
      courierId: "c1",
      kind: "bond_confirmed",
      amountPesewas: 2000,
      balanceAfterPesewas: 2000,
      reference: "CHOP1",
      note: "Verified",
      createdAt: "2026-12-25T12:00:00Z",
    }),
    true,
  );
  assert.equal(
    isDownloadableBondDepositEntry({
      id: "2",
      courierId: "c1",
      kind: "service_charge_deducted",
      amountPesewas: -150,
      balanceAfterPesewas: 1850,
      reference: "CH-1001",
      note: "Drop fee",
      createdAt: "2026-12-25T12:05:00Z",
    }),
    false,
  );
});

test("buildBondReceiptFilename sanitizes references into safe PDF filenames", () => {
  assert.equal(
    buildBondReceiptFilename("CHOP9F21/A8E3 44"),
    "chopify-bond-receipt-CHOP9F21-A8E3-44.pdf",
  );
  assert.equal(buildBondReceiptFilename(""), "chopify-bond-receipt-deposit.pdf");
});

test("buildBondReceiptText and timestamp format verified Moolre deposit cleanly", () => {
  assert.match(formatBondReceiptTimestamp(sampleReceipt.createdAt), /25 Dec 2026 · 14:22 GMT/);
  const text = buildBondReceiptText(sampleReceipt);
  assert.match(text, /CHOPIFY · COURIER SECURITY BOND RECEIPT/);
  assert.match(text, /Moolre Reference: CHOP9F21A8E344/);
  assert.match(text, /Amount Deposited: GH¢50\.00/);
  assert.match(text, /Bond Balance After Deposit: GH¢65\.00/);
  assert.match(text, /Official receipt issued by chopify\.shop/);
});

test("buildBondReceiptPdf generates a valid PDF 1.4 binary with escaped courier & Moolre fields", () => {
  const bytes = buildBondReceiptPdf(sampleReceipt);
  assert.ok(bytes instanceof Uint8Array);
  assert.ok(bytes.byteLength > 800);

  const decoded = new TextDecoder("latin1").decode(bytes);
  assert.ok(decoded.startsWith("%PDF-1.4\n"));
  assert.ok(decoded.includes("xref\n0 7\n"));
  assert.ok(decoded.includes("%%EOF\n"));
  assert.ok(decoded.includes("VERIFIED BY MOOLRE"));
  assert.ok(decoded.includes("GHS 50.00"));
  assert.ok(decoded.includes("GHS 65.00"));
  assert.ok(decoded.includes("CHOP9F21A8E344"));
  // Parentheses in courierName must be properly escaped in PDF strings
  assert.ok(decoded.includes("Kofi Mensah \\(Rider\\)"));
});
