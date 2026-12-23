import type { LoadedAsset, ShirtConfig } from "../config/schema";
import { CAMERA_PRESETS, type CameraPreset, type StudioScene } from "./studio";

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = src;
  });
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * Generates a high-resolution 2×2 voting mockup PNG (Front, Back, Left Sleeve, Right Sleeve)
 * with class/design header and color swatches.
 */
export async function exportVotingMockupPng(
  studio: StudioScene,
  config: ShirtConfig,
): Promise<void> {
  const tileW = 1024;
  const tileH = 768;
  const gap = 24;
  const pad = 32;

  // Color swatches on right side of header (wrap onto 2 rows when >5 swatches)
  const grad = config.colors?.body_gradient;
  const extraStops = grad?.enabled
    ? (Array.isArray(grad.stops) && grad.stops.length > 0
      ? grad.stops
      : grad.color_end ? [grad.color_end] : [])
    : [];
  const showTrim = config.colors?.show_trim !== false;
  const swatchEntries: Array<[string, string]> = [
    [extraStops.length > 0 ? "Body 1" : "Body", config.colors?.body || "#F5F5F0"],
    ...extraStops.slice(0, 4).map((hex, i) => [`Body ${i + 2}`, hex] as [string, string]),
    ["Collar", config.colors?.collar || "#1B2A4A"],
    ...(showTrim && config.colors?.trim ? ([["Trim", config.colors.trim]] as Array<[string, string]>) : []),
    ["Placket", config.colors?.placket || "#1B2A4A"],
    ["Buttons", config.colors?.buttons || "#FFFFFF"],
  ];

  const maxPerRow = 5;
  const swatchRows = Math.ceil(swatchEntries.length / maxPerRow);
  const rowStride = 102;
  const headerH = swatchRows > 1 ? 140 + (swatchRows - 1) * rowStride : 140;

  const sheet = document.createElement("canvas");
  sheet.width = pad * 2 + tileW * 2 + gap;
  sheet.height = pad * 2 + headerH + tileH * 2 + gap;
  const ctx = sheet.getContext("2d");
  if (!ctx) return;

  // Background
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(0, 0, sheet.width, sheet.height);

  const swatchStep = 90;
  const swatchSize = 48;
  const colsInFirstRow = Math.min(swatchEntries.length, maxPerRow);
  const swatchStartX = sheet.width - pad - colsInFirstRow * swatchStep;
  const sy = pad + 18;
  const maxHeaderTextW = Math.max(200, swatchStartX - pad - 32);

  // Header
  const className = config.meta?.class_name || "Class Submission";
  const designName = config.meta?.design_name || "IP Polo Design";
  const authors = config.meta?.authors?.filter(Boolean).join(", ");

  ctx.textAlign = "left";
  ctx.fillStyle = "#0f172a";
  ctx.font = "700 42px Inter, system-ui, sans-serif";
  ctx.fillText(`${className} — ${designName}`, pad, pad + 48, maxHeaderTextW);

  ctx.fillStyle = "#475569";
  ctx.font = "400 22px Inter, system-ui, sans-serif";
  ctx.fillText(
    authors ? `Authors: ${authors}` : "IP Shirt Studio — Department Polo Design",
    pad,
    pad + 86,
    maxHeaderTextW,
  );

  // Draw centered swatches (wrapping neatly onto a second row when >5)
  swatchEntries.forEach(([label, hex], idx) => {
    const row = Math.floor(idx / maxPerRow);
    const col = idx % maxPerRow;
    const rowCount = Math.min(maxPerRow, swatchEntries.length - row * maxPerRow);
    const rowStartX = sheet.width - pad - rowCount * swatchStep;
    const centerX = rowStartX + col * swatchStep + swatchStep / 2;
    const rowY = sy + row * rowStride;
    ctx.fillStyle = hex;
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(centerX - swatchSize / 2, rowY, swatchSize, swatchSize, 10);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.fillStyle = "#334155";
    ctx.font = "600 14px Inter, system-ui, sans-serif";
    ctx.fillText(label, centerX, rowY + 68);
    ctx.fillStyle = "#64748b";
    ctx.font = "400 12px monospace";
    ctx.fillText(hex.toUpperCase(), centerX, rowY + 86);
  });
  ctx.textAlign = "left";

  // Render 4 camera views
  const presets: CameraPreset[] = ["front", "back", "left", "right"];
  for (let i = 0; i < presets.length; i++) {
    const preset = presets[i];
    const dataUrl = studio.renderSnapshot(preset);
    const img = await loadImage(dataUrl);

    const col = i % 2;
    const row = Math.floor(i / 2);
    const dx = pad + col * (tileW + gap);
    const dy = pad + headerH + row * (tileH + gap);

    // Tile card
    ctx.save();
    ctx.fillStyle = "#f1f5f9";
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(dx, dy, tileW, tileH, 16);
    ctx.fill();
    ctx.stroke();
    ctx.clip();

    // Cover-fit snapshot inside tile
    const imgAspect = img.width / img.height;
    const tileAspect = tileW / tileH;
    let drawW = tileW;
    let drawH = tileH;
    let ox = dx;
    let oy = dy;
    if (imgAspect > tileAspect) {
      drawW = tileH * imgAspect;
      ox = dx - (drawW - tileW) / 2;
    } else {
      drawH = tileW / imgAspect;
      oy = dy - (drawH - tileH) / 2;
    }
    ctx.drawImage(img, ox, oy, drawW, drawH);

    // Label pill (set font before measureText so all tiles size consistently)
    const label = CAMERA_PRESETS[preset].label.toUpperCase();
    ctx.font = "700 16px Inter, system-ui, sans-serif";
    const pillW = ctx.measureText(label).width + 44;
    ctx.fillStyle = "rgba(15, 23, 42, 0.78)";
    ctx.beginPath();
    ctx.roundRect(dx + 20, dy + 20, pillW, 38, 19);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.fillText(label, dx + 42, dy + 45);
    ctx.restore();
  }

  await new Promise<void>((resolve) => {
    sheet.toBlob((blob) => {
      if (blob) {
        const safeName = className.replace(/[^a-z0-9_-]+/gi, "_");
        triggerDownload(blob, `1_Mockup_For_Voting_${safeName}.png`);
      }
      resolve();
    }, "image/png");
  });
}

/**
 * Exports the current shirt.json and all loaded assets as a reproducible ZIP bundle.
 */
export async function exportProjectBundleZip(
  jsonText: string,
  assets: Map<string, LoadedAsset>,
  filename = "shirt_config_bundle.zip",
): Promise<void> {
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  zip.file("shirt.json", jsonText);
  for (const [path, asset] of assets.entries()) {
    zip.file(path, asset.blob);
  }
  const blob = await zip.generateAsync({ type: "blob" });
  triggerDownload(blob, filename);
}
