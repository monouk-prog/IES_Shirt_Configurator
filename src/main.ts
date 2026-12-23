import { DEFAULT_CONFIG, type LoadedAsset, type ShirtConfig, type ValidationIssue } from "./config/schema";
import { normalizeAssetPath, parseAndValidateJson } from "./config/validator";
import { exportProjectBundleZip, exportVotingMockupPng } from "./scene/exporter";
import { ShirtDecalManager } from "./scene/decalManager";
import { loadPoloModel, type PoloModelHandle } from "./scene/poloModel";
import { StudioScene, type CameraPreset } from "./scene/studio";
import defaultLogoUrl from "./assets/Institute_of_Technology_of_Cambodia_logo.png";
import { VisualEditor } from "./ui/visualEditor";
import { createColorPopover } from "./ui/colorPopover";
import "./style.css";

const viewportEl = document.getElementById("viewport") as HTMLElement;
const loadingOverlay = document.getElementById("loading-overlay") as HTMLElement;
const loadingText = document.getElementById("loading-text") as HTMLElement;
const modelInfoEl = document.getElementById("model-info") as HTMLElement;
const jsonEditor = document.getElementById("json-editor") as HTMLTextAreaElement;
const assetListEl = document.getElementById("asset-list") as HTMLUListElement;
const assetsCountEl = document.getElementById("assets-count") as HTMLElement;
const validationDrawerEl = document.getElementById("validation-drawer") as HTMLDetailsElement;
const validationTitleEl = document.getElementById("validation-title") as HTMLElement;
const validationListEl = document.getElementById("validation-list") as HTMLUListElement;
const exportMockupBtn = document.getElementById("btn-export-mockup") as HTMLButtonElement;
const projectMenuEl = document.getElementById("project-menu") as HTMLDetailsElement;

let studio!: StudioScene;
try {
  studio = new StudioScene(viewportEl);
} catch (error) {
  console.error("WebGL initialization failed:", error);
  loadingText.textContent = "Could not start the 3D viewer (WebGL unavailable). Try Chrome, Safari, or Firefox with hardware acceleration enabled.";
  loadingOverlay.querySelector(".spinner")?.setAttribute("hidden", "");
}
let decalManager: ShirtDecalManager | null = null;

if (studio) studio.onRecovered = () => {
  if (!poloModel) return;
  poloModel.materials.forEach((mat) => {
    if (mat.map) mat.map.needsUpdate = true;
    if (mat.normalMap) mat.normalMap.needsUpdate = true;
    if (mat.roughnessMap) mat.roughnessMap.needsUpdate = true;
    mat.needsUpdate = true;
  });
  poloModel.applyColors(currentConfig.colors);
  poloModel.applyFabric(currentConfig.fabric);
  poloModel.applyLines(currentConfig.patterns?.lines);
  if (decalManager) {
    decalManager.update(currentConfig, assets, true);
  }
};
let poloModel: PoloModelHandle | null = null;
let currentConfig: ShirtConfig = DEFAULT_CONFIG;
let defaultJsonText = "";
let savedJsonText = "";
let placementDebug = false;
let lastPlacementsKey = "";
let assetsVersion = 0;
let lastRenderedAssetsVersion = -1;
let validationTimer = 0;
let lastIssues: ValidationIssue[] = [];
const assets = new Map<string, LoadedAsset>();
let previewTimer = 0;
const visualEditor = new VisualEditor(
  () => jsonEditor.value,
  (text) => {
    jsonEditor.value = text;
    applyJson(true);
  },
  (preset) => setCameraPreset(preset),
  (zoneKey) => {
    if (!decalManager) return [];
    const zone = currentConfig.placements?.[zoneKey as keyof ShirtConfig["placements"]];
    if (!zone) return [];
    return decalManager.computeAutoLayoutOffsets(
      zoneKey as "front_left_chest" | "back" | "left_sleeve" | "right_sleeve",
      zone,
      assets,
    );
  },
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

const MAX_UPLOAD_DIM = 2048;

async function downscaleOversizedRaster(
  blob: Blob,
  image: HTMLImageElement,
): Promise<{ blob: Blob; image: HTMLImageElement; url: string } | null> {
  const w = image.naturalWidth || image.width;
  const h = image.naturalHeight || image.height;
  if (Math.max(w, h) <= MAX_UPLOAD_DIM) return null;
  if (blob.type === "image/svg+xml" || !blob.type.startsWith("image/")) return null;
  const scale = MAX_UPLOAD_DIM / Math.max(w, h);
  const tw = Math.max(1, Math.round(w * scale));
  const th = Math.max(1, Math.round(h * scale));
  const canvas = document.createElement("canvas");
  canvas.width = tw;
  canvas.height = th;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(image, 0, 0, tw, th);
  const outType = blob.type === "image/jpeg" || blob.type === "image/webp" ? blob.type : "image/png";
  const resized = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, outType, outType === "image/png" ? undefined : 0.9),
  );
  if (!resized) return null;
  const loaded = await loadImageFromBlob(resized);
  return { blob: resized, image: loaded.image, url: loaded.url };
}

