import { money } from "./money";
import type { CourierBondEntry } from "./ops-types";

export type CourierBondReceiptData = {
  id: string;
  reference: string;
  amountPesewas: number;
  balanceAfterPesewas: number;
  requiredBondPesewas: number;
  serviceChargePerDropPesewas: number;
  note: string;
  createdAt: string;
  courierName: string;
  courierPhone: string;
  courierEmail?: string;
  ghanaCardId?: string;
  vehicleLabel?: string;
  paymentProvider?: string;
};

export function isDownloadableBondDepositEntry(entry: CourierBondEntry): boolean {
  return entry.kind === "bond_confirmed" && entry.amountPesewas > 0;
}

export function formatBondReceiptTimestamp(iso: string): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return iso || "Verified";
  const d = new Date(parsed);
  const datePart = d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  const timePart = d.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
  });
  return `${datePart} · ${timePart} GMT`;
}

export function buildBondReceiptFilename(reference: string): string {
  const safeRef = (reference || "deposit")
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return `chopify-bond-receipt-${safeRef || "deposit"}.pdf`;
}

export function buildBondReceiptText(receipt: CourierBondReceiptData): string {
  const lines = [
    "CHOPIFY · COURIER SECURITY BOND RECEIPT",
    `Status: VERIFIED DEPOSIT (${receipt.paymentProvider || "Moolre"})`,
    `Moolre Reference: ${receipt.reference}`,
    `Receipt ID: ${receipt.id}`,
    `Date: ${formatBondReceiptTimestamp(receipt.createdAt)}`,
    `Amount Deposited: ${money(receipt.amountPesewas)}`,
    `Bond Balance After Deposit: ${money(receipt.balanceAfterPesewas)}`,
    `Courier: ${receipt.courierName || "Registered Courier"}`,
    ...(receipt.courierPhone ? [`Phone: ${receipt.courierPhone}`] : []),
    ...(receipt.ghanaCardId ? [`Ghana Card: ${receipt.ghanaCardId}`] : []),
    ...(receipt.vehicleLabel ? [`Vehicle: ${receipt.vehicleLabel}`] : []),
    ...(receipt.note ? [`Note: ${receipt.note}`] : []),
    `Policy: ${money(receipt.serviceChargePerDropPesewas)}/drop deducted automatically; remaining balance is refundable on exit.`,
    "Official receipt issued by chopify.shop",
  ];
  return lines.join("\n");
}

