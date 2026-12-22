import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { FabricType, LineStyle, ShirtConfig } from "../config/schema";
import type { ShirtTextureCompositor } from "../texture/compositor";

const MAX_WRAP_LINES = 6;

interface FabricPreset {
  normalUrl: string;
  roughnessUrl: string;
  roughness: number;
  normalScale: number;
}

const FABRIC_PRESETS: Record<FabricType, FabricPreset> = {
  cotton: {
    normalUrl: "./textures/cotton/normal.jpg",
    roughnessUrl: "./textures/cotton/roughness.jpg",
    roughness: 0.92,
    normalScale: 0.85,
  },
  polyester: {
    normalUrl: "./textures/polyester/normal.jpg",
    roughnessUrl: "./textures/polyester/roughness.jpg",
    roughness: 0.68,
    normalScale: 0.7,
  },
  denim: {
    normalUrl: "./textures/denim/normal.jpg",
    roughnessUrl: "./textures/denim/roughness.jpg",
    roughness: 0.96,
    normalScale: 1.15,
  },
};

export interface PoloModelHandle {
  root: THREE.Group;
  bodyMeshes: THREE.Mesh[];
  materials: Map<string, THREE.MeshStandardMaterial>;
  originalFabricImage: CanvasImageSource | null;
  meshSummary: string[];
  applyColors(colors: ShirtConfig["colors"]): void;
  applyFabric(fabric: FabricType | undefined): void;
  applyLines(lines: LineStyle[] | undefined): void;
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

  const makeLineUniforms = () => ({
    uLineCount: { value: 0 },
    uLineColor: { value: Array.from({ length: MAX_WRAP_LINES }, () => new THREE.Color("#1B2A4A")) },
    uLineHeight: { value: new Array(MAX_WRAP_LINES).fill(0.5) },
    uLineThickness: { value: new Array(MAX_WRAP_LINES).fill(0.03) },
    uLineAngle: { value: new Array(MAX_WRAP_LINES).fill(0) },
    uLinePitch: { value: new Array(MAX_WRAP_LINES).fill(0) },
    uLineSide: { value: new Array(MAX_WRAP_LINES).fill(0) }, // 0 = full, 1 = +X left, -1 = -X right
    uLineMin: { value: new THREE.Vector3(-0.5, -1.0, -0.5) },
    uLineMax: { value: new THREE.Vector3(0.5, 1.0, 0.5) },
  });

  const bodyLineUniforms = makeLineUniforms();
  const trimLineUniforms = makeLineUniforms();

  const GLSL_WRAP_LINES_DECL = `
uniform int uLineCount;
uniform vec3 uLineColor[${MAX_WRAP_LINES}];
uniform float uLineHeight[${MAX_WRAP_LINES}];
uniform float uLineThickness[${MAX_WRAP_LINES}];
uniform float uLineAngle[${MAX_WRAP_LINES}];
uniform float uLinePitch[${MAX_WRAP_LINES}];
uniform float uLineSide[${MAX_WRAP_LINES}];
uniform vec3 uLineMin;
uniform vec3 uLineMax;
`;

  const GLSL_WRAP_LINES_BODY = `
if (uLineCount > 0) {
  vec3 lineSize = max(uLineMax - uLineMin, vec3(0.0001));
  vec3 lineNorm = (vGradWorldPos - uLineMin) / lineSize;
  vec3 p3 = lineNorm - 0.5;
  for (int k = 0; k < ${MAX_WRAP_LINES}; k++) {
    if (k < uLineCount) {
      float side = uLineSide[k];
      // Clip left/right trim strictly to the outer sleeve area so it never overlaps the torso/body.
      bool inSide = (side == 0.0) || (side > 0.0 && p3.x > 0.22) || (side < 0.0 && p3.x < -0.22);
      if (inSide) {
        vec3 localP = p3;
        if (side > 0.0) localP -= vec3(0.36, 0.02, 0.0);
        else if (side < 0.0) localP -= vec3(-0.36, 0.02, 0.0);

        float angZ = uLineAngle[k];
        float angX = uLinePitch[k];
        float cx = cos(angX);
        vec3 nDir = normalize(vec3(sin(angZ) * cx, cos(angZ) * cx, sin(angX)));
        float proj = dot(localP, nDir) + 0.5;
        float dist = abs(proj - uLineHeight[k]);
        float halfW = max(uLineThickness[k] * 0.5, 0.001);
        float aa = max(fwidth(proj), 0.0015);
        float mask = 1.0 - smoothstep(halfW - aa, halfW + aa, dist);
        diffuseColor.rgb = mix(diffuseColor.rgb, uLineColor[k], mask);
      }
    }
  }
}
`;

