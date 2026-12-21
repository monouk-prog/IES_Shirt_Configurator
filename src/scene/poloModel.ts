import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { ShirtConfig } from "../config/schema";
import type { ShirtTextureCompositor } from "../texture/compositor";

export interface PoloModelHandle {
  root: THREE.Group;
  bodyMeshes: THREE.Mesh[];
  materials: Map<string, THREE.MeshStandardMaterial>;
  originalFabricImage: CanvasImageSource | null;
  meshSummary: string[];
  applyColors(colors: ShirtConfig["colors"]): void;
  bindCompositorTexture(compositor: ShirtTextureCompositor): void;
  dispose(): void;
}

export async function loadPoloModel(
  url: string,
  onProgress?: (percent: number) => void,
): Promise<PoloModelHandle> {
  const manager = new THREE.LoadingManager();
  manager.onProgress = (_itemUrl, loaded, total) => {
    if (total > 0 && onProgress) {
      onProgress(Math.round((loaded / total) * 100));
    }
  };

  const loader = new GLTFLoader(manager);
  const gltf = await loader.loadAsync(url);
  const model = gltf.scene;

  // Normalize scale and center at origin
  const box = new THREE.Box3().setFromObject(model);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z) || 1;
  const targetHeight = 2.0;
  const scale = targetHeight / maxDim;

  model.scale.setScalar(scale);
  model.position.copy(center).multiplyScalar(-scale);

  const root = new THREE.Group();
  root.add(model);

  const materials = new Map<string, THREE.MeshStandardMaterial>();
  const meshEntries: Array<{ mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial; name: string; verts: number }> = [];
  const bodyMeshes: THREE.Mesh[] = [];
  const meshSummary: string[] = [];
  let originalFabricImage: CanvasImageSource | null = null;

  model.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    const mesh = child as THREE.Mesh;
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    const matList = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of matList) {
      if (!(mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) continue;
      const stdMat = mat as THREE.MeshStandardMaterial;
      const name = stdMat.name || mesh.name;
      materials.set(name, stdMat);

      const verts = mesh.geometry.attributes.position?.count ?? 0;
      meshSummary.push(`${name} (${verts.toLocaleString()} verts)`);
      meshEntries.push({ mesh, mat: stdMat, name, verts });

      // Soft matte fabric feel
      stdMat.roughness = Math.max(stdMat.roughness, 0.78);
      stdMat.metalness = 0.0;
    }
  });

  // Find material slots by prefix so Blender suffixes (.002, .004, etc.) keep working
  const findMatByPrefix = (prefix: string): THREE.MeshStandardMaterial | undefined => {
    const exact = materials.get(prefix);
    if (exact) return exact;
    for (const [name, mat] of materials.entries()) {
      if (name.startsWith(prefix)) return mat;
    }
    return undefined;
  };

  // Pick the largest FABRIC_1_FRONT_1119* mesh as the main shirt body for decals
  const fabricEntries = meshEntries
    .filter((e) => e.name.startsWith("FABRIC_1_FRONT_1119"))
    .sort((a, b) => b.verts - a.verts);
  const bodyEntry = fabricEntries[0];
  const detailMat =
    findMatByPrefix("Material1299032") ??
    (fabricEntries.length > 1 ? fabricEntries[1].mat : undefined);

  if (bodyEntry) {
    bodyMeshes.push(bodyEntry.mesh);
    if (bodyEntry.mat.map) {
      originalFabricImage = bodyEntry.mat.map.image as CanvasImageSource | null;
      // Drop dark/tinted baseColor map so colors.body renders at exact brightness
      // while preserving normalMap for the fabric weave detail.
      bodyEntry.mat.map.dispose();
      bodyEntry.mat.map = null;
      bodyEntry.mat.needsUpdate = true;
    }
  }

  const applyColors = (colors: ShirtConfig["colors"]): void => {
    // Hard trim / piping
    const trimMat = findMatByPrefix("hard_FRONT_1193789");
    if (trimMat && colors.collar) {
      trimMat.color.set(colors.collar);
    }

    // Buttons / stitching near placket
    if (detailMat && colors.buttons) {
      detailMat.color.set(colors.buttons);
    }

    // Small placket/neck patch
    const patchMat = findMatByPrefix("PT_FABRIC_FRONT_1104");
    if (patchMat && colors.placket) {
      patchMat.color.set(colors.placket);
    }

    // Main fabric keeps the original weave map tinted by body color
    if (bodyEntry && colors.body) {
      bodyEntry.mat.color.set(colors.body);
    }
  };

  const bindCompositorTexture = (compositor: ShirtTextureCompositor): void => {
    if (!bodyEntry) return;
    compositor.setBaseImage(originalFabricImage);
    bodyEntry.mat.map = compositor.texture;
    bodyEntry.mat.needsUpdate = true;
  };

  const dispose = (): void => {
    root.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.geometry?.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of mats) {
          for (const value of Object.values(material)) {
            if ((value as THREE.Texture | null)?.isTexture) {
              (value as THREE.Texture).dispose();
            }
          }
          material.dispose();
        }
      }
      child.dispose();
    });
  };

  return {
    root,
    bodyMeshes,
    materials,
    originalFabricImage,
    meshSummary,
    applyColors,
    bindCompositorTexture,
    dispose,
  };
}