function pdfAscii(text: string): string {
  return text
    .replace(/GH¢/g, "GHS ")
    .replace(/·/g, "-")
    .replace(/[—–]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function escapePdfString(text: string): string {
  return pdfAscii(text).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function wrapPdfText(text: string, maxChars: number): string[] {
  const clean = pdfAscii(text);
  if (!clean) return [];
  const words = clean.split(" ");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function formatGhsPdf(pesewas: number): string {
  const safe = Number.isFinite(pesewas) ? pesewas : 0;
  return `GHS ${(safe / 100).toFixed(2)}`;
}

/**
 * Generates a self-contained, spec-compliant single-page PDF 1.4 receipt for a
 * Moolre-verified Courier Security Bond deposit. Works offline in browsers and Node.
 */
export function buildBondReceiptPdf(receipt: CourierBondReceiptData): Uint8Array {
  const pageWidth = 595; // A4 width in pt
  const pageHeight = 842; // A4 height in pt
  const marginX = 48;
  const contentWidth = pageWidth - marginX * 2;
  const ops: string[] = [];

  const drawRect = (
    x: number,
    y: number,
    w: number,
    h: number,
    fillRgb: [number, number, number],
    strokeRgb?: [number, number, number],
  ) => {
    ops.push(`${fillRgb[0].toFixed(3)} ${fillRgb[1].toFixed(3)} ${fillRgb[2].toFixed(3)} rg`);
    if (strokeRgb) {
      ops.push(
        `${strokeRgb[0].toFixed(3)} ${strokeRgb[1].toFixed(3)} ${strokeRgb[2].toFixed(3)} RG`,
      );
      ops.push("0.75 w");
      ops.push(`${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re B`);
    } else {
      ops.push(`${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re f`);
    }
  };

  const drawLine = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    rgb: [number, number, number] = [0.89, 0.85, 0.82],
    width = 0.75,
  ) => {
    ops.push(`${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} RG`);
    ops.push(`${width.toFixed(2)} w`);
    ops.push(`${x1.toFixed(1)} ${y1.toFixed(1)} m ${x2.toFixed(1)} ${y2.toFixed(1)} l S`);
  };

  const drawText = (
    text: string,
    x: number,
    y: number,
    options: {
      font?: "F1" | "F2";
      size?: number;
      rgb?: [number, number, number];
    } = {},
  ) => {
    const font = options.font ?? "F1";
    const size = options.size ?? 10;
    const rgb = options.rgb ?? [0.12, 0.09, 0.08];
    ops.push("BT");
    ops.push(`/${font} ${size} Tf`);
    ops.push(`${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} rg`);
    ops.push(`1 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)} Tm`);
    ops.push(`(${escapePdfString(text)}) Tj`);
    ops.push("ET");
  };

  // Warm page frame
  drawRect(0, 0, pageWidth, pageHeight, [1, 1, 1]);

  // Top Chopify Crimson Banner
  const bannerHeight = 96;
  drawRect(0, pageHeight - bannerHeight, pageWidth, bannerHeight, [0.62, 0.165, 0.169]);
  // Gold accent strip beneath banner
  drawRect(0, pageHeight - bannerHeight - 4, pageWidth, 4, [0.957, 0.706, 0.0]);

  drawText("CHOPIFY", marginX, pageHeight - 42, {
    font: "F2",
    size: 22,
    rgb: [1, 1, 1],
  });
  drawText("COURIER SECURITY BOND DEPOSIT RECEIPT", marginX, pageHeight - 62, {
    font: "F2",
    size: 9.5,
    rgb: [0.98, 0.89, 0.86],
  });
  drawText("chopify.shop  -  Accra, Ghana", marginX, pageHeight - 78, {
    font: "F1",
    size: 8.5,
    rgb: [0.94, 0.84, 0.81],
  });

  // Verified badge on right side of banner
  drawRect(pageWidth - marginX - 134, pageHeight - 64, 134, 24, [0.11, 0.45, 0.27]);
  drawText("VERIFIED BY MOOLRE", pageWidth - marginX - 122, pageHeight - 55, {
    font: "F2",
    size: 8.5,
    rgb: [1, 1, 1],
  });

  // Summary financial card
  let cursorY = pageHeight - bannerHeight - 34;
  drawRect(marginX, cursorY - 78, contentWidth, 78, [0.985, 0.976, 0.968], [0.9, 0.86, 0.83]);

  drawText("AMOUNT DEPOSITED", marginX + 18, cursorY - 22, {
    font: "F2",
    size: 8.5,
    rgb: [0.45, 0.39, 0.36],
  });
  drawText(formatGhsPdf(receipt.amountPesewas), marginX + 18, cursorY - 48, {
    font: "F2",
    size: 22,
    rgb: [0.62, 0.165, 0.169],
  });
  drawText(`Ref: ${receipt.reference}`, marginX + 18, cursorY - 66, {
    font: "F1",
    size: 8.5,
    rgb: [0.38, 0.33, 0.31],
  });

  const rightColX = marginX + contentWidth / 2 + 12;
  drawLine(
    marginX + contentWidth / 2 - 4,
    cursorY - 14,
    marginX + contentWidth / 2 - 4,
    cursorY - 64,
    [0.88, 0.84, 0.8],
  );
  drawText("UPDATED BOND HELD", rightColX, cursorY - 22, {
    font: "F2",
    size: 8.5,
    rgb: [0.45, 0.39, 0.36],
  });
  drawText(formatGhsPdf(receipt.balanceAfterPesewas), rightColX, cursorY - 48, {
    font: "F2",
    size: 20,
    rgb: [0.12, 0.09, 0.08],
  });
  drawText(
    `Required minimum: ${formatGhsPdf(receipt.requiredBondPesewas)}`,
    rightColX,
    cursorY - 66,
    {
      font: "F1",
      size: 8.5,
      rgb: [0.38, 0.33, 0.31],
    },
  );

  // Transaction & Courier Details Table
  cursorY -= 108;
  drawText("TRANSACTION & COURIER DETAILS", marginX, cursorY, {
    font: "F2",
    size: 9.5,
    rgb: [0.62, 0.165, 0.169],
  });
  cursorY -= 10;
  drawLine(marginX, cursorY, marginX + contentWidth, cursorY, [0.62, 0.165, 0.169], 1.1);
  cursorY -= 22;

  const rows: Array<[string, string]> = [
    ["Receipt ID", receipt.id],
    ["Moolre Reference", receipt.reference],
    ["Payment Gateway", receipt.paymentProvider || "Moolre (Ghana MoMo / Card)"],
    ["Date & Time", formatBondReceiptTimestamp(receipt.createdAt)],
    ["Courier Name", receipt.courierName || "Registered Courier"],
    ["Registered Phone", receipt.courierPhone || "On file"],
    ...(receipt.courierEmail ? [["Email", receipt.courierEmail] as [string, string]] : []),
    ...(receipt.ghanaCardId ? [["Ghana Card ID", receipt.ghanaCardId] as [string, string]] : []),
    ...(receipt.vehicleLabel
      ? [["Vehicle / Plate", receipt.vehicleLabel] as [string, string]]
      : []),
    ["Deposit Status", "Confirmed & Credited"],
  ];

  for (const [label, value] of rows) {
    drawText(label, marginX, cursorY, {
      font: "F2",
      size: 9.5,
      rgb: [0.42, 0.37, 0.35],
    });
    drawText(value, marginX + 165, cursorY, {
      font: "F1",
      size: 9.5,
      rgb: [0.12, 0.09, 0.08],
    });
    cursorY -= 10;
    drawLine(marginX, cursorY, marginX + contentWidth, cursorY);
    cursorY -= 18;
  }

  // Note block
  if (receipt.note.trim()) {
    cursorY -= 4;
    drawText("GATEWAY NOTE", marginX, cursorY, {
      font: "F2",
      size: 8.5,
      rgb: [0.45, 0.39, 0.36],
    });
    cursorY -= 15;
    for (const line of wrapPdfText(receipt.note, 86)) {
      drawText(line, marginX, cursorY, {
        font: "F1",
        size: 9.5,
        rgb: [0.22, 0.18, 0.16],
      });
      cursorY -= 13;
    }
  }

  // Refundability Policy Box
  cursorY -= 14;
  const policyLines = wrapPdfText(
    `Refundable Security Bond Policy: ${formatGhsPdf(receipt.serviceChargePerDropPesewas)} is deducted automatically per completed delivery. Any remaining unspent Security Bond balance is refundable to your registered Mobile Money wallet upon courier account exit, subject to cleared COD reconciliations.`,
    84,
  );
  const policyBoxHeight = Math.max(54, 24 + policyLines.length * 13);
  drawRect(
    marginX,
    cursorY - policyBoxHeight,
    contentWidth,
    policyBoxHeight,
    [0.985, 0.976, 0.968],
    [0.9, 0.86, 0.83],
  );
  let policyY = cursorY - 18;
  for (const line of policyLines) {
    drawText(line, marginX + 14, policyY, {
      font: "F1",
      size: 8.8,
      rgb: [0.3, 0.25, 0.23],
    });
    policyY -= 13;
  }

  // Footer
  drawLine(marginX, 62, marginX + contentWidth, 62, [0.89, 0.85, 0.82], 0.75);
  drawText(
    "Chopify - Official Electronic Receipt - Generated from verified Moolre ledger",
    marginX,
    46,
    {
      font: "F1",
      size: 8.5,
      rgb: [0.48, 0.43, 0.4],
    },
  );
  drawText("https://chopify.shop", pageWidth - marginX - 88, 46, {
    font: "F2",
    size: 8.5,
    rgb: [0.62, 0.165, 0.169],
  });

  const streamContent = `${ops.join("\n")}\n`;
  const encoder = new TextEncoder();
  const streamBytes = encoder.encode(streamContent);

  const objects: string[] = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n`,
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n",
    `6 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n${streamContent}endstream\nendobj\n`,
  ];

  const header = "%PDF-1.4\n";
  const offsets: number[] = [0];
  let cursor = encoder.encode(header).length;
  const chunks: Uint8Array[] = [encoder.encode(header)];

  for (const obj of objects) {
    offsets.push(cursor);
    const bytes = encoder.encode(obj);
    chunks.push(bytes);
    cursor += bytes.length;
  }

  const xrefStart = cursor;
  const xrefLines = [`xref\n0 ${objects.length + 1}\n`, "0000000000 65535 f \n"];
  for (let i = 1; i <= objects.length; i += 1) {
    xrefLines.push(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  chunks.push(encoder.encode(xrefLines.join("") + trailer));

  const totalLength = chunks.reduce((sum, part) => sum + part.length, 0);
  const output = new Uint8Array(totalLength);
  let writeOffset = 0;
  for (const part of chunks) {
    output.set(part, writeOffset);
    writeOffset += part.length;
  }
  return output;
}
