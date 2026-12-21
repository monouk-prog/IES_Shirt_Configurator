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

      // Capture the original main fabric texture image for subtle grain blending
      if (name === "FABRIC_1_FRONT_1119") {
        bodyMeshes.push(mesh);
        if (stdMat.map?.image) {
          originalFabricImage = stdMat.map.image as CanvasImageSource;
        }
      }

      // Soft matte fabric feel
      stdMat.roughness = Math.max(stdMat.roughness, 0.78);
      stdMat.metalness = 0.0;
    }
  });

  const applyColors = (colors: ShirtConfig["colors"]): void => {
    // Hard trim / piping
    const trimMat = materials.get("hard_FRONT_1193789");
    if (trimMat && colors.collar) {
      trimMat.color.set(colors.collar);
    }

    // Buttons / stitching near placket
    const detailMat = materials.get("Material1299032");
    if (detailMat && colors.buttons) {
      detailMat.color.set(colors.buttons);
    }

    // Small placket/neck patch
    const patchMat = materials.get("PT_FABRIC_FRONT_1104");
    if (patchMat && colors.placket) {
      patchMat.color.set(colors.placket);
    }

    // Main fabric keeps the original weave map tinted by body color
    const bodyMat = materials.get("FABRIC_1_FRONT_1119");
    if (bodyMat && colors.body) {
      bodyMat.color.set(colors.body);
    }
  };

  const bindCompositorTexture = (compositor: ShirtTextureCompositor): void => {
    const bodyMat = materials.get("FABRIC_1_FRONT_1119");
    if (!bodyMat) return;
    compositor.setBaseImage(originalFabricImage);
    bodyMat.map = compositor.texture;
    bodyMat.needsUpdate = true;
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
