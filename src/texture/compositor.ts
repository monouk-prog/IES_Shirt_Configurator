import * as THREE from "three";
import type { LoadedAsset, ShirtConfig } from "../config/schema";
import { normalizeAssetPath } from "../config/validator";

/**
 * Texture resolution for the offscreen polo fabric canvas.
 * Matches a standard 2048x2048 UV atlas for crisp print previews.
 */
export const TEXTURE_SIZE = 2048;

export interface UVZone {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  color: string;
}

/**
 * Normalized UV zone coordinates (0..1) mapped onto the main polo fabric canvas.
 * Toggle "UV Debug" in the viewer to inspect how these align with polo_shirt.glb's
 * UV islands and adjust these values to calibrate exact placement.
 */
export const UV_ZONES: Record<
  "front_left_chest" | "back" | "left_sleeve" | "right_sleeve",
  UVZone
> = {
  front_left_chest: {
    x: 0.28,
    y: 0.28,
    w: 0.14,
    h: 0.14,
    label: "FRONT LEFT CHEST",
    color: "#2563eb",
  },
  back: {
    x: 0.52,
    y: 0.26,
    w: 0.36,
    h: 0.3,
    label: "BACK",
    color: "#16a34a",
  },
  left_sleeve: {
    x: 0.06,
    y: 0.62,
    w: 0.2,
    h: 0.16,
    label: "LEFT SLEEVE",
    color: "#d97706",
  },
  right_sleeve: {
    x: 0.74,
    y: 0.62,
    w: 0.2,
    h: 0.16,
    label: "RIGHT SLEEVE",
    color: "#dc2626",
  },
};

export class ShirtTextureCompositor {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  readonly texture: THREE.CanvasTexture;
  private baseImage: CanvasImageSource | null = null;

