import JSZip from "jszip";
import { DEFAULT_CONFIG, type LoadedAsset, type ShirtConfig, type ValidationIssue } from "./config/schema";
import { normalizeAssetPath, parseAndValidateYaml } from "./config/validator";
import { exportProjectBundleZip, exportVotingMockupPng } from "./scene/exporter";
import { ShirtDecalManager } from "./scene/decalManager";
import { loadPoloModel, type PoloModelHandle } from "./scene/poloModel";
import { StudioScene, type CameraPreset } from "./scene/studio";
import defaultLogoUrl from "./assets/Institute_of_Technology_of_Cambodia_logo.png";
import { VisualEditor } from "./ui/visualEditor";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/inter/latin-700.css";
import "@fontsource/inter/latin-800.css";
import "@fontsource/montserrat/latin-700.css";
import "@fontsource/montserrat/latin-800.css";
import "./style.css";

const viewportEl = document.getElementById("viewport") as HTMLElement;
const loadingOverlay = document.getElementById("loading-overlay") as HTMLElement;
const loadingText = document.getElementById("loading-text") as HTMLElement;
const modelInfoEl = document.getElementById("model-info") as HTMLElement;
const yamlEditor = document.getElementById("yaml-editor") as HTMLTextAreaElement;
const assetListEl = document.getElementById("asset-list") as HTMLUListElement;
const assetsCountEl = document.getElementById("assets-count") as HTMLElement;
const validationDrawerEl = document.getElementById("validation-drawer") as HTMLDetailsElement;
const validationTitleEl = document.getElementById("validation-title") as HTMLElement;
const validationListEl = document.getElementById("validation-list") as HTMLUListElement;
const exportMockupBtn = document.getElementById("btn-export-mockup") as HTMLButtonElement;
const projectMenuEl = document.getElementById("project-menu") as HTMLDetailsElement;

const studio = new StudioScene(viewportEl);
let decalManager: ShirtDecalManager | null = null;
let poloModel: PoloModelHandle | null = null;
let currentConfig: ShirtConfig = DEFAULT_CONFIG;
let defaultYamlText = "";
let placementDebug = false;
const assets = new Map<string, LoadedAsset>();
let previewTimer = 0;
const visualEditor = new VisualEditor(
  () => yamlEditor.value,
  (text) => {
    yamlEditor.value = text;
    applyYaml();
  },
  (preset) => setCameraPreset(preset),
);

function setCameraPreset(preset: CameraPreset): void {
  studio.setCameraPreset(preset);
  document.querySelectorAll<HTMLButtonElement>(".cam-btn[data-cam]").forEach((button) => {
    button.classList.toggle("active", button.dataset.cam === preset);
  });
}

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
  visualEditor.updateAssets(assets);
  assetsCountEl.textContent = `(${assets.size})`;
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
  visualEditor.updateZoneIssues(issues);

  validationDrawerEl.classList.toggle("has-errors", errors > 0);
  validationDrawerEl.classList.toggle("has-warnings", errors === 0 && warnings > 0);
  validationDrawerEl.classList.toggle("is-ok", errors === 0 && warnings === 0);

  exportMockupBtn.classList.toggle("has-errors", errors > 0);
  exportMockupBtn.classList.toggle("has-warnings", errors === 0 && warnings > 0);
  if (errors > 0) {
    exportMockupBtn.title = `Export 2x2 voting mockup PNG (${errors} validation error(s), ${warnings} warning(s))`;
  } else if (warnings > 0) {
    exportMockupBtn.title = `Export 2x2 voting mockup PNG (${warnings} validation warning(s))`;
  } else {
    exportMockupBtn.title = "Export 2x2 high-res voting mockup PNG";
  }

  if (issues.length === 0) {
    validationTitleEl.textContent = "Validation — All Checks Passed";
    const li = document.createElement("li");
    li.className = "issue issue-ok";
    li.textContent = "YAML is valid and all 4 mandatory competition zones are populated.";
    validationListEl.appendChild(li);
    return;
  }

  validationTitleEl.textContent = `Validation — ${errors} error(s), ${warnings} warning(s)`;
  if (errors > 0) validationDrawerEl.open = true;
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
  visualEditor.sync(config);
  if (!config) return;

  currentConfig = config;
  poloModel?.applyColors(config.colors);
  // Rebuilding projected geometry is expensive while dragging a control.
  window.clearTimeout(previewTimer);
  previewTimer = window.setTimeout(() => decalManager?.update(currentConfig, assets), 100);
}

