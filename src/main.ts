import JSZip from "jszip";
import { DEFAULT_CONFIG, type LoadedAsset, type ShirtConfig, type ValidationIssue } from "./config/schema";
import { normalizeAssetPath, parseAndValidateYaml } from "./config/validator";
import { exportProjectBundleZip, exportVotingMockupPng } from "./scene/exporter";
import { ShirtDecalManager } from "./scene/decalManager";
import { loadPoloModel, type PoloModelHandle } from "./scene/poloModel";
import { StudioScene, type CameraPreset } from "./scene/studio";
import "./style.css";

const viewportEl = document.getElementById("viewport") as HTMLElement;
const loadingOverlay = document.getElementById("loading-overlay") as HTMLElement;
const loadingText = document.getElementById("loading-text") as HTMLElement;
const modelInfoEl = document.getElementById("model-info") as HTMLElement;
const yamlEditor = document.getElementById("yaml-editor") as HTMLTextAreaElement;
const assetListEl = document.getElementById("asset-list") as HTMLUListElement;
const validationTitleEl = document.getElementById("validation-title") as HTMLElement;
const validationListEl = document.getElementById("validation-list") as HTMLUListElement;

const studio = new StudioScene(viewportEl);
let decalManager: ShirtDecalManager | null = null;
let poloModel: PoloModelHandle | null = null;
let currentConfig: ShirtConfig = DEFAULT_CONFIG;
let defaultYamlText = "";
let placementDebug = false;
const assets = new Map<string, LoadedAsset>();

function loadImageFromBlob(blob: Blob): Promise<{ url: string; image: HTMLImageElement }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => resolve({ url, image: img });
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

async function addAssetFromBlob(path: string, blob: Blob): Promise<void> {
  const key = normalizeAssetPath(path);
  const existing = assets.get(key);
  if (existing) {
    URL.revokeObjectURL(existing.url);
  }
  const { url, image } = await loadImageFromBlob(blob);
  assets.set(key, {
    path: key,
    blob,
    url,
    image,
    width: image.naturalWidth || image.width,
    height: image.naturalHeight || image.height,
  });
}

function renderAssetList(): void {
  assetListEl.innerHTML = "";
  if (assets.size === 0) {
    const li = document.createElement("li");
    li.className = "asset-empty";
    li.textContent = "No assets loaded yet.";
    assetListEl.appendChild(li);
    return;
  }
  for (const [path, asset] of assets.entries()) {
    const li = document.createElement("li");
    li.className = "asset-item";

    const info = document.createElement("div");
    info.className = "asset-info";
    const name = document.createElement("span");
    name.className = "asset-name";
    name.textContent = path;
    const dims = document.createElement("span");
    dims.className = "asset-dims";
    dims.textContent = `${asset.width}×${asset.height}px`;
    info.append(name, dims);

    const thumb = document.createElement("img");
    thumb.src = asset.url;
    thumb.alt = path;
    thumb.className = "asset-thumb";

    li.append(thumb, info);
    assetListEl.appendChild(li);
  }
}

function renderValidationIssues(issues: ValidationIssue[]): void {
  validationListEl.innerHTML = "";
  const errors = issues.filter((i) => i.level === "error").length;
  const warnings = issues.filter((i) => i.level === "warning").length;

  if (issues.length === 0) {
    validationTitleEl.textContent = "Validation — All Checks Passed";
    const li = document.createElement("li");
    li.className = "issue issue-ok";
    li.textContent = "YAML is valid and all 4 mandatory competition zones are populated.";
    validationListEl.appendChild(li);
    return;
  }

  validationTitleEl.textContent = `Validation — ${errors} error(s), ${warnings} warning(s)`;
  for (const issue of issues) {
    const li = document.createElement("li");
    li.className = `issue issue-${issue.level}`;
    const badge = document.createElement("span");
    badge.className = "issue-badge";
    badge.textContent = issue.level.toUpperCase();
    const text = document.createElement("span");
    text.textContent = `${issue.path}: ${issue.message}`;
    li.append(badge, text);
    validationListEl.appendChild(li);
  }
}