  constructor(size = TEXTURE_SIZE) {
    this.canvas = document.createElement("canvas");
    this.canvas.width = size;
    this.canvas.height = size;
    const ctx = this.canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Could not initialize 2D canvas context.");
    }
    this.ctx = ctx;

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.flipY = false; // glTF UV convention
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
  }

  setBaseImage(img: CanvasImageSource | null): void {
    this.baseImage = img;
  }

  setMaxAnisotropy(maxAnisotropy: number): void {
    this.texture.anisotropy = Math.min(8, maxAnisotropy);
  }

  render(
    config: ShirtConfig,
    assets: Map<string, LoadedAsset>,
    options: { uvDebug?: boolean } = {},
  ): void {
    const { ctx, canvas } = this;
    const S = canvas.width;

    // 1. Base body color
    ctx.save();
    ctx.fillStyle = config.colors?.body || "#F5F5F0";
    ctx.fillRect(0, 0, S, S);

    // 2. Blend subtle fabric grain/shading from original GLB texture if available
    if (this.baseImage) {
      ctx.globalCompositeOperation = "multiply";
      ctx.globalAlpha = options.uvDebug ? 0.5 : 0.22;
      ctx.drawImage(this.baseImage, 0, 0, S, S);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
    }
    ctx.restore();

    // 3. Optional UV debug grid & zone boxes
    if (options.uvDebug) {
      this.drawUVGrid();
    }

    // 4. Draw placements
    const p = config.placements ?? {};

    // Front left chest
    if (p.front_left_chest) {
      const z = UV_ZONES.front_left_chest;
      const cx = (z.x + z.w / 2) * S + (p.front_left_chest.offset?.x ?? 0);
      const cy = (z.y + z.h / 2) * S + (p.front_left_chest.offset?.y ?? 0);
      const scale = p.front_left_chest.scale ?? 1.0;
      const rot = ((p.front_left_chest.rotation ?? 0) * Math.PI) / 180;

      if (
        p.front_left_chest.asset &&
        (p.front_left_chest.type === "image" || p.front_left_chest.type === "both")
      ) {
        const asset = assets.get(normalizeAssetPath(p.front_left_chest.asset));
        if (asset) {
          this.drawImageCentered(asset.image, cx, cy, z.w * S * 0.78 * scale, rot);
        }
      }

      if (
        p.front_left_chest.text &&
        (p.front_left_chest.type === "text" || p.front_left_chest.type === "both")
      ) {
        ctx.save();
        ctx.translate(cx, cy + (p.front_left_chest.type === "both" ? z.h * S * 0.34 : 0));
        ctx.rotate(rot);
        ctx.font = `700 ${Math.round((p.front_left_chest.size ?? 26) * scale)}px ${p.front_left_chest.font || "Inter, sans-serif"}`;
        ctx.fillStyle = p.front_left_chest.color || "#1B2A4A";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(p.front_left_chest.text, 0, 0);
        ctx.restore();
      }
    }

    // Back
    if (p.back) {
      const z = UV_ZONES.back;
      const cx = (z.x + z.w / 2) * S;
      const cy = (z.y + z.h / 2) * S;

      if (p.back.asset) {
        const asset = assets.get(normalizeAssetPath(p.back.asset));
        if (asset) {
          const rot = ((p.back.rotation ?? 0) * Math.PI) / 180;
          const scale = p.back.scale ?? 1.0;
          this.drawImageCentered(
            asset.image,
            cx + (p.back.offset?.x ?? 0),
            cy + (p.back.offset?.y ?? 0),
            z.w * S * 0.65 * scale,
            rot,
          );
        }
      }

      if (p.back.department_text?.text) {
        const t = p.back.department_text;
        ctx.save();
        ctx.font = `700 ${t.size ?? 48}px ${t.font || "Montserrat, sans-serif"}`;
        ctx.fillStyle = t.color || "#1B2A4A";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(t.text, cx + (t.offset?.x ?? 0), cy - 30 + (t.offset?.y ?? 0));
        ctx.restore();
      }

      if (p.back.program_text?.text) {
        const t = p.back.program_text;
        ctx.save();
        ctx.font = `500 ${t.size ?? 26}px ${t.font || "Inter, sans-serif"}`;
        ctx.fillStyle = t.color || "#334155";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(t.text, cx + (t.offset?.x ?? 0), cy - 30 + (t.offset?.y ?? 0));
        ctx.restore();
      }
    }

    // Left & Right sleeves
    this.drawSleeve("left_sleeve", p.left_sleeve, assets);
    this.drawSleeve("right_sleeve", p.right_sleeve, assets);

    // Draw zone boxes on top when debugging
    if (options.uvDebug) {
      this.drawZoneBoxes();
    }

    this.texture.needsUpdate = true;
  }

  private drawSleeve(
    zoneKey: "left_sleeve" | "right_sleeve",
    sleeve: ShirtConfig["placements"]["left_sleeve"],
    assets: Map<string, LoadedAsset>,
  ): void {
    if (!sleeve) return;
    const { ctx, canvas } = this;
    const S = canvas.width;
    const z = UV_ZONES[zoneKey];
    const cx = (z.x + z.w / 2) * S + (sleeve.offset?.x ?? 0);
    const cy = (z.y + z.h / 2) * S + (sleeve.offset?.y ?? 0);
    const scale = sleeve.scale ?? 1.0;
    const rot = ((sleeve.rotation ?? 0) * Math.PI) / 180;

    if (sleeve.asset) {
      const asset = assets.get(normalizeAssetPath(sleeve.asset));
      if (asset) {
        this.drawImageCentered(asset.image, cx, cy, z.w * S * 0.6 * scale, rot);
      }
    }

    const lines = [sleeve.generation, sleeve.major].filter((s): s is string => Boolean(s?.trim()));
    if (lines.length > 0) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      ctx.fillStyle = sleeve.color || "#1B2A4A";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const fontFamily = sleeve.font || "Montserrat, sans-serif";
      const lineGap = 38 * scale;
      const startY = -((lines.length - 1) * lineGap) / 2;

      lines.forEach((line, idx) => {
        const size = idx === 0 ? Math.round(34 * scale) : Math.round(42 * scale);
        ctx.font = `700 ${size}px ${fontFamily}`;
        ctx.fillText(line, 0, startY + idx * lineGap);
      });
      ctx.restore();
    }
  }

  private drawImageCentered(
    img: HTMLImageElement,
    cx: number,
    cy: number,
    targetSize: number,
    rotationRad: number,
  ): void {
    const aspect = img.width > 0 && img.height > 0 ? img.width / img.height : 1;
    let drawW = targetSize;
    let drawH = targetSize;
    if (aspect > 1) {
      drawH = targetSize / aspect;
    } else {
      drawW = targetSize * aspect;
    }

    const { ctx } = this;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rotationRad);
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();
  }

  private drawUVGrid(): void {
    const { ctx, canvas } = this;
    const S = canvas.width;
    const steps = 10;

    ctx.save();
    ctx.strokeStyle = "rgba(15, 23, 42, 0.16)";
    ctx.lineWidth = 2;

    for (let i = 0; i <= steps; i++) {
      const pos = (i / steps) * S;
      ctx.beginPath();
      ctx.moveTo(pos, 0);
      ctx.lineTo(pos, S);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, pos);
      ctx.lineTo(S, pos);
      ctx.stroke();
    }

    // Coordinate labels
    ctx.fillStyle = "rgba(15, 23, 42, 0.6)";
    ctx.font = "600 22px monospace";
    for (let ix = 0; ix < steps; ix++) {
      for (let iy = 0; iy < steps; iy++) {
        ctx.fillText(
          `${(ix / 10).toFixed(1)},${(iy / 10).toFixed(1)}`,
          ix * (S / steps) + 8,
          iy * (S / steps) + 26,
        );
      }
    }
    ctx.restore();
  }

  private drawZoneBoxes(): void {
    const { ctx, canvas } = this;
    const S = canvas.width;

    ctx.save();
    for (const zone of Object.values(UV_ZONES)) {
      const x = zone.x * S;
      const y = zone.y * S;
      const w = zone.w * S;
      const h = zone.h * S;
      ctx.strokeStyle = zone.color;
      ctx.lineWidth = 6;
      ctx.setLineDash([16, 10]);
      ctx.strokeRect(x, y, w, h);

      ctx.setLineDash([]);
      ctx.fillStyle = zone.color;
      ctx.font = "700 24px monospace";
      ctx.fillText(zone.label, x + 8, y - 10);
    }
    ctx.restore();
  }

  dispose(): void {
    this.texture.dispose();
  }
}