  const MAX_GRAD_STOPS = 5;
  const MAX_EXTRA_LAYERS = 2;
  const gradUniforms = {
    uGradEnabled: { value: 0 },
    uGradCount: { value: 2 },
    uGradColors: {
      value: Array.from({ length: MAX_GRAD_STOPS }, (_, i) =>
        new THREE.Color(i === 0 ? "#F5F5F0" : "#1B2A4A"),
      ),
    },
    uGradPositions: { value: [0, 1, 1, 1, 1] },
    uGradAngle: { value: 0 },
    uLayerEnabled: { value: [0, 0] },
    uLayerAngle: { value: [0, 0] },
    uLayerOpacity: { value: [0.5, 0.5] },
    uLayerColorA: { value: [new THREE.Color("#0F766E"), new THREE.Color("#B45309")] },
    uLayerColorB: { value: [new THREE.Color("#1B2A4A"), new THREE.Color("#111827")] },
    uGradMin: { value: new THREE.Vector3(-0.5, -1.0, -0.5) },
    uGradMax: { value: new THREE.Vector3(0.5, 1.0, 0.5) },
  };

  const textureLoader = new THREE.TextureLoader();
  const fabricCache = new Map<FabricType, { normal: THREE.Texture; roughness: THREE.Texture }>();
  let activeFabric: FabricType | null = null;
  const originalNormalRepeat = bodyEntry?.mat.normalMap?.repeat?.clone() ?? new THREE.Vector2(1, 1);