function applyYaml(): void {
  const { config, issues } = parseAndValidateYaml(yamlEditor.value, assets);
  renderValidationIssues(issues);
  if (!config) return;

  currentConfig = config;
  poloModel?.applyColors(config.colors);
  decalManager?.update(config, assets);
}

const DEFAULT_LOGO_PATH = "assets/Institute_of_Technology_of_Cambodia_logo.png";
const DEFAULT_LOGO_URL = "./template/assets/Institute_of_Technology_of_Cambodia_logo.png";

async function ensureDefaultLogoLoaded(): Promise<void> {
  if (assets.has(DEFAULT_LOGO_PATH)) return;
  try {
    const logoRes = await fetch(DEFAULT_LOGO_URL);
    if (logoRes.ok) {
      const logoBlob = await logoRes.blob();
      await addAssetFromBlob(DEFAULT_LOGO_PATH, logoBlob);
    } else {
      console.warn(`Default logo fetch failed (${logoRes.status}): ${DEFAULT_LOGO_URL}`);
    }
  } catch (err) {
    console.warn("Could not load default logo:", err);
  }
}

async function loadDefaultTemplate(): Promise<void> {
  try {
    const yamlRes = await fetch("./template/shirt.yaml");
    if (yamlRes.ok) {
      defaultYamlText = await yamlRes.text();
      yamlEditor.value = defaultYamlText;
    }
  } catch (err) {
    console.warn("Could not load default shirt.yaml:", err);
  }
  await ensureDefaultLogoLoaded();
  renderAssetList();
  applyYaml();
}

async function handleZipUpload(file: File): Promise<void> {
  const zip = await JSZip.loadAsync(file);
  let yamlContent: string | null = null;

  // Clear previous assets before loading project ZIP
  for (const a of assets.values()) URL.revokeObjectURL(a.url);
  assets.clear();

  const entries = Object.values(zip.files).filter((f) => !f.dir);
  for (const entry of entries) {
    const relPath = entry.name.replace(/^[^/]+\//, (match) => {
      // Only strip a single top-level wrapper folder if shirt.yaml isn't at root
      return zip.file("shirt.yaml") ? match : "";
    });

    if (relPath.toLowerCase().endsWith("shirt.yaml") || relPath.toLowerCase().endsWith(".yml")) {
      yamlContent = await entry.async("text");
    } else if (/\.(svg|png|jpe?g|webp)$/i.test(relPath)) {
      const blob = await entry.async("blob");
      await addAssetFromBlob(relPath, blob);
    }
  }

  if (yamlContent) {
    yamlEditor.value = yamlContent;
  }
  renderAssetList();
  applyYaml();
}

async function handleFolderUpload(files: FileList): Promise<void> {
  let yamlContent: string | null = null;

  for (const a of assets.values()) URL.revokeObjectURL(a.url);
  assets.clear();

  for (const file of Array.from(files)) {
    const rawRel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    // Strip the selected root folder name
    const relPath = rawRel.includes("/") ? rawRel.slice(rawRel.indexOf("/") + 1) : rawRel;

    if (relPath.toLowerCase().endsWith("shirt.yaml") || relPath.toLowerCase().endsWith(".yml")) {
      yamlContent = await file.text();
    } else if (/\.(svg|png|jpe?g|webp)$/i.test(relPath)) {
      await addAssetFromBlob(relPath, file);
    }
  }

  if (yamlContent) {
    yamlEditor.value = yamlContent;
  }
  renderAssetList();
  applyYaml();
}

