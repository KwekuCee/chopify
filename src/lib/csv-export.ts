/**
 * Sanitizes a CSV cell against formula injection (Excel/Sheets) and applies
 * RFC-4180 quoting cleanly.
 */
export function escapeCsvCell(raw: unknown): string {
  let value = raw === null || raw === undefined ? "" : String(raw);
  // Neutralize spreadsheet formula triggers if a cell starts with =, +, -, @, tab, or CR.
  if (/^[=+\-@\t\r]/.test(value)) {
    value = `'${value}`;
  }
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function buildCsvDocument(headers: string[], rows: Array<Array<unknown>>): string {
  const headerLine = headers.map(escapeCsvCell).join(",");
  const dataLines = rows.map((row) => row.map(escapeCsvCell).join(","));
  return [headerLine, ...dataLines].join("\r\n");
}

export function pesewasToCsvGhs(pesewas: number | undefined | null): string {
  const safe = typeof pesewas === "number" && Number.isFinite(pesewas) ? pesewas : 0;
  return (Math.round(safe) / 100).toFixed(2);
}

export function downloadCsvFile(filename: string, csvContent: string): void {
  if (typeof window === "undefined") return;
  const safeName = filename.trim().replace(/[^a-zA-Z0-9._-]/g, "-") || "chopify-export.csv";
  const blob = new Blob([`\uFEFF${csvContent}`], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = safeName.endsWith(".csv") ? safeName : `${safeName}.csv`;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