const DEFAULT_LOGO_PATH = "assets/Institute_of_Technology_of_Cambodia_logo.png";

async function ensureDefaultLogoLoaded(): Promise<void> {
  if (assets.has(DEFAULT_LOGO_PATH)) return;
  try {
    const logoRes = await fetch(defaultLogoUrl);
    if (logoRes.ok) {
      const logoBlob = await logoRes.blob();
      await addAssetFromBlob(DEFAULT_LOGO_PATH, logoBlob);
    } else {
      console.warn(`Default logo fetch failed (${logoRes.status}): ${defaultLogoUrl}`);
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
    visualEditor.sync(null);
    window.clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(applyYaml, 180);
  });

  const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>(".editor-tab"));
  const selectTab = (tab: HTMLButtonElement): void => {
    window.clearTimeout(debounceTimer);
    applyYaml();
    for (const button of tabs) {
      const active = button === tab;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", String(active));
      button.tabIndex = active ? 0 : -1;
      document.getElementById(button.getAttribute("aria-controls")!)!.hidden = !active;
    }
  };
  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => selectTab(tab));
    tab.addEventListener("keydown", (event) => {
      let next = index;
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") next = (index + 1) % tabs.length;
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = tabs.length - 1;
      else return;
      event.preventDefault();
      selectTab(tabs[next]);
      tabs[next].focus();
    });
  });

  // Jump from visual editor error banner directly to shirt.yaml tab
  document.getElementById("btn-goto-yaml")?.addEventListener("click", () => {
    const yamlTab = document.getElementById("tab-yaml") as HTMLButtonElement | null;
    if (!yamlTab) return;
    selectTab(yamlTab);
    yamlEditor.focus();
  });

  // Prevent clicking "+ Add Image" inside the Loaded Assets summary from toggling the drawer
  document.querySelector(".assets-panel .file-btn-inline")?.addEventListener("click", (event) => {
    event.stopPropagation();
  });

  // Camera presets
  const camButtons = document.querySelectorAll<HTMLButtonElement>(".cam-btn[data-cam]");
  camButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const preset = btn.dataset.cam as CameraPreset;
      setCameraPreset(preset);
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

  // Close the topbar More menu when clicking outside
  document.addEventListener("click", (event) => {
    if (projectMenuEl.open && !projectMenuEl.contains(event.target as Node)) {
      projectMenuEl.open = false;
    }
  });

  // Download Example Template ZIP
  document.getElementById("btn-download-template")?.addEventListener("click", async () => {
    projectMenuEl.open = false;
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
    projectMenuEl.open = false;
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
  exportMockupBtn.addEventListener("click", async () => {
    const originalText = exportMockupBtn.textContent;
    exportMockupBtn.disabled = true;
    exportMockupBtn.textContent = "Rendering…";
    try {
      window.clearTimeout(debounceTimer);
      window.clearTimeout(previewTimer);
      applyYaml();
      window.clearTimeout(previewTimer);
      decalManager?.update(currentConfig, assets);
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
    } finally {
      exportMockupBtn.disabled = false;
      exportMockupBtn.textContent = originalText;
    }
  });
}

async function init(): Promise<void> {
  wireUI();
  // Canvas text needs the actual fonts before the first decals are drawn.
  await Promise.all([
    document.fonts.load("600 16px Inter"),
    document.fonts.load("700 16px Inter"),
    document.fonts.load("800 16px Inter"),
    document.fonts.load("700 16px Montserrat"),
    document.fonts.load("800 16px Montserrat"),
  ]).catch((error) => console.warn("Could not load bundled fonts:", error));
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
  window.clearTimeout(previewTimer);
  for (const asset of assets.values()) {
    URL.revokeObjectURL(asset.url);
  }
  decalManager?.dispose();
  poloModel?.dispose();
  studio.dispose();
});