function wireUI(): void {
  // Debounced live YAML editor
  let debounceTimer = 0;
  yamlEditor.addEventListener("input", () => {
    window.clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(applyYaml, 180);
  });

  // Camera presets
  const camButtons = document.querySelectorAll<HTMLButtonElement>(".cam-btn[data-cam]");
  camButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const preset = btn.dataset.cam as CameraPreset;
      studio.setCameraPreset(preset);
      camButtons.forEach((b) => b.classList.toggle("active", b === btn));
    });
  });

  // Placement Debug toggle
  const uvBtn = document.getElementById("btn-toggle-uv") as HTMLButtonElement;
  uvBtn.textContent = "Bounds Debug";
  uvBtn.title = "Show decal projection bounds & raycast hit points";
  uvBtn.addEventListener("click", () => {
    placementDebug = !placementDebug;
    uvBtn.classList.toggle("active", placementDebug);
    decalManager?.setShowDebug(placementDebug);
    decalManager?.update(currentConfig, assets);
  });

  // Reset YAML & restore default logo asset
  document.getElementById("btn-reset-yaml")?.addEventListener("click", async () => {
    await ensureDefaultLogoLoaded();
    if (defaultYamlText) {
      yamlEditor.value = defaultYamlText;
    }
    renderAssetList();
    applyYaml();
  });

  // Download Example Template ZIP
  document.getElementById("btn-download-template")?.addEventListener("click", async () => {
    await ensureDefaultLogoLoaded();
    const templateAssets = new Map<string, LoadedAsset>();
    const logo = assets.get(DEFAULT_LOGO_PATH);
    if (logo) templateAssets.set(DEFAULT_LOGO_PATH, logo);
    await exportProjectBundleZip(
      defaultYamlText || yamlEditor.value,
      templateAssets,
      "ip_shirt_template.zip",
    );
  });

  // Upload ZIP
  document.getElementById("input-load-project")?.addEventListener("change", async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    await handleZipUpload(file);
    (e.target as HTMLInputElement).value = "";
  });

  // Open Folder
  document.getElementById("input-load-folder")?.addEventListener("change", async (e) => {
    const files = (e.target as HTMLInputElement).files;
    if (!files || files.length === 0) return;
    await handleFolderUpload(files);
    (e.target as HTMLInputElement).value = "";
  });

  // Add individual image asset
  document.getElementById("input-add-asset")?.addEventListener("change", async (e) => {
    const files = (e.target as HTMLInputElement).files;
    if (!files) return;
    for (const file of Array.from(files)) {
      await addAssetFromBlob(`assets/${file.name}`, file);
    }
    renderAssetList();
    applyYaml();
    (e.target as HTMLInputElement).value = "";
  });

  // Export bundle ZIP
  document.getElementById("btn-export-bundle")?.addEventListener("click", async () => {
    const safeName = (currentConfig.meta?.class_name || "Class").replace(/[^a-z0-9_-]+/gi, "_");
    await exportProjectBundleZip(yamlEditor.value, assets, `${safeName}_shirt_bundle.zip`);
  });

  // Export 2×2 voting mockup PNG
  document.getElementById("btn-export-mockup")?.addEventListener("click", async () => {
    const prevDebug = placementDebug;
    if (prevDebug) {
      decalManager?.setShowDebug(false);
      decalManager?.update(currentConfig, assets);
    }
    await exportVotingMockupPng(studio, currentConfig);
    if (prevDebug) {
      decalManager?.setShowDebug(true);
      decalManager?.update(currentConfig, assets);
    }
  });
}

async function init(): Promise<void> {
  wireUI();
  await loadDefaultTemplate();

  try {
    poloModel = await loadPoloModel("./models/polo_shirt.glb", (pct) => {
      loadingText.textContent = `Loading polo shirt model… ${pct}%`;
    });
    poloModel.applyColors(currentConfig.colors);
    studio.scene.add(poloModel.root);

    decalManager = new ShirtDecalManager(
      poloModel.bodyMeshes,
      studio.renderer.capabilities.getMaxAnisotropy(),
    );
    decalManager.setShowDebug(placementDebug);
    decalManager.update(currentConfig, assets);
    studio.scene.add(decalManager.group);

    modelInfoEl.textContent = `DecalGeometry mode · polo_shirt.glb · ${poloModel.meshSummary.join(" | ")}`;
    loadingOverlay.classList.add("hidden");
  } catch (err) {
    console.error("Failed to load polo_shirt.glb:", err);
    loadingText.textContent = "Failed to load public/models/polo_shirt.glb — check console.";
  }
}

init();

window.addEventListener("beforeunload", () => {
  for (const asset of assets.values()) {
    URL.revokeObjectURL(asset.url);
  }
  decalManager?.dispose();
  poloModel?.dispose();
  studio.dispose();
});
