import * as THREE from "three";
import { DecalGeometry } from "three/addons/geometries/DecalGeometry.js";
import type { ImageBlock, LoadedAsset, ShirtConfig, TextBlock, ZoneBlock, ZonePlacement } from "../config/schema";
import { resolveAsset } from "../config/validator";

export type DecalZoneKey = "front_left_chest" | "back" | "left_sleeve" | "right_sleeve";

interface ZoneRaySpec {
  /** Normalized coordinates relative to the shirt's bounding box center/size */
  originFn: (box: THREE.Box3, size: THREE.Vector3, center: THREE.Vector3, ox: number, oy: number) => THREE.Vector3;
  dir: THREE.Vector3;
  baseWidth: number;
  baseHeight: number;
  depth: number;
  baseRotationDeg: number;
  canvasW: number;
  canvasH: number;
}

/**
 * Raycast specs in normalized world space (shirt height ~2.0, centered at 0,0,0).
 * Front of shirt faces +Z (buttons are on +Z).
 * Wearer's left = +X (viewer's right when facing front).
 * Wearer's right = -X (viewer's left when facing front).
 *
 * Calibrated from Class_A_shirt_bundle.zip so default JSON values are offset { x: 0, y: 0 },
 * scale: 1.0, rotation: 0.
 *
 * JSON offset.{x, y} is in pixels (~100px = 0.1 world units) so students can nudge easily.
 * Positive Y moves up; negative Y moves down.
 */
const ZONE_PAD_RATIO = 0.06;

const ZONE_SPECS: Record<DecalZoneKey, ZoneRaySpec> = {
  front_left_chest: {
    originFn: (_box, size, center, ox, oy) =>
      new THREE.Vector3(
        center.x + size.x * 0.145 + ox,
        center.y + size.y * 0.15 + 0.3 + oy,
        center.z + size.z * 2.5,
      ),
    dir: new THREE.Vector3(0, 0, -1),
    baseWidth: 0.442,
    baseHeight: 0.51,
    depth: 0.24,
    baseRotationDeg: 0,
    canvasW: 1024,
    canvasH: 1184,
  },
  back: {
    originFn: (_box, size, center, ox, oy) =>
      new THREE.Vector3(
        center.x - 0.004 - ox,
        center.y + size.y * 0.12 + 0.427 + oy,
        center.z - size.z * 2.5,
      ),
    dir: new THREE.Vector3(0, 0, 1),
    baseWidth: 0.897,
    baseHeight: 0.644,
    depth: 0.32,
    baseRotationDeg: 0,
    canvasW: 2048,
    canvasH: 1536,
  },
  left_sleeve: {
    originFn: (_box, size, center, ox, oy) =>
      new THREE.Vector3(
        center.x + size.x * 2.0,
        center.y + size.y * 0.12 + 0.4 + oy,
        center.z - 0.125 - ox,
      ),
    dir: new THREE.Vector3(-1, 0, 0),
    baseWidth: 0.24 * 1.75,
    baseHeight: 0.18 * 1.75,
    depth: 0.22,
    baseRotationDeg: -1.5,
    canvasW: 1024,
    canvasH: 768,
  },
  right_sleeve: {
    originFn: (_box, size, center, ox, oy) =>
      new THREE.Vector3(
        center.x - size.x * 2.0,
        center.y + size.y * 0.12 + 0.4 + oy,
        center.z - 0.125 + ox,
      ),
    dir: new THREE.Vector3(1, 0, 0),
    baseWidth: 0.24 * 1.75,
    baseHeight: 0.18 * 1.75,
    depth: 0.22,
    baseRotationDeg: 12.5,
    canvasW: 1024,
    canvasH: 768,
  },
};