async function addAssetFromBlob(path: string, blob: Blob): Promise<void> {
  const key = normalizeAssetPath(path);
  const existing = assets.get(key);
  if (existing) {
    URL.revokeObjectURL(existing.url);
  }
  const initial = await loadImageFromBlob(blob);
  const resized = await downscaleOversizedRaster(blob, initial.image);
  let finalBlob = blob;
  let finalUrl = initial.url;
  let finalImage = initial.image;
  if (resized) {
    URL.revokeObjectURL(initial.url);
    finalBlob = resized.blob;
    finalUrl = resized.url;
    finalImage = resized.image;
  }
  assets.set(key, {
    path: key,
    blob: finalBlob,
    url: finalUrl,
    image: finalImage,
    width: finalImage.naturalWidth || finalImage.width,
    height: finalImage.naturalHeight || finalImage.height,
  });
}

function renderAssetList(): void {
  assetsVersion++;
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
  lastIssues = issues;
  const overflow = decalManager ? Array.from(decalManager.overflowZones) : [];
  const allIssues: ValidationIssue[] = [
    ...issues,
    ...overflow.map((zone): ValidationIssue => ({
      level: "warning",
      path: `placements.${zone}`,
      message: "Content extends past the safe print area and is clipped. Reduce size/scale or nudge inside the red Bounds Debug box.",
    })),
  ];
  validationListEl.innerHTML = "";
  const errors = allIssues.filter((i) => i.level === "error").length;
  const warnings = allIssues.filter((i) => i.level === "warning").length;
  visualEditor.updateZoneIssues(allIssues);

  validationDrawerEl.classList.toggle("has-errors", errors > 0);
  validationDrawerEl.classList.toggle("has-warnings", errors === 0 && warnings > 0);
  validationDrawerEl.classList.toggle("is-ok", errors === 0 && warnings === 0);

  exportMockupBtn.classList.toggle("has-errors", errors > 0);
  exportMockupBtn.classList.toggle("has-warnings", errors === 0 && warnings > 0);

  // Sync mobile Checks pill & bottom tab warning dots
  const mobileChecksBtn = document.getElementById("btn-mobile-checks");
  if (mobileChecksBtn) {
    mobileChecksBtn.classList.toggle("has-errors", errors > 0);
    mobileChecksBtn.classList.toggle("has-warnings", errors === 0 && warnings > 0);
    mobileChecksBtn.textContent = errors > 0 ? `ERR ${errors}` : warnings > 0 ? `⚠ ${warnings}` : "OK";
  }
  const hasMetaIssues = allIssues.some((i) => i.path.startsWith("meta."));
  const hasPlacementIssues = allIssues.some((i) => i.path.startsWith("placements."));
  const syncDot = (tab: string, show: boolean, isErr: boolean): void => {
    const dot = document.querySelector<HTMLElement>(`.mobile-tab[data-mtab="${tab}"] .mobile-tab-dot`);
    if (!dot) return;
    dot.hidden = !show;
    dot.classList.toggle("is-error", isErr);
  };
  syncDot("details", hasMetaIssues, allIssues.some((i) => i.path.startsWith("meta.") && i.level === "error"));
  syncDot("artwork", hasPlacementIssues, allIssues.some((i) => i.path.startsWith("placements.") && i.level === "error"));
  syncDot("export", errors > 0 || warnings > 0, errors > 0);
  if (errors > 0) {
    exportMockupBtn.title = `Export 2x2 voting mockup PNG (${errors} validation error(s), ${warnings} warning(s))`;
  } else if (warnings > 0) {
    exportMockupBtn.title = `Export 2x2 voting mockup PNG (${warnings} validation warning(s))`;
  } else {
    exportMockupBtn.title = "Export 2x2 high-res voting mockup PNG";
  }

  if (allIssues.length === 0) {
    validationTitleEl.textContent = "Checks · Ready";
    const li = document.createElement("li");
    li.className = "issue issue-ok";
    const badge = document.createElement("span");
    badge.className = "issue-badge";
    badge.textContent = "OK";
    const text = document.createElement("span");
    text.textContent = "All 4 required competition zones are populated and valid.";
    li.append(badge, text);
    validationListEl.appendChild(li);
    return;
  }

  const parts: string[] = [];
  if (errors > 0) parts.push(`${errors} error${errors > 1 ? "s" : ""}`);
  if (warnings > 0) parts.push(`${warnings} warning${warnings > 1 ? "s" : ""}`);
  validationTitleEl.textContent = `Checks · ${parts.join(", ")}`;
  if (errors > 0) validationDrawerEl.open = true;
  for (const issue of allIssues) {
    const li = document.createElement("li");
    li.className = `issue issue-${issue.level}`;
    const badge = document.createElement("span");
    badge.className = "issue-badge";
    badge.textContent = issue.level === "error" ? "ERR" : "WARN";
    const text = document.createElement("span");
    text.textContent = `${issue.path}: ${issue.message}`;
    li.append(badge, text);
    if (issue.path.startsWith("meta.")) {
      li.classList.add("is-clickable");
      li.title = "Click to open Design details and edit this field";
      li.tabIndex = 0;
      li.setAttribute("role", "button");
      const jump = () => {
        const designTabEl = document.getElementById("tab-design") as HTMLButtonElement | null;
        if (designTabEl && designTabEl.getAttribute("aria-selected") !== "true") designTabEl.click();
        visualEditor.focusField(issue.path);
      };
      li.addEventListener("click", jump);
      li.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          jump();
        }
      });
    } else {
      const zoneMatch = /^placements\.(front_left_chest|back|left_sleeve|right_sleeve)\b/.exec(issue.path);
      if (zoneMatch) {
        const zoneKey = zoneMatch[1];
        li.classList.add("is-clickable");
        li.title = `Click to open ${zoneKey.replaceAll("_", " ")} in Artwork & lettering`;
        li.tabIndex = 0;
        li.setAttribute("role", "button");
        const jump = () => {
          const designTabEl = document.getElementById("tab-design") as HTMLButtonElement | null;
          if (designTabEl && designTabEl.getAttribute("aria-selected") !== "true") designTabEl.click();
          visualEditor.selectZone(zoneKey);
        };
        li.addEventListener("click", jump);
        li.addEventListener("keydown", (event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            jump();
          }
        });
      }
    }
    validationListEl.appendChild(li);
  }
}

