import { formatCurrency } from "./utils";

export interface ThermalSlipData {
  stationName: string;
  slipNumber?: string;
  dateStr: string;
  fuelType: string;
  quantityLiters: number;
  ratePerLiter: number;
  totalAmount: number;
  paymentMode: string;
  vehicleNumber?: string | null;
  customerName?: string | null;
  customerBalance?: number | null;
}

export type PaperWidth = "58mm" | "80mm";

const BLE_PRINTER_SERVICES = [
  "000018f0-0000-1000-8000-00805f9b34fb",
  "0000ff00-0000-1000-8000-00805f9b34fb",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455",
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
];

function padLine(left: string, right: string, cols: number): string {
  const maxLeft = Math.max(4, cols - right.length - 1);
  const trimmedLeft = left.slice(0, maxLeft);
  const spaces = Math.max(1, cols - trimmedLeft.length - right.length);
  return `${trimmedLeft}${" ".repeat(spaces)}${right}`;
}

export function buildSlipPlainLines(data: ThermalSlipData, width: PaperWidth = "58mm"): string[] {
  const cols = width === "80mm" ? 42 : 32;
  const sep = "-".repeat(cols);
  const lines: string[] = [
    data.stationName.toUpperCase().slice(0, cols),
    padLine("Date:", data.dateStr, cols),
  ];
  if (data.slipNumber) {
    lines.push(padLine("Slip #:", data.slipNumber, cols));
  }
  lines.push(sep);
  lines.push(padLine("Fuel:", data.fuelType, cols));
  lines.push(padLine("Rate:", `Rs ${Number(data.ratePerLiter ?? 0).toFixed(2)}/L`, cols));
  lines.push(padLine("Litres:", `${Number(data.quantityLiters ?? 0).toFixed(2)} L`, cols));
  lines.push(padLine("Mode:", data.paymentMode, cols));
  if (data.vehicleNumber) {
    lines.push(padLine("Vehicle:", data.vehicleNumber, cols));
  }
  if (data.customerName) {
    lines.push(padLine("Party:", data.customerName, cols));
  }
  lines.push(sep);
  lines.push(padLine("TOTAL:", `Rs ${Number(data.totalAmount ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`, cols));
  if (data.customerBalance !== null && data.customerBalance !== undefined) {
    lines.push(padLine("Baaki:", `Rs ${Number(data.customerBalance).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`, cols));
  }
  lines.push(sep);
  lines.push("Thank you! Drive safe.");
  lines.push("");
  return lines;
}

/**
 * Generates raw ESC/POS byte buffer (ESC @ init + text lines + feed + partial cut).
 */
export function buildEscPosSlipBytes(data: ThermalSlipData, width: PaperWidth = "58mm"): Uint8Array {
  const lines = buildSlipPlainLines(data, width);
  const body = lines.join("\n") + "\n\n\n";
  const encoder = new TextEncoder();
  const textBytes = encoder.encode(body);
  const init = [0x1b, 0x40]; // ESC @ initialize
  const cut = [0x1d, 0x56, 0x42, 0x00]; // GS V B 0 partial cut
  const out = new Uint8Array(init.length + textBytes.length + cut.length);
  out.set(init, 0);
  out.set(textBytes, init.length);
  out.set(cut, init.length + textBytes.length);
  return out;
}

export function isWebBluetoothSupported(): boolean {
  return typeof navigator !== "undefined" && Boolean((navigator as any).bluetooth);
}

/**
 * Connects to a BLE thermal printer (note: classic Bluetooth SPP printers require RawBT / image share).
 */
export async function printViaWebBluetooth(
  data: ThermalSlipData,
  width: PaperWidth = "58mm"
): Promise<void> {
  if (!isWebBluetoothSupported()) {
    throw new Error("Web Bluetooth is browser/phone par available nahi hai. Share Slip Image ya System Print use karein.");
  }
  const navBt = (navigator as any).bluetooth;
  const device = await navBt.requestDevice({
    acceptAllDevices: true,
    optionalServices: BLE_PRINTER_SERVICES,
  });
  const server = await device.gatt.connect();
  const services = await server.getPrimaryServices();
  let writableChar: any = null;
  for (const svc of services) {
    const chars = await svc.getCharacteristics();
    writableChar = chars.find(
      (c: any) => c.properties?.write || c.properties?.writeWithoutResponse
    );
    if (writableChar) break;
  }
  if (!writableChar) {
    throw new Error("BLE printer mein writable print characteristic nahi mila. Classic BT ke liye Share Image / RawBT use karein.");
  }

  const bytes = buildEscPosSlipBytes(data, width);
  // Chunk at 20-byte safe BLE ATT MTU size
  for (let i = 0; i < bytes.length; i += 20) {
    await writableChar.writeValue(bytes.slice(i, i + 20));
  }
}

/**
 * Opens a clean 58mm / 80mm thermal stylesheet window for system / Android Print Service / USB printers.
 */
export function printHtmlSlip(data: ThermalSlipData, width: PaperWidth = "58mm"): void {
  const lines = buildSlipPlainLines(data, width);
  const w = window.open("", "_blank", "width=360,height=640");
  if (!w) {
    window.print();
    return;
  }
  const escaped = lines
    .map((l) => l.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"))
    .join("\n");
  w.document.write(`<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>Slip ${data.slipNumber || ""}</title>
<style>
  @page { size: ${width} auto; margin: 2mm; }
  body { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 12px; width: ${width}; margin: 0; padding: 4px; color: #000; }
  pre { margin: 0; white-space: pre-wrap; line-height: 1.35; font-weight: 600; }
</style>
</head>
<body><pre>${escaped}</pre><script>window.onload=function(){window.print();}</script></body>
</html>`);
  w.document.close();
}

/**
 * Renders a crisp high-contrast slip PNG Blob so Android/iOS users can share to any classic BT printer app or WhatsApp.
 */
export async function renderReceiptCanvasBlob(
  data: ThermalSlipData,
  width: PaperWidth = "58mm"
): Promise<Blob | null> {
  if (typeof document === "undefined") return null;
  const lines = buildSlipPlainLines(data, width);
  const canvasWidth = width === "80mm" ? 560 : 384;
  const lineH = 26;
  const canvas = document.createElement("canvas");
  canvas.width = canvasWidth;
  canvas.height = Math.max(240, lines.length * lineH + 40);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#111827";
  ctx.font = "bold 17px monospace";
  lines.forEach((line, idx) => {
    ctx.fillText(line, 16, 30 + idx * lineH);
  });

  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), "image/png"));
}

export function buildSlipWhatsAppText(data: ThermalSlipData): string {
  const amt = formatCurrency(data.totalAmount);
  return [
    `*${data.stationName}*`,
    `Date: ${data.dateStr}${data.slipNumber ? ` | Slip #${data.slipNumber}` : ""}`,
    `Fuel: ${data.fuelType} — ${Number(data.quantityLiters ?? 0).toFixed(2)} L @ ₹${Number(data.ratePerLiter ?? 0).toFixed(2)}`,
    data.vehicleNumber ? `Vehicle: ${data.vehicleNumber}` : null,
    data.customerName ? `Party: ${data.customerName}` : null,
    `*Total: ${amt}* (${data.paymentMode})`,
  ]
    .filter(Boolean)
    .join("\n");
}