  if (bodyEntry) {
    bodyMeshes.push(bodyEntry.mesh);
    if (bodyEntry.mat.map) {
      originalFabricImage = bodyEntry.mat.map.image as CanvasImageSource | null;
    }

    // Compute normalized world bounds of the body mesh for UV-independent gradient & wrap lines
    root.updateMatrixWorld(true);
    const bodyBox = new THREE.Box3().setFromObject(bodyEntry.mesh);
    gradUniforms.uGradMin.value.copy(bodyBox.min);
    gradUniforms.uGradMax.value.copy(bodyBox.max);
    bodyLineUniforms.uLineMin.value.copy(bodyBox.min);
    bodyLineUniforms.uLineMax.value.copy(bodyBox.max);

    const bodyMat = bodyEntry.mat;
    bodyMat.customProgramCacheKey = () => "polo-body-gradient-lines-v7";
    bodyMat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, gradUniforms, bodyLineUniforms);
      shader.vertexShader =
        `varying vec3 vGradWorldPos;\n` +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>\nvGradWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
        );
      shader.fragmentShader =
        `uniform float uGradEnabled;\nuniform int uGradCount;\nuniform vec3 uGradColors[${MAX_GRAD_STOPS}];\nuniform float uGradPositions[${MAX_GRAD_STOPS}];\nuniform float uGradAngle;\nuniform float uLayerEnabled[${MAX_EXTRA_LAYERS}];\nuniform float uLayerAngle[${MAX_EXTRA_LAYERS}];\nuniform float uLayerOpacity[${MAX_EXTRA_LAYERS}];\nuniform vec3 uLayerColorA[${MAX_EXTRA_LAYERS}];\nuniform vec3 uLayerColorB[${MAX_EXTRA_LAYERS}];\nuniform vec3 uGradMin;\nuniform vec3 uGradMax;\nvarying vec3 vGradWorldPos;\n` +
        GLSL_WRAP_LINES_DECL +
        shader.fragmentShader.replace(
          "#include <color_fragment>",
          `#include <color_fragment>
if (uGradEnabled > 0.5) {
  vec2 gradSize = max(uGradMax.xy - uGradMin.xy, vec2(0.0001));
  vec2 gradNorm = (vGradWorldPos.xy - uGradMin.xy) / gradSize;
  vec2 gradDir = vec2(sin(uGradAngle), -cos(uGradAngle));
  float gradT = clamp(dot(gradNorm - 0.5, gradDir) + 0.5, 0.0, 1.0);
  vec3 gradCol = uGradColors[0];
  if (gradT > uGradPositions[0]) {
    for (int i = 0; i < ${MAX_GRAD_STOPS - 1}; i++) {
      if (i < uGradCount - 1) {
        float p0 = uGradPositions[i];
        float p1 = uGradPositions[i + 1];
        if (gradT >= p0) {
          float span = max(p1 - p0, 0.0001);
          float localT = clamp((gradT - p0) / span, 0.0, 1.0);
          gradCol = mix(uGradColors[i], uGradColors[i + 1], localT);
        }
      }
    }
  }
  for (int l = 0; l < ${MAX_EXTRA_LAYERS}; l++) {
    if (uLayerEnabled[l] > 0.5) {
      vec2 lDir = vec2(sin(uLayerAngle[l]), -cos(uLayerAngle[l]));
      float lT = clamp(dot(gradNorm - 0.5, lDir) + 0.5, 0.0, 1.0);
      vec3 lCol = mix(uLayerColorA[l], uLayerColorB[l], lT);
      gradCol = mix(gradCol, lCol, clamp(uLayerOpacity[l], 0.0, 1.0));
    }
  }
  diffuseColor.rgb = gradCol;
}
` +
          GLSL_WRAP_LINES_BODY,
        );
    };
  }

  // Attach independent wrap-line shader to collar/trim material (hard_FRONT_1193789*)
  const trimEntry = meshEntries.find((e) => e.name.startsWith("hard_FRONT_1193789"));
  if (trimEntry) {
    root.updateMatrixWorld(true);
    const trimBox = new THREE.Box3().setFromObject(trimEntry.mesh);
    trimLineUniforms.uLineMin.value.copy(trimBox.min);
    trimLineUniforms.uLineMax.value.copy(trimBox.max);

    const trimMat = trimEntry.mat;
    trimMat.customProgramCacheKey = () => "polo-trim-lines-v3";
    trimMat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, trimLineUniforms);
      shader.vertexShader =
        `varying vec3 vGradWorldPos;\n` +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>\nvGradWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
        );
      shader.fragmentShader =
        `varying vec3 vGradWorldPos;\n` +
        GLSL_WRAP_LINES_DECL +
        shader.fragmentShader.replace(
          "#include <color_fragment>",
          `#include <color_fragment>\n` + GLSL_WRAP_LINES_BODY,
        );
    };
  }

  const applyColors = (colors: ShirtConfig["colors"]): void => {
    // Hard trim / piping (collar & trim currently share one GLB material)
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

    // Main fabric body color & optional procedural multi-stop gradient
    if (bodyEntry && colors.body) {
      bodyEntry.mat.color.set(colors.body);
      gradUniforms.uGradColors.value[0].set(colors.body);
      const grad = colors.body_gradient;
      const extras = Array.isArray(grad?.stops) && grad.stops.length > 0
        ? grad.stops
        : grad?.color_end ? [grad.color_end] : [];
      if (grad?.enabled && extras.length > 0) {
        const count = Math.min(MAX_GRAD_STOPS, 1 + extras.length);
        const allHex = [colors.body, ...extras].slice(0, count);
        const rawPos = Array.isArray(grad.positions) ? grad.positions : [];
        const pairs = allHex.map((hex, i) => ({
          hex,
          pos: typeof rawPos[i] === "number" && Number.isFinite(rawPos[i])
            ? Math.max(0, Math.min(1, rawPos[i] / 100))
            : count > 1 ? i / (count - 1) : 0,
        })).sort((a, b) => a.pos - b.pos);

        gradUniforms.uGradCount.value = count;
        for (let i = 0; i < count; i++) {
          try {
            gradUniforms.uGradColors.value[i].set(pairs[i].hex);
          } catch {
            gradUniforms.uGradColors.value[i].set(i === 0 ? "#F5F5F0" : "#1B2A4A");
          }
          gradUniforms.uGradPositions.value[i] = pairs[i].pos;
        }
        gradUniforms.uGradEnabled.value = 1;
        gradUniforms.uGradAngle.value = ((grad.angle ?? 0) * Math.PI) / 180;
        const layers = Array.isArray(grad.layers) ? grad.layers : [];
        for (let l = 0; l < MAX_EXTRA_LAYERS; l++) {
          const layer = layers[l];
          if (layer && Array.isArray(layer.stops) && layer.stops.length >= 2) {
            gradUniforms.uLayerEnabled.value[l] = 1;
            gradUniforms.uLayerAngle.value[l] = ((layer.angle ?? 90) * Math.PI) / 180;
            gradUniforms.uLayerOpacity.value[l] = Math.max(0, Math.min(1, layer.opacity ?? 0.5));
            try {
              gradUniforms.uLayerColorA.value[l].set(layer.stops[0]);
              gradUniforms.uLayerColorB.value[l].set(layer.stops[1]);
            } catch {
              gradUniforms.uLayerColorA.value[l].set("#0F766E");
              gradUniforms.uLayerColorB.value[l].set("#1B2A4A");
            }
          } else {
            gradUniforms.uLayerEnabled.value[l] = 0;
          }
        }
      } else {
        gradUniforms.uGradEnabled.value = 0;
        for (let l = 0; l < MAX_EXTRA_LAYERS; l++) {
          gradUniforms.uLayerEnabled.value[l] = 0;
        }
      }
    }
  };

  const applyLines = (lines: LineStyle[] | undefined): void => {
    const list = Array.isArray(lines) ? lines : [];
    const applyToUniforms = (uniforms: ReturnType<typeof makeLineUniforms>, targets: string[]): void => {
      const filtered = list.filter((l) => l && targets.includes(l.target)).slice(0, MAX_WRAP_LINES);
      uniforms.uLineCount.value = filtered.length;
      filtered.forEach((line, i) => {
        try {
          uniforms.uLineColor.value[i].set(line.color || "#FFFFFF");
        } catch {
          uniforms.uLineColor.value[i].set("#FFFFFF");
        }
        uniforms.uLineHeight.value[i] = Math.max(0, Math.min(1, (line.height ?? 50) / 100));
        uniforms.uLineThickness.value[i] = Math.max(0.005, Math.min(0.25, (line.thickness ?? 3) / 100));
        uniforms.uLineAngle.value[i] = ((line.rotation ?? 0) * Math.PI) / 180;
        uniforms.uLinePitch.value[i] = ((line.pitch ?? 0) * Math.PI) / 180;
        uniforms.uLineSide.value[i] = line.target === "left_trim" ? 1 : line.target === "right_trim" ? -1 : 0;
      });
    };
    applyToUniforms(bodyLineUniforms, ["body"]);
    // Collar & left/right trim share hard_FRONT_1193789* in the GLB; left/right trim are split by X side.
    applyToUniforms(trimLineUniforms, ["collar", "left_trim", "right_trim", "trim"]);
  };

  const applyFabric = (fabric: FabricType | undefined): void => {
    if (!bodyEntry) return;
    const next: FabricType = fabric && fabric in FABRIC_PRESETS ? fabric : "cotton";
    if (next === activeFabric) return;
    activeFabric = next;
    const preset = FABRIC_PRESETS[next];

    const applySet = (pair: { normal: THREE.Texture; roughness: THREE.Texture }): void => {
      if (activeFabric !== next) return;
      bodyEntry.mat.normalMap = pair.normal;
      bodyEntry.mat.roughnessMap = pair.roughness;
      bodyEntry.mat.roughness = preset.roughness;
      bodyEntry.mat.normalScale.set(preset.normalScale, preset.normalScale);
      bodyEntry.mat.needsUpdate = true;
    };

    const cached = fabricCache.get(next);
    if (cached) {
      applySet(cached);
      return;
    }

    const prepTex = (tex: THREE.Texture): THREE.Texture => {
      tex.colorSpace = THREE.NoColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.copy(originalNormalRepeat);
      tex.flipY = false;
      tex.needsUpdate = true;
      return tex;
    };

    const normal = prepTex(textureLoader.load(preset.normalUrl));
    const roughness = prepTex(textureLoader.load(preset.roughnessUrl));
    const pair = { normal, roughness };
    fabricCache.set(next, pair);
    applySet(pair);
  };

  const bindCompositorTexture = (compositor: ShirtTextureCompositor): void => {
    if (!bodyEntry) return;
    compositor.setBaseImage(originalFabricImage);
    bodyEntry.mat.map = compositor.texture;
    bodyEntry.mat.needsUpdate = true;
  };

  const dispose = (): void => {
    for (const pair of fabricCache.values()) {
      pair.normal.dispose();
      pair.roughness.dispose();
    }
    fabricCache.clear();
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
    applyFabric,
    applyLines,
    bindCompositorTexture,
    dispose,
  };
}