function drawImageContain(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  cx: number,
  cy: number,
  maxW: number,
  maxH: number,
): void {
  const iw = img.naturalWidth || img.width || 1;
  const ih = img.naturalHeight || img.height || 1;
  const scale = Math.min(maxW / iw, maxH / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.drawImage(img, cx - dw / 2, cy - dh / 2, dw, dh);
}

export class ShirtDecalManager {
  readonly group = new THREE.Group();
  private readonly raycaster = new THREE.Raycaster();
  private readonly targetMeshes: THREE.Mesh[];
  private readonly bounds: THREE.Box3;
  private readonly size: THREE.Vector3;
  private readonly center: THREE.Vector3;
  private readonly maxAnisotropy: number;
  private debugHelpers = new THREE.Group();
  private showDebug = false;
  private readonly zoneMeshes = new Map<DecalZoneKey, THREE.Mesh>();
  private readonly zoneHelpers = new Map<DecalZoneKey, THREE.Box3Helper>();
  private readonly zoneSigs = new Map<DecalZoneKey, string>();
  readonly overflowZones = new Set<DecalZoneKey>();

  constructor(targetMeshes: THREE.Mesh[], maxAnisotropy = 4) {
    this.targetMeshes = targetMeshes;
    this.maxAnisotropy = Math.min(8, maxAnisotropy);
    this.bounds = new THREE.Box3();
    for (const m of targetMeshes) {
      m.updateWorldMatrix(true, false);
      this.bounds.expandByObject(m);
    }
    this.size = this.bounds.getSize(new THREE.Vector3());
    this.center = this.bounds.getCenter(new THREE.Vector3());
    this.group.add(this.debugHelpers);
  }

  setShowDebug(show: boolean): void {
    this.showDebug = show;
    this.debugHelpers.visible = show;
  }

  update(config: ShirtConfig, assets: Map<string, LoadedAsset>, forceRebuild = false): DecalZoneKey[] {
    const p = config.placements ?? {};
    const assetsSig = Array.from(assets.entries())
      .map(([k, v]) => `${k}:${v.url}`)
      .sort()
      .join("|");
    const zones: DecalZoneKey[] = ["front_left_chest", "back", "left_sleeve", "right_sleeve"];

    for (const key of zones) {
      const zone = p[key];
      const sig = `${this.showDebug ? "1" : "0"}|${assetsSig}|${JSON.stringify(zone ?? null)}`;
      if (!forceRebuild && this.zoneSigs.get(key) === sig) {
        continue;
      }
      this.clearZone(key);
      this.zoneSigs.set(key, sig);
      if (!zone) continue;
      if (Array.isArray(zone.blocks)) {
        this.buildBlockZoneDecal(key, zone, assets);
      } else {
        this.buildLegacyZoneDecal(key, zone, assets);
      }
    }
    this.debugHelpers.visible = this.showDebug;
    return Array.from(this.overflowZones);
  }

  private buildBlockZoneDecal(
    key: DecalZoneKey,
    zone: ZonePlacement,
    assets: Map<string, LoadedAsset>,
  ): void {
    const spec = ZONE_SPECS[key];
    const canvas = this.createCanvas(spec);
    const ctx = canvas.getContext("2d")!;
    const blocks = (zone.blocks ?? []).filter((b): b is ZoneBlock => b && b.type !== "line");

    const basePadPct = zone.padding ?? ZONE_PAD_RATIO * 100;
    const clampPad = (v: number | undefined): number => Math.max(0, Math.min(45, v ?? basePadPct)) / 100;
    const autoLayout = zone.auto_layout !== false;
    const alignH = zone.align_h ?? "center";
    const alignV = zone.align_v ?? "center";

    // Figma-style per-side padding in auto layout mode; full canvas in freeform mode
    const padTop = autoLayout ? canvas.height * clampPad(zone.padding_top) : 0;
    const padRight = autoLayout ? canvas.width * clampPad(zone.padding_right) : 0;
    const padBottom = autoLayout ? canvas.height * clampPad(zone.padding_bottom) : 0;
    const padLeft = autoLayout ? canvas.width * clampPad(zone.padding_left) : 0;
    const innerW = Math.max(1, canvas.width - padLeft - padRight);
    const innerH = Math.max(1, canvas.height - padTop - padBottom);

    // Unified scale factor proportional to canvas width across all zones
    const unitScale = canvas.width / 512;
    const gapPx = (zone.gap ?? 20) * unitScale;

    interface StyledSegment {
      text: string;
      font: string;
      color: string;
      sizePx: number;
      width: number;
    }

    const measureTextBlock = (block: TextBlock): { lines: StyledSegment[][]; lineHeights: number[]; totalH: number; maxLineW: number } => {
      const baseFont = block.font || "Inter, sans-serif";
      const baseColor = block.color || "#1B2A4A";
      const baseSize = block.size ?? 48;
      const lines: StyledSegment[][] = [[]];
      for (const span of block.spans ?? []) {
        const font = span.font || baseFont;
        const color = span.color || baseColor;
        const sizePx = Math.max(8, Math.round((span.size ?? baseSize) * unitScale * 0.625));
        const weight = span.bold ? "700" : "400";
        const style = span.italic ? "italic" : "normal";
        const fontStr = `${style} ${weight} ${sizePx}px ${font}`;
        ctx.font = fontStr;
        const parts = String(span.text ?? "").split("\n");
        parts.forEach((part, idx) => {
          if (idx > 0) lines.push([]);
          if (part.length > 0) {
            lines[lines.length - 1].push({
              text: part,
              font: fontStr,
              color,
              sizePx,
              width: ctx.measureText(part).width,
            });
          }
        });
      }
      const lineHeights = lines.map((line) => {
        const maxS = line.reduce((m, s) => Math.max(m, s.sizePx), Math.round(baseSize * unitScale * 0.625));
        return maxS * 1.2;
      });
      const maxLineW = lines.reduce(
        (max, line) => Math.max(max, line.reduce((sum, s) => sum + s.width, 0)),
        0,
      );
      const totalH = lineHeights.reduce((a, b) => a + b, 0);
      return { lines, lineHeights, totalH, maxLineW };
    };

    // Draw a text block centered at `(centerX, centerY)` (or aligned inside innerW in auto layout).
    const drawTextBlock = (
      block: TextBlock,
      measured: ReturnType<typeof measureTextBlock>,
      boxTopY: number,
      maxW: number,
      boxCenterX: number,
      useZoneAlign: boolean,
    ): void => {
      const align = block.align ?? "center";
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      let y = boxTopY;
      measured.lines.forEach((line, lineIdx) => {
        const lineH = measured.lineHeights[lineIdx];
        const lineW = line.reduce((sum, s) => sum + s.width, 0);
        const startLeft = useZoneAlign ? boxCenterX - maxW / 2 : boxCenterX - measured.maxLineW / 2;
        const effectiveW = useZoneAlign ? maxW : measured.maxLineW;
        let x = startLeft;
        if (align === "center") x = boxCenterX - lineW / 2;
        else if (align === "right") x = startLeft + effectiveW - lineW;

        if (align === "justify" && lineIdx < measured.lines.length - 1 && lineW < effectiveW * 0.96) {
          const fullText = line.map((s) => s.text).join("");
          const spaces = (fullText.match(/\s+/g) ?? []).length;
          const extraPerSpace = spaces > 0 ? (effectiveW - lineW) / spaces : 0;
          x = startLeft;
          for (const seg of line) {
            ctx.font = seg.font;
            ctx.fillStyle = seg.color;
            const tokens = seg.text.split(/(\s+)/);
            for (const tok of tokens) {
              if (!tok) continue;
              ctx.fillText(tok, x, y + lineH / 2);
              x += ctx.measureText(tok).width + (/^\s+$/.test(tok) ? extraPerSpace : 0);
            }
          }
        } else {
          for (const seg of line) {
            ctx.font = seg.font;
            ctx.fillStyle = seg.color;
            ctx.fillText(seg.text, x, y + lineH / 2);
            x += seg.width;
          }
        }
        y += lineH;
      });
    };

    // Fixed base box per image block (independent of block count), strictly scaled by user's Scale.
    // Calibrated so previous logo scale 0.76 renders at scale 1.0 (0.72 * 0.76 = 0.5472).
    const fixedImgBase = Math.min(canvas.width * (1 - ZONE_PAD_RATIO * 2), canvas.height * (1 - ZONE_PAD_RATIO * 2)) * 0.5472;
    const measuredBlocks: Array<{
      block: ZoneBlock;
      width: number;
      height: number;
      text?: ReturnType<typeof measureTextBlock>;
      asset?: LoadedAsset;
    }> = [];

    for (const block of blocks) {
      if (block.type === "text") {
        const text = measureTextBlock(block);
        const hasText = text.lines.some((line) => line.length > 0);
        if (hasText) measuredBlocks.push({ block, width: text.maxLineW, height: text.totalH, text });
      } else if (block.type === "image" && block.asset) {
        const asset = resolveAsset(assets, block.asset);
        if (asset) {
          const s = block.scale ?? 1;
          const iw = asset.image.naturalWidth || asset.image.width || 1;
          const ih = asset.image.naturalHeight || asset.image.height || 1;
          const fit = Math.min((fixedImgBase * s) / iw, (fixedImgBase * s) / ih);
          measuredBlocks.push({ block, width: iw * fit, height: ih * fit, asset });
        }
      }
    }

    const totalStackH =
      measuredBlocks.reduce((sum, item) => sum + item.height, 0) +
      Math.max(0, measuredBlocks.length - 1) * gapPx;

    let cursorY = (canvas.height - totalStackH) / 2;
    if (autoLayout) {
      if (alignV === "top") cursorY = padTop;
      else if (alignV === "bottom") cursorY = canvas.height - padBottom - totalStackH;
      else cursorY = padTop + (innerH - totalStackH) / 2;
    }
    let isOutOfBounds = false;

    // Clip to safe-area padding only when auto layout is enabled; in freeform mode allow full canvas
    ctx.save();
    if (autoLayout) {
      ctx.beginPath();
      ctx.rect(padLeft, padTop, innerW, innerH);
      ctx.clip();
    }

    for (const item of measuredBlocks) {
      const ox = ((item.block as TextBlock | ImageBlock).offset?.x ?? 0) * unitScale * 0.5;
      const oy = -((item.block as TextBlock | ImageBlock).offset?.y ?? 0) * unitScale * 0.5;

      let baseCx = canvas.width / 2;
      let baseCy = canvas.height / 2;
      if (autoLayout) {
        if (alignH === "left") baseCx = padLeft + item.width / 2;
        else if (alignH === "right") baseCx = canvas.width - padRight - item.width / 2;
        else baseCx = padLeft + innerW / 2;
        baseCy = cursorY + item.height / 2;
      }

      const cx = baseCx + ox;
      const cy = baseCy + oy;

      if (
        cx - item.width / 2 < padLeft - 2 ||
        cx + item.width / 2 > padLeft + innerW + 2 ||
        cy - item.height / 2 < padTop - 2 ||
        cy + item.height / 2 > padTop + innerH + 2
      ) {
        isOutOfBounds = true;
      }

      if (item.block.type === "text" && item.text) {
        const textBlock = item.block as TextBlock;
        const rotDeg = textBlock.rotation ?? 0;
        const textBoxTop = cy - item.height / 2;
        if (rotDeg !== 0) {
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate((rotDeg * Math.PI) / 180);
          ctx.translate(-cx, -cy);
          drawTextBlock(textBlock, item.text, textBoxTop, item.width, cx, false);
          ctx.restore();
        } else {
          drawTextBlock(textBlock, item.text, textBoxTop, item.width, cx, false);
        }
      } else if (item.block.type === "image" && item.asset) {
        const imgBlock = item.block as ImageBlock;
        const rot = ((imgBlock.rotation ?? 0) * Math.PI) / 180;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rot);
        ctx.drawImage(item.asset.image, -item.width / 2, -item.height / 2, item.width, item.height);
        ctx.restore();
      }
      if (autoLayout) cursorY += item.height + gapPx;
    }

    ctx.restore();

    if (isOutOfBounds) this.overflowZones.add(key);

    if (measuredBlocks.length > 0 || this.showDebug) {
      this.projectDecal(
        key,
        canvas,
        (zone.offset?.x ?? 0) * 0.001,
        (zone.offset?.y ?? 0) * 0.001,
        zone.scale ?? 1.0,
        zone.rotation ?? 0,
      );
    }
  }

  /**
   * Computes each block's current visual center offset `{ x, y }` relative to the UV center `(0, 0)`
   * so switching from Auto layout → Freeform keeps every block in the exact same spot with zero jump.
   */
  computeAutoLayoutOffsets(
    key: DecalZoneKey,
    zone: ZonePlacement,
    assets: Map<string, LoadedAsset>,
  ): Array<{ x: number; y: number }> {
    const spec = ZONE_SPECS[key];
    const blocks = (zone.blocks ?? []).filter((b): b is ZoneBlock => Boolean(b));
    if (blocks.length === 0) return [];
    const canvas = this.createCanvas(spec);
    const ctx = canvas.getContext("2d")!;
    const unitScale = canvas.width / 512;
    const gapPx = (zone.gap ?? 20) * unitScale;
    const basePadPct = zone.padding ?? ZONE_PAD_RATIO * 100;
    const clampPad = (v: number | undefined): number => Math.max(0, Math.min(45, v ?? basePadPct)) / 100;
    const padTop = canvas.height * clampPad(zone.padding_top);
    const padRight = canvas.width * clampPad(zone.padding_right);
    const padBottom = canvas.height * clampPad(zone.padding_bottom);
    const padLeft = canvas.width * clampPad(zone.padding_left);
    const innerW = Math.max(1, canvas.width - padLeft - padRight);
    const innerH = Math.max(1, canvas.height - padTop - padBottom);
    const alignH = zone.align_h ?? "center";
    const alignV = zone.align_v ?? "center";
    const fixedImgBase = Math.min(canvas.width * (1 - ZONE_PAD_RATIO * 2), canvas.height * (1 - ZONE_PAD_RATIO * 2)) * 0.5472;

    const dims = blocks.map((block) => {
      if (block.type === "text") {
        const baseFont = block.font || "Inter, sans-serif";
        const baseSize = block.size ?? 48;
        const lines: Array<{ h: number; w: number }> = [{ h: 0, w: 0 }];
        for (const span of block.spans ?? []) {
          const font = span.font || baseFont;
          const sizePx = Math.max(8, Math.round((span.size ?? baseSize) * unitScale * 0.625));
          ctx.font = `${span.italic ? "italic" : "normal"} ${span.bold ? "700" : "400"} ${sizePx}px ${font}`;
          const parts = String(span.text ?? "").split("\n");
          parts.forEach((part, idx) => {
            if (idx > 0) lines.push({ h: 0, w: 0 });
            const cur = lines[lines.length - 1];
            cur.h = Math.max(cur.h, sizePx * 1.2);
            cur.w += ctx.measureText(part).width;
          });
        }
        const totalH = lines.reduce((s, l) => s + (l.h || Math.round(baseSize * unitScale * 0.625) * 1.2), 0);
        const maxW = lines.reduce((m, l) => Math.max(m, l.w), 0);
        return { w: maxW, h: totalH, ox: block.offset?.x ?? 0, oy: block.offset?.y ?? 0 };
      }
      if (block.type === "image" && block.asset) {
        const asset = resolveAsset(assets, block.asset);
        if (asset) {
          const s = block.scale ?? 1;
          const iw = asset.image.naturalWidth || asset.image.width || 1;
          const ih = asset.image.naturalHeight || asset.image.height || 1;
          const fit = Math.min((fixedImgBase * s) / iw, (fixedImgBase * s) / ih);
          return { w: iw * fit, h: ih * fit, ox: block.offset?.x ?? 0, oy: block.offset?.y ?? 0 };
        }
      }
      return { w: 0, h: 0, ox: 0, oy: 0 };
    });

    const totalStackH = dims.reduce((s, d) => s + d.h, 0) + Math.max(0, dims.length - 1) * gapPx;
    let cursorY = padTop + (innerH - totalStackH) / 2;
    if (alignV === "top") cursorY = padTop;
    else if (alignV === "bottom") cursorY = canvas.height - padBottom - totalStackH;

    return dims.map((d) => {
      let baseCx = padLeft + innerW / 2;
      if (alignH === "left") baseCx = padLeft + d.w / 2;
      else if (alignH === "right") baseCx = canvas.width - padRight - d.w / 2;
      const baseCy = cursorY + d.h / 2;
      cursorY += d.h + gapPx;
      const worldOx = (baseCx - canvas.width / 2) / (unitScale * 0.5) + d.ox;
      const worldOy = -(baseCy - canvas.height / 2) / (unitScale * 0.5) + d.oy;
      return {
        x: Math.round(worldOx * 10) / 10,
        y: Math.round(worldOy * 10) / 10,
      };
    });
  }

  private buildLegacyZoneDecal(
    key: DecalZoneKey,
    zone: ZonePlacement,
    assets: Map<string, LoadedAsset>,
  ): void {
    // 1. Front Left Chest
    if (key === "front_left_chest") {
      const c = zone;
      const canvas = this.createCanvas(ZONE_SPECS.front_left_chest);
      const ctx = canvas.getContext("2d")!;
      let hasContent = false;

      const hasImg = Boolean(c.asset && (c.type === "image" || c.type === "both"));
      const hasTxt = Boolean(c.text?.trim() && (c.type === "text" || c.type === "both"));

      if (hasImg && c.asset) {
        const asset = resolveAsset(assets, c.asset);
        if (asset) {
          drawImageContain(
            ctx,
            asset.image,
            canvas.width / 2,
            hasTxt ? canvas.height * 0.4 : canvas.height / 2,
            canvas.width * 0.85,
            canvas.height * (hasTxt ? 0.65 : 0.85),
          );
          hasContent = true;
        }
      }

      if (hasTxt && c.text) {
        ctx.font = `700 ${c.size ?? 84}px ${c.font || "Inter, sans-serif"}`;
        ctx.fillStyle = c.color || "#1B2A4A";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(c.text, canvas.width / 2, hasImg ? canvas.height * 0.84 : canvas.height / 2);
        hasContent = true;
      }

      if (hasContent || this.showDebug) {
        this.projectDecal(
          "front_left_chest",
          canvas,
          (c.offset?.x ?? 0) * 0.001,
          (c.offset?.y ?? 0) * 0.001,
          c.scale ?? 1.0,
          c.rotation ?? 0,
        );
      }
      return;
    }

    // 2. Back
    if (key === "back") {
      const b = zone;
      const canvas = this.createCanvas(ZONE_SPECS.back);
      const ctx = canvas.getContext("2d")!;
      let hasContent = false;

      if (b.asset) {
        const asset = resolveAsset(assets, b.asset);
        if (asset) {
          drawImageContain(
            ctx,
            asset.image,
            canvas.width / 2,
            canvas.height * 0.56,
            canvas.width * 0.65,
            canvas.height * 0.55,
          );
          hasContent = true;
        }
      }

      if (b.department_text?.text?.trim()) {
        const t = b.department_text;
        ctx.font = `800 ${Math.round((t.size ?? 67) * 2.5)}px ${t.font || "Montserrat, sans-serif"}`;
        ctx.fillStyle = t.color || "#1B2A4A";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(
          t.text,
          canvas.width / 2 + (t.offset?.x ?? 0) * 2,
          canvas.height * 0.34 - (t.offset?.y ?? 0) * 2,
        );
        hasContent = true;
      }

      if (b.program_text?.text?.trim()) {
        const t = b.program_text;
        ctx.font = `600 ${Math.round((t.size ?? 26) * 2.5)}px ${t.font || "Inter, sans-serif"}`;
        ctx.fillStyle = t.color || "#334155";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(
          t.text,
          canvas.width / 2 + (t.offset?.x ?? 0) * 2,
          canvas.height * 0.34 + 128 - (t.offset?.y ?? 0) * 2,
        );
        hasContent = true;
      }

      if (hasContent || this.showDebug) {
        this.projectDecal(
          "back",
          canvas,
          (b.offset?.x ?? 0) * 0.001,
          (b.offset?.y ?? 0) * 0.001,
          b.scale ?? 1.0,
          b.rotation ?? 0,
        );
      }
      return;
    }

    // 3. Left & Right Sleeves
    this.buildSleeveDecal(key, zone, assets);
  }

  private buildSleeveDecal(
    key: "left_sleeve" | "right_sleeve",
    sleeve: ShirtConfig["placements"]["left_sleeve"],
    assets: Map<string, LoadedAsset>,
  ): void {
    if (!sleeve) return;
    const canvas = this.createCanvas(ZONE_SPECS[key]);
    const ctx = canvas.getContext("2d")!;
    let hasContent = false;

    if (sleeve.asset) {
      const asset = resolveAsset(assets, sleeve.asset);
      if (asset) {
        drawImageContain(ctx, asset.image, canvas.width / 2, canvas.height / 2, canvas.width * 0.8, canvas.height * 0.8);
        hasContent = true;
      }
    }

    const lines = [sleeve.generation, sleeve.major].filter((s): s is string => Boolean(s?.trim()));
    if (lines.length > 0) {
      ctx.fillStyle = sleeve.color || "#1B2A4A";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const font = sleeve.font || "Montserrat, sans-serif";
      const lineGap = 150;
      const startY = canvas.height / 2 - ((lines.length - 1) * lineGap) / 2;
      lines.forEach((line, idx) => {
        ctx.font = `800 ${idx === 0 ? 120 : 165}px ${font}`;
        ctx.fillText(line, canvas.width / 2, startY + idx * lineGap);
      });
      hasContent = true;
    }

    if (hasContent || this.showDebug) {
      this.projectDecal(
        key,
        canvas,
        (sleeve.offset?.x ?? 0) * 0.001,
        (sleeve.offset?.y ?? 0) * 0.001,
        sleeve.scale ?? 1.0,
        sleeve.rotation ?? 0,
      );
    }
  }

  private createCanvas(spec: ZoneRaySpec): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = spec.canvasW;
    canvas.height = spec.canvasH;
    return canvas;
  }

  private projectDecal(
    key: DecalZoneKey,
    canvas: HTMLCanvasElement,
    offsetX: number,
    offsetY: number,
    scale: number,
    rotationDeg: number,
  ): void {
    const spec = ZONE_SPECS[key];
    const origin = spec.originFn(this.bounds, this.size, this.center, offsetX, offsetY);
    this.raycaster.set(origin, spec.dir);

    const hits = this.raycaster.intersectObjects(this.targetMeshes, false);
    if (hits.length === 0) return;

    const hit = hits[0];
    const targetMesh = hit.object as THREE.Mesh;

    // Build orientation facing outward along the ray origin (guarantees right-side up!)
    const normal = hit.face?.normal
      ? hit.face.normal.clone().transformDirection(targetMesh.matrixWorld).normalize()
      : spec.dir.clone().negate();

    // Ensure normal faces toward the ray origin
    if (normal.dot(spec.dir) > 0) {
      normal.negate();
    }

    const dummy = new THREE.Object3D();
    dummy.position.copy(hit.point);
    dummy.up.set(0, 1, 0);
    dummy.lookAt(hit.point.clone().add(normal));
    dummy.rotateZ(((spec.baseRotationDeg + rotationDeg) * Math.PI) / 180);

    const decalSize = new THREE.Vector3(
      spec.baseWidth * scale,
      spec.baseHeight * scale,
      spec.depth,
    );

    // Draw subtle debug border on texture when Bounds Debug is enabled
    if (this.showDebug) {
      const ctx = canvas.getContext("2d")!;
      const padX = canvas.width * ZONE_PAD_RATIO;
      const padY = canvas.height * ZONE_PAD_RATIO;
      ctx.save();
      ctx.strokeStyle = this.overflowZones.has(key) ? "#dc2626" : "#ef4444";
      ctx.lineWidth = 10;
      ctx.setLineDash([24, 14]);
      ctx.strokeRect(padX, padY, canvas.width - padX * 2, canvas.height - padY * 2);
      ctx.restore();
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = this.maxAnisotropy;
    texture.needsUpdate = true;

    const decalGeo = new DecalGeometry(targetMesh, hit.point, dummy.rotation, decalSize);
    const decalMat = new THREE.MeshStandardMaterial({
      map: texture,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
      roughness: 0.85,
      metalness: 0.0,
    });

    const decalMesh = new THREE.Mesh(decalGeo, decalMat);
    decalMesh.name = `decal_${key}`;
    decalMesh.renderOrder = 1;
    this.group.add(decalMesh);
    this.zoneMeshes.set(key, decalMesh);

    // Add debug box helper
    const boxHelper = new THREE.Box3Helper(
      new THREE.Box3().setFromCenterAndSize(hit.point, new THREE.Vector3(0.03, 0.03, 0.03)),
      0xef4444,
    );
    this.debugHelpers.add(boxHelper);
    this.zoneHelpers.set(key, boxHelper);
  }

  private clearZone(key: DecalZoneKey): void {
    this.overflowZones.delete(key);
    const mesh = this.zoneMeshes.get(key);
    if (mesh) {
      this.group.remove(mesh);
      mesh.geometry.dispose();
      const mat = mesh.material as THREE.MeshStandardMaterial;
      mat.map?.dispose();
      mat.dispose();
      mesh.dispose();
      this.zoneMeshes.delete(key);
    }
    const helper = this.zoneHelpers.get(key);
    if (helper) {
      this.debugHelpers.remove(helper);
      helper.geometry?.dispose();
      (helper.material as THREE.Material)?.dispose();
      this.zoneHelpers.delete(key);
    }
  }

  private clearDecals(): void {
    const zones: DecalZoneKey[] = ["front_left_chest", "back", "left_sleeve", "right_sleeve"];
    for (const key of zones) this.clearZone(key);
    this.zoneSigs.clear();
  }

  dispose(): void {
    this.clearDecals();
  }
}