function applyJson(fromVisualEditor = false): void {
  const { config, issues } = parseAndValidateJson(jsonEditor.value, assets);

  if (fromVisualEditor) {
    // Debounce validation DOM rebuilds while dragging sliders or typing rapidly.
    window.clearTimeout(validationTimer);
    validationTimer = window.setTimeout(() => renderValidationIssues(issues), 120);
  } else {
    window.clearTimeout(validationTimer);
    renderValidationIssues(issues);
  }

  visualEditor.sync(config);
  if (!config) return;

  currentConfig = config;
  poloModel?.applyColors(config.colors);
  poloModel?.applyFabric(config.fabric);
  poloModel?.applyLines(config.patterns?.lines);

  // Only rebuild expensive 3D DecalGeometry when placements or assets actually change.
  const placementsKey = JSON.stringify(config.placements ?? {});
  const placementsChanged = placementsKey !== lastPlacementsKey || assetsVersion !== lastRenderedAssetsVersion;
  if (placementsChanged) {
    window.clearTimeout(previewTimer);
    previewTimer = window.setTimeout(() => {
      lastPlacementsKey = placementsKey;
      lastRenderedAssetsVersion = assetsVersion;
      decalManager?.update(currentConfig, assets);
      renderValidationIssues(lastIssues);
    }, 150);
  }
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
    const jsonRes = await fetch("./template/shirt.json");
    if (jsonRes.ok) {
      defaultJsonText = await jsonRes.text();
      jsonEditor.value = defaultJsonText;
      savedJsonText = defaultJsonText;
    }
  } catch (err) {
    console.warn("Could not load default shirt.json:", err);
  }
  await ensureDefaultLogoLoaded();
  renderAssetList();
  applyJson();
}

