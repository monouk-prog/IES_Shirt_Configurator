import * as THREE from "three";
import { DecalGeometry } from "three/addons/geometries/DecalGeometry.js";
import type { LoadedAsset, ShirtConfig } from "../config/schema";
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
 * Calibrated from Class_A_shirt_bundle.zip so default YAML values are offset { x: 0, y: 0 },
 * scale: 1.0, rotation: 0.
 *
 * YAML offset.{x, y} is in pixels (~100px = 0.1 world units) so students can nudge easily.
 * Positive Y moves up; negative Y moves down.
 */
const ZONE_SPECS: Record<DecalZoneKey, ZoneRaySpec> = {
  front_left_chest: {
    originFn: (_box, size, center, ox, oy) =>
      new THREE.Vector3(
        center.x + size.x * 0.145 + ox,
        center.y + size.y * 0.15 + 0.3 + oy,
        center.z + size.z * 2.5,
      ),
    dir: new THREE.Vector3(0, 0, -1),
    baseWidth: 0.23,
    baseHeight: 0.23,
    depth: 0.22,
    baseRotationDeg: 0,
    canvasW: 1024,
    canvasH: 1024,
  },
  back: {
    originFn: (_box, size, center, ox, oy) =>
      new THREE.Vector3(
        center.x - ox,
        center.y + size.y * 0.12 + 0.18 + oy,
        center.z - size.z * 2.5,
      ),
    dir: new THREE.Vector3(0, 0, 1),
    baseWidth: 0.78,
    baseHeight: 0.56,
    depth: 0.28,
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

  update(config: ShirtConfig, assets: Map<string, LoadedAsset>): void {
    this.clearDecals();
    const p = config.placements ?? {};

    // 1. Front Left Chest
    if (p.front_left_chest) {
      const c = p.front_left_chest;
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
    }

    // 2. Back
    if (p.back) {
      const b = p.back;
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
    }

    // 3. Left & Right Sleeves
    this.buildSleeveDecal("left_sleeve", p.left_sleeve, assets);
    this.buildSleeveDecal("right_sleeve", p.right_sleeve, assets);
    this.debugHelpers.visible = this.showDebug;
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

    // Draw subtle debug border on texture when UV/Placement Debug is enabled
    if (this.showDebug) {
      const ctx = canvas.getContext("2d")!;
      ctx.save();
      ctx.strokeStyle = "#ef4444";
      ctx.lineWidth = 14;
      ctx.setLineDash([28, 16]);
      ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);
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

    // Add debug box helper
    const boxHelper = new THREE.Box3Helper(
      new THREE.Box3().setFromCenterAndSize(hit.point, new THREE.Vector3(0.03, 0.03, 0.03)),
      0xef4444,
    );
    this.debugHelpers.add(boxHelper);
  }

  private clearDecals(): void {
    const toRemove: THREE.Object3D[] = [];
    for (const child of this.group.children) {
      if (child !== this.debugHelpers) {
        toRemove.push(child);
      }
    }
    for (const obj of toRemove) {
      this.group.remove(obj);
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.geometry.dispose();
        const mat = mesh.material as THREE.MeshStandardMaterial;
        mat.map?.dispose();
        mat.dispose();
      }
      mesh.dispose();
    }
    while (this.debugHelpers.children.length > 0) {
      const h = this.debugHelpers.children[0] as THREE.Box3Helper;
      this.debugHelpers.remove(h);
      h.geometry?.dispose();
      (h.material as THREE.Material)?.dispose();
    }
  }

  dispose(): void {
    this.clearDecals();
  }
}
