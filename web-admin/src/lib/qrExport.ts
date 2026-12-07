import type { IssuedVoterKey } from "../types/election";

export interface QrPassImageMeta {
  electionTitle: string;
  item: IssuedVoterKey;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosDateTime(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getFullYear());
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);
  const dosTime = (hours << 11) | (minutes << 5) | seconds;
  const dosDate = ((year - 1980) << 9) | (month << 5) | day;
  return { dosTime, dosDate };
}

/**
 * Packages binary files (e.g. already-compressed PNGs) into a standard
 * PKWARE STORED ZIP archive with UTF-8 filenames and CRC-32 checksums.
 */
export function buildStoredZip(
  files: Array<{ name: string; data: Uint8Array }>,
  timestamp: Date = new Date(),
): Uint8Array {
  const encoder = new TextEncoder();
  const { dosTime, dosDate } = toDosDateTime(timestamp);

  const prepared = files.map((file) => {
    const nameBytes = encoder.encode(file.name);
    const crc = computeCrc32(file.data);
    return { nameBytes, data: file.data, crc, offset: 0 };
  });

  let localTotal = 0;
  let centralTotal = 0;
  for (const entry of prepared) {
    entry.offset = localTotal;
    localTotal += 30 + entry.nameBytes.length + entry.data.length;
    centralTotal += 46 + entry.nameBytes.length;
  }

  const totalSize = localTotal + centralTotal + 22;
  const output = new Uint8Array(totalSize);
  const view = new DataView(output.buffer);

  let ptr = 0;
  for (const entry of prepared) {
    view.setUint32(ptr, 0x04034b50, true);
    view.setUint16(ptr + 4, 20, true);
    view.setUint16(ptr + 6, 0x0800, true);
    view.setUint16(ptr + 8, 0, true);
    view.setUint16(ptr + 10, dosTime, true);
    view.setUint16(ptr + 12, dosDate, true);
    view.setUint32(ptr + 14, entry.crc, true);
    view.setUint32(ptr + 18, entry.data.length, true);
    view.setUint32(ptr + 22, entry.data.length, true);
    view.setUint16(ptr + 26, entry.nameBytes.length, true);
    view.setUint16(ptr + 28, 0, true);
    ptr += 30;
    output.set(entry.nameBytes, ptr);
    ptr += entry.nameBytes.length;
    output.set(entry.data, ptr);
    ptr += entry.data.length;
  }

  const centralDirOffset = ptr;
  for (const entry of prepared) {
    view.setUint32(ptr, 0x02014b50, true);
    view.setUint16(ptr + 4, 20, true);
    view.setUint16(ptr + 6, 20, true);
    view.setUint16(ptr + 8, 0x0800, true);
    view.setUint16(ptr + 10, 0, true);
    view.setUint16(ptr + 12, dosTime, true);
    view.setUint16(ptr + 14, dosDate, true);
    view.setUint32(ptr + 16, entry.crc, true);
    view.setUint32(ptr + 20, entry.data.length, true);
    view.setUint32(ptr + 24, entry.data.length, true);
    view.setUint16(ptr + 28, entry.nameBytes.length, true);
    view.setUint16(ptr + 30, 0, true);
    view.setUint16(ptr + 32, 0, true);
    view.setUint16(ptr + 34, 0, true);
    view.setUint16(ptr + 36, 0, true);
    view.setUint32(ptr + 38, 0, true);
    view.setUint32(ptr + 42, entry.offset, true);
    ptr += 46;
    output.set(entry.nameBytes, ptr);
    ptr += entry.nameBytes.length;
  }

  view.setUint32(ptr, 0x06054b50, true);
  view.setUint16(ptr + 4, 0, true);
  view.setUint16(ptr + 6, 0, true);
  view.setUint16(ptr + 8, prepared.length, true);
  view.setUint16(ptr + 10, prepared.length, true);
  view.setUint32(ptr + 12, centralTotal, true);
  view.setUint32(ptr + 16, centralDirOffset, true);
  view.setUint16(ptr + 20, 0, true);

  return output;
}

export function sanitizeFileSlug(input: string, fallback = "boto"): string {
  const cleaned = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return cleaned || fallback;
}

export function buildQrPassFilename(item: IssuedVoterKey): string {
  const groupSlug = sanitizeFileSlug(item.label_or_group, "pass");
  const keySlug = item.plaintext_key.replace(/[^A-Za-z0-9-]+/g, "");
  return `${groupSlug}-${keySlug}.png`;
}

function loadSvgAsImage(svgElement: SVGSVGElement, targetSize: number): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const cloned = svgElement.cloneNode(true) as SVGSVGElement;
    cloned.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    cloned.setAttribute("width", String(targetSize));
    cloned.setAttribute("height", String(targetSize));

    const serializer = new XMLSerializer();
    const svgString = serializer.serializeToString(cloned);
    const svgBlob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(svgBlob);

    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not render QR code image."));
    };
    img.src = url;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function truncateCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

/**
 * Renders a single generated voter QR pass as a crisp, high-DPI scannable PNG card.
 */
export async function renderQrPassPngBlob(
  svgElement: SVGSVGElement,
  meta: QrPassImageMeta,
): Promise<Blob> {
  const width = 720;
  const height = 960;
  const qrSize = 480;
  const qrImg = await loadSvgAsImage(svgElement, qrSize);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas rendering is unavailable in this browser.");
  }

  // Clean high-contrast white backdrop for reliable optical & gallery QR scanning
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);

  // Subtle outer card border
  drawRoundedRect(ctx, 24, 24, width - 48, height - 48, 28);
  ctx.strokeStyle = "#e4e4e7";
  ctx.lineWidth = 2;
  ctx.stroke();

  // Header badge & election title
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#52525b";
  ctx.font = "600 18px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
  ctx.fillText("BOTO VOTER PASS", width / 2, 74);

  ctx.fillStyle = "#09090b";
  ctx.font = "700 28px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.fillText(truncateCanvasText(ctx, meta.electionTitle, width - 120), width / 2, 118);

  ctx.fillStyle = "#52525b";
  ctx.font = "500 20px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.fillText(truncateCanvasText(ctx, meta.item.label_or_group, width - 120), width / 2, 154);

  // Crisp QR container with generous quiet zone
  const boxX = (width - (qrSize + 48)) / 2;
  const boxY = 192;
  drawRoundedRect(ctx, boxX, boxY, qrSize + 48, qrSize + 48, 24);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.strokeStyle = "#e4e4e7";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(qrImg, boxX + 24, boxY + 24, qrSize, qrSize);
  ctx.imageSmoothingEnabled = true;

  // Plaintext voter key pill
  const keyPillY = boxY + qrSize + 74;
  drawRoundedRect(ctx, 72, keyPillY, width - 144, 72, 16);
  ctx.fillStyle = "#f4f4f5";
  ctx.fill();

  ctx.fillStyle = "#09090b";
  ctx.font = "700 26px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
  ctx.fillText(meta.item.plaintext_key, width / 2, keyPillY + 37);

  // Expiration timestamp & scan/upload hint
  if (meta.item.expires_at) {
    ctx.fillStyle = "#52525b";
    ctx.font = "500 17px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
    const validText = `Valid until ${new Date(meta.item.expires_at).toLocaleString()}`;
    ctx.fillText(truncateCanvasText(ctx, validText, width - 110), width / 2, keyPillY + 104);
  }

  ctx.fillStyle = "#71717a";
  ctx.font = "500 16px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.fillText("Scan or upload this image in the BOTO Voter App", width / 2, height - 58);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Failed to encode QR pass PNG."));
    }, "image/png");
  });
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