async function handleZipUpload(file: File): Promise<void> {
  const { default: JSZip } = await import("jszip");
  const zip = await JSZip.loadAsync(file);
  let jsonContent: string | null = null;

  // Clear previous assets before loading project ZIP
  for (const a of assets.values()) URL.revokeObjectURL(a.url);
  assets.clear();

  const entries = Object.values(zip.files).filter((f) => !f.dir);
  for (const entry of entries) {
    const relPath = entry.name.replace(/^[^/]+\//, (match) => {
      // Only strip a single top-level wrapper folder if shirt.json isn't at root
      return zip.file("shirt.json") ? match : "";
    });

    if (relPath.toLowerCase().endsWith("shirt.json") || relPath.toLowerCase().endsWith(".json")) {
      jsonContent = await entry.async("text");
    } else if (/\.(svg|png|jpe?g|webp)$/i.test(relPath)) {
      const blob = await entry.async("blob");
      await addAssetFromBlob(relPath, blob);
    }
  }

  if (jsonContent) {
    jsonEditor.value = jsonContent;
    savedJsonText = jsonContent;
  }
  renderAssetList();
  applyJson();
}

async function handleFolderUpload(files: FileList): Promise<void> {
  let jsonContent: string | null = null;

  for (const a of assets.values()) URL.revokeObjectURL(a.url);
  assets.clear();

  for (const file of Array.from(files)) {
    const rawRel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    // Strip the selected root folder name
    const relPath = rawRel.includes("/") ? rawRel.slice(rawRel.indexOf("/") + 1) : rawRel;

    if (relPath.toLowerCase().endsWith("shirt.json") || relPath.toLowerCase().endsWith(".json")) {
      jsonContent = await file.text();
    } else if (/\.(svg|png|jpe?g|webp)$/i.test(relPath)) {
      await addAssetFromBlob(relPath, file);
    }
  }

  if (jsonContent) {
    jsonEditor.value = jsonContent;
    savedJsonText = jsonContent;
  }
  renderAssetList();
  applyJson();
}

function wireUI(): void {
  // Debounced live JSON editor
  let debounceTimer = 0;
  jsonEditor.addEventListener("input", () => {
    visualEditor.sync(null);
    window.clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(applyJson, 180);
  });

  const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>(".editor-tab"));
  const selectTab = (tab: HTMLButtonElement): void => {
    window.clearTimeout(debounceTimer);
    applyJson();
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

  // Developer mode: reveals shirt.json tab and Bounds Debug control
  const devModeBtn = document.getElementById("btn-dev-mode") as HTMLButtonElement;
  const devModeState = document.getElementById("dev-mode-state") as HTMLElement;
  const jsonTab = document.getElementById("tab-json") as HTMLButtonElement;
  const designTab = document.getElementById("tab-design") as HTMLButtonElement;
  const camDebugDivider = document.getElementById("cam-debug-divider") as HTMLElement;
  const uvBtn = document.getElementById("btn-toggle-uv") as HTMLButtonElement;
  let devMode = false;

  const applyDevMode = (enabled: boolean): void => {
    devMode = enabled;
    devModeBtn.setAttribute("aria-pressed", String(enabled));
    devModeState.textContent = enabled ? "On" : "Off";
    devModeState.classList.toggle("is-on", enabled);
    jsonTab.hidden = !enabled;
    camDebugDivider.hidden = !enabled;
    uvBtn.hidden = !enabled;
    if (!enabled) {
      if (jsonTab.getAttribute("aria-selected") === "true") selectTab(designTab);
      if (placementDebug) {
        placementDebug = false;
        uvBtn.classList.remove("active");
        modelInfoEl.hidden = true;
        decalManager?.setShowDebug(false);
        decalManager?.update(currentConfig, assets);
      }
    }
    try {
      window.localStorage.setItem("ip-shirt-dev-mode", enabled ? "1" : "0");
    } catch {
      // Ignore storage errors
    }
  };

  const savedDevMode = (() => {
    try {
      return window.localStorage.getItem("ip-shirt-dev-mode") === "1";
    } catch {
      return false;
    }
  })();
  applyDevMode(savedDevMode);

  devModeBtn.addEventListener("click", () => {
    applyDevMode(!devMode);
    projectMenuEl.open = false;
  });

  // Jump from visual editor error banner directly to shirt.json tab
  document.getElementById("btn-goto-json")?.addEventListener("click", () => {
    if (!devMode) applyDevMode(true);
    selectTab(jsonTab);
    jsonEditor.focus();
  });

  // Theme palette switcher + 3D backdrop & lighting controls
  const THEMES = [
    { id: "studio", label: "Studio", backdrop: "#D7DAE0" },
    { id: "paper", label: "Paper", backdrop: "#DBD5CA" },
    { id: "dark", label: "Dark", backdrop: "#2E3036" },
  ] as const;
  type ThemeId = (typeof THEMES)[number]["id"];

  const themeBtn = document.getElementById("btn-theme-toggle") as HTMLButtonElement;
  const bgMount = document.getElementById("bg-color-mount") as HTMLElement;
  const bgOutput = document.getElementById("bg-color-value") as HTMLOutputElement;
  const intensityInput = document.getElementById("light-intensity") as HTMLInputElement;
  const intensityNum = document.getElementById("light-intensity-value") as HTMLInputElement;
  const angleInput = document.getElementById("light-angle") as HTMLInputElement;
  const angleNum = document.getElementById("light-angle-value") as HTMLInputElement;
  const lightingBadge = document.getElementById("lighting-badge") as HTMLElement;
  const resetLightingBtn = document.getElementById("btn-reset-lighting") as HTMLButtonElement;

  let currentThemeIndex = 0;
  let customBackdrop: string | null = null;

  const activeTheme = () => THEMES[currentThemeIndex];
  const syncSceneBadge = (): void => {
    const pct = Math.round(intensityInput.valueAsNumber * 100);
    const deg = Math.round(angleInput.valueAsNumber);
    const changed: string[] = [];
    if (pct !== 100) changed.push(`${pct}%`);
    if (deg !== 0) changed.push(`${deg}°`);
    if (customBackdrop) changed.push(customBackdrop.toUpperCase());
    lightingBadge.hidden = changed.length === 0;
    lightingBadge.textContent = changed.join(" · ");
    resetLightingBtn.hidden = changed.length === 0;
  };

  const bgPopover = createColorPopover({
    initialColor: "#E9EBEE",
    label: "3D background color",
    id: "bg-color-picker",
    triggerClass: "compact-color-trigger",
    onChange: (hex) => {
      customBackdrop = hex.toUpperCase();
      applyBackdrop(customBackdrop);
      syncSceneBadge();
    },
  });
  bgMount.replaceChildren(bgPopover.element);

  const applyBackdrop = (hex: string): void => {
    const upper = hex.toUpperCase();
    bgPopover.setValue(upper);
    bgOutput.value = upper;
    studio.setBackgroundColor(hex);
    viewportEl.style.background = hex;
  };

  const applyTheme = (id: ThemeId): void => {
    const idx = Math.max(0, THEMES.findIndex((t) => t.id === id));
    currentThemeIndex = idx;
    const theme = activeTheme();
    document.documentElement.dataset.theme = theme.id;
    themeBtn.textContent = `Theme: ${theme.label}`;
    try {
      window.localStorage.setItem("ip-shirt-theme", theme.id);
    } catch {
      // Ignore storage errors in private/restricted browsers
    }
    if (!customBackdrop) applyBackdrop(theme.backdrop);
    syncSceneBadge();
  };

  const savedTheme = (() => {
    try {
      return window.localStorage.getItem("ip-shirt-theme") as ThemeId | null;
    } catch {
      return null;
    }
  })();
  applyTheme(savedTheme && THEMES.some((t) => t.id === savedTheme) ? savedTheme : "studio");

  themeBtn.addEventListener("click", () => {
    const next = THEMES[(currentThemeIndex + 1) % THEMES.length];
    applyTheme(next.id);
  });

  const syncLighting = (): void => {
    const intensity = intensityInput.valueAsNumber;
    const angle = angleInput.valueAsNumber;
    if (document.activeElement !== intensityNum) intensityNum.value = String(Number((intensity * 100).toFixed(1)));
    if (document.activeElement !== angleNum) angleNum.value = String(Number(angle.toFixed(1)));
    studio.setLightIntensity(intensity);
    studio.setLightAngle(angle);
    syncSceneBadge();
  };
  intensityInput.addEventListener("input", syncLighting);
  angleInput.addEventListener("input", syncLighting);
  intensityNum.addEventListener("input", () => {
    if (intensityNum.value === "" || !Number.isFinite(intensityNum.valueAsNumber)) return;
    const ratio = intensityNum.valueAsNumber / 100;
    intensityInput.value = String(Math.max(0.2, Math.min(2, ratio)));
    studio.setLightIntensity(ratio);
    syncSceneBadge();
  });
  angleNum.addEventListener("input", () => {
    if (angleNum.value === "" || !Number.isFinite(angleNum.valueAsNumber)) return;
    const deg = angleNum.valueAsNumber;
    angleInput.value = String(Math.max(-180, Math.min(180, deg)));
    studio.setLightAngle(deg);
    syncSceneBadge();
  });
  resetLightingBtn.addEventListener("click", () => {
    intensityInput.value = "1";
    angleInput.value = "0";
    customBackdrop = null;
    applyBackdrop(activeTheme().backdrop);
    syncLighting();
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

  // Placement Debug toggle (element declared above with Developer mode)
  uvBtn.textContent = "Bounds Debug";
  uvBtn.title = "Show decal projection bounds & raycast hit points";
  uvBtn.addEventListener("click", () => {
    placementDebug = !placementDebug;
    uvBtn.classList.toggle("active", placementDebug);
    modelInfoEl.hidden = !placementDebug;
    decalManager?.setShowDebug(placementDebug);
    decalManager?.update(currentConfig, assets);
  });

  const hasUnsavedWork = (): boolean =>
    (Boolean(savedJsonText) && jsonEditor.value.trim() !== savedJsonText.trim()) ||
    visualEditor.hasDirtyDrafts();

  // Reset JSON & restore default logo asset
  document.getElementById("btn-reset-json")?.addEventListener("click", async () => {
    if (hasUnsavedWork()) {
      const ok = window.confirm("Reset design to the default template? Your unsaved changes will be lost.");
      if (!ok) return;
    }
    await ensureDefaultLogoLoaded();
    if (defaultJsonText) {
      jsonEditor.value = defaultJsonText;
      savedJsonText = defaultJsonText;
    }
    renderAssetList();
    applyJson();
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
      defaultJsonText || jsonEditor.value,
      templateAssets,
      "ip_shirt_template.zip",
    );
  });

  // Upload ZIP
  document.getElementById("input-load-project")?.addEventListener("change", async (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    if (hasUnsavedWork()) {
      const ok = window.confirm("Open this ZIP project? Your unsaved changes will be replaced.");
      if (!ok) {
        input.value = "";
        return;
      }
    }
    await handleZipUpload(file);
    input.value = "";
  });

  // Open Folder
  document.getElementById("input-load-folder")?.addEventListener("change", async (e) => {
    projectMenuEl.open = false;
    const input = e.target as HTMLInputElement;
    const files = input.files;
    if (!files || files.length === 0) return;
    if (hasUnsavedWork()) {
      const ok = window.confirm("Open this folder? Your unsaved changes will be replaced.");
      if (!ok) {
        input.value = "";
        return;
      }
    }
    await handleFolderUpload(files);
    input.value = "";
  });

  // Add individual image asset
  document.getElementById("input-add-asset")?.addEventListener("change", async (e) => {
    const files = (e.target as HTMLInputElement).files;
    if (!files) return;
    for (const file of Array.from(files)) {
      await addAssetFromBlob(`assets/${file.name}`, file);
    }
    renderAssetList();
    applyJson();
    (e.target as HTMLInputElement).value = "";
  });

  // Export bundle ZIP (flush any unapplied text box drafts first so nothing is lost)
  document.getElementById("btn-export-bundle")?.addEventListener("click", async () => {
    if (visualEditor.applyDirtyDrafts() > 0) {
      window.clearTimeout(debounceTimer);
      window.clearTimeout(previewTimer);
      applyJson();
    }
    const safeName = (currentConfig.meta?.class_name || "Class").replace(/[^a-z0-9_-]+/gi, "_");
    await exportProjectBundleZip(jsonEditor.value, assets, `${safeName}_shirt_bundle.zip`);
    savedJsonText = jsonEditor.value;
  });

  // Warn before closing/reloading if there are unsaved design changes or unapplied text drafts
  window.addEventListener("beforeunload", (event) => {
    const hasUnsavedJson = Boolean(savedJsonText) && jsonEditor.value.trim() !== savedJsonText.trim();
    if (!hasUnsavedJson && !visualEditor.hasDirtyDrafts()) return;
    event.preventDefault();
    event.returnValue = "";
    // If the user cancels leaving, the page stays alive — do a full WebGL + decals + controls recovery.
    window.setTimeout(() => studio.resume(true), 150);
  });

  // Export 2×2 voting mockup PNG
  exportMockupBtn.addEventListener("click", async () => {
    const originalText = exportMockupBtn.textContent;
    exportMockupBtn.disabled = true;
    exportMockupBtn.textContent = "Rendering…";
    try {
      visualEditor.applyDirtyDrafts();
      window.clearTimeout(debounceTimer);
      window.clearTimeout(previewTimer);
      applyJson();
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

  // Mobile Option A (Split Studio): bottom tab bar & forwarding buttons (desktop untouched)
  const appEl = document.getElementById("app");
  const mobileTabs = Array.from(document.querySelectorAll<HTMLButtonElement>(".mobile-tab[data-mtab]"));
  const setMobileTab = (tab: string): void => {
    if (!appEl) return;
    appEl.dataset.mobileTab = tab;
    for (const btn of mobileTabs) {
      const active = btn.dataset.mtab === tab;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    }
    const section = document.querySelector<HTMLDetailsElement>(`.control-section[data-mobile-tab="${tab}"]`);
    if (section) section.open = true;
    const sidebar = document.querySelector<HTMLElement>(".sidebar");
    if (sidebar) sidebar.scrollTop = 0;
  };
  for (const btn of mobileTabs) {
    btn.addEventListener("click", () => {
      if (btn.dataset.mtab) setMobileTab(btn.dataset.mtab);
    });
  }
  document.getElementById("btn-mobile-checks")?.addEventListener("click", () => {
    setMobileTab("export");
    validationDrawerEl.open = true;
    validationDrawerEl.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  document.getElementById("btn-mobile-theme")?.addEventListener("click", () => {
    document.getElementById("btn-theme-toggle")?.click();
  });
  document.getElementById("m-btn-export-mockup")?.addEventListener("click", () => exportMockupBtn.click());
  document.getElementById("m-btn-export-bundle")?.addEventListener("click", () => {
    document.getElementById("btn-export-bundle")?.click();
  });
  document.getElementById("m-btn-open-zip")?.addEventListener("click", () => {
    document.getElementById("input-load-project")?.click();
  });
  document.getElementById("m-btn-open-folder")?.addEventListener("click", () => {
    document.getElementById("input-load-folder")?.click();
  });
  document.getElementById("m-btn-template")?.addEventListener("click", () => {
    document.getElementById("btn-download-template")?.click();
  });
  // Close topbar More menu / Scene popover on Escape and return focus to their trigger (D6)
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (projectMenuEl.open) {
      projectMenuEl.open = false;
      projectMenuEl.querySelector("summary")?.focus();
      return;
    }
    const lightingEl = document.getElementById("lighting-control") as HTMLDetailsElement | null;
    if (lightingEl?.open) {
      lightingEl.open = false;
      lightingEl.querySelector("summary")?.focus();
    }
  });

  // Prevent mouse scroll wheel from accidentally changing focused number inputs while scrolling (D5)
  document.addEventListener(
    "wheel",
    (event) => {
      const active = document.activeElement;
      if (active instanceof HTMLInputElement && active.type === "number" && active === event.target) {
        active.blur();
      }
    },
    { passive: true },
  );

  // Mobile button forwards to the real #lighting-control popover
  document.getElementById("m-btn-scene")?.addEventListener("click", () => {
    const sceneMenu = document.getElementById("lighting-control") as HTMLDetailsElement | null;
    if (sceneMenu) sceneMenu.open = !sceneMenu.open;
  });
  document.getElementById("m-btn-dev-mode")?.addEventListener("click", () => {
    document.getElementById("btn-dev-mode")?.click();
  });
  document.getElementById("m-btn-reset")?.addEventListener("click", () => {
    document.getElementById("btn-reset-json")?.click();
  });
  // Keep focused field visible above the on-screen keyboard on phones
  document.querySelector(".sidebar")?.addEventListener("focusin", (event) => {
    if (window.innerWidth > 600) return;
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")) {
      window.setTimeout(() => target.scrollIntoView({ block: "center", behavior: "smooth" }), 220);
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
    poloModel.applyFabric(currentConfig.fabric);
    poloModel.applyLines(currentConfig.patterns?.lines);
    studio.scene.add(poloModel.root);

    decalManager = new ShirtDecalManager(
      poloModel.bodyMeshes,
      studio.renderer.capabilities.getMaxAnisotropy(),
    );
    decalManager.setShowDebug(placementDebug);
    lastPlacementsKey = JSON.stringify(currentConfig.placements ?? {});
    lastRenderedAssetsVersion = assetsVersion;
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
  window.clearTimeout(validationTimer);
  for (const asset of assets.values()) {
    URL.revokeObjectURL(asset.url);
  }
  decalManager?.dispose();
  poloModel?.dispose();
  studio.dispose();
});
