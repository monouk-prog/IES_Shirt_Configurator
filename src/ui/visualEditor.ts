import type {
  GradientLayer,
  ImageBlock,
  LoadedAsset,
  ShirtConfig,
  TextAlign,
  TextBlock,
  TextSpan,
  ValidationIssue,
  ZoneBlock,
} from "../config/schema";
import type { CameraPreset } from "../scene/studio";

type FieldValue =
  | string
  | number
  | boolean
  | string[]
  | number[]
  | GradientLayer[]
  | ZoneBlock[]
  | { x: number; y: number }
  | null;
type ConfigMapping = Record<string, unknown>;

interface FieldBinding {
  sync(config: ShirtConfig): void;
}

const FONT_OPTIONS = [
  ["Montserrat", "Montserrat, sans-serif"],
  ["Inter", "Inter, sans-serif"],
  ["Arial", "Arial, sans-serif"],
  ["Verdana", "Verdana, sans-serif"],
  ["Trebuchet MS", '"Trebuchet MS", sans-serif'],
  ["Georgia", "Georgia, serif"],
  ["Times New Roman", '"Times New Roman", serif'],
  ["Courier New", '"Courier New", monospace'],
] as const;

function spansEqualStyle(a: TextSpan, b: TextSpan): boolean {
  return (
    a.color === b.color &&
    a.size === b.size &&
    Boolean(a.bold) === Boolean(b.bold) &&
    Boolean(a.italic) === Boolean(b.italic) &&
    a.font === b.font
  );
}

function normalizeSpans(spans: TextSpan[]): TextSpan[] {
  const merged: TextSpan[] = [];
  for (const raw of spans) {
    if (!raw.text) continue;
    const span: TextSpan = { ...raw };
    const prev = merged[merged.length - 1];
    if (prev && spansEqualStyle(prev, span)) {
      prev.text += span.text;
    } else {
      merged.push(span);
    }
  }
  return merged.length > 0 ? merged : [{ text: "" }];
}

function applyStyleToRange(
  spans: TextSpan[],
  start: number,
  end: number,
  patch: Partial<Omit<TextSpan, "text">>,
): TextSpan[] {
  const out: TextSpan[] = [];
  let cursor = 0;
  for (const span of spans) {
    const len = span.text.length;
    const spanStart = cursor;
    const spanEnd = cursor + len;
    cursor = spanEnd;
    if (spanEnd <= start || spanStart >= end) {
      out.push(span);
      continue;
    }
    if (spanStart < start) {
      out.push({ ...span, text: span.text.slice(0, start - spanStart) });
    }
    const midStart = Math.max(0, start - spanStart);
    const midEnd = Math.min(len, end - spanStart);
    out.push({ ...span, ...patch, text: span.text.slice(midStart, midEnd) });
    if (spanEnd > end) {
      out.push({ ...span, text: span.text.slice(end - spanStart) });
    }
  }
  return normalizeSpans(out);
}

function updateSpansForTextChange(oldSpans: TextSpan[], newText: string): TextSpan[] {
  const safeSpans = oldSpans.length > 0 ? oldSpans : [{ text: "" }];
  const oldText = safeSpans.map((s) => s.text).join("");
  if (oldText === newText) return safeSpans;

  let prefix = 0;
  const minLen = Math.min(oldText.length, newText.length);
  while (prefix < minLen && oldText[prefix] === newText[prefix]) prefix++;

  let suffix = 0;
  while (
    suffix < oldText.length - prefix &&
    suffix < newText.length - prefix &&
    oldText[oldText.length - 1 - suffix] === newText[newText.length - 1 - suffix]
  ) {
    suffix++;
  }

  const removeEnd = oldText.length - suffix;
  const inserted = newText.slice(prefix, newText.length - suffix);

  // Pick the style of the span at the insertion point so new characters/newlines inherit nicely
  let cursor = 0;
  let inheritStyle: Omit<TextSpan, "text"> = {};
  for (const s of safeSpans) {
    const start = cursor;
    const end = cursor + s.text.length;
    if (prefix <= end) {
      const { text: _t, ...rest } = s;
      inheritStyle = rest;
      break;
    }
    if (start < end) {
      const { text: _t, ...rest } = s;
      inheritStyle = rest;
    }
    cursor = end;
  }

  const out: TextSpan[] = [];
  cursor = 0;
  let insertedDone = false;

  for (const s of safeSpans) {
    const start = cursor;
    const end = cursor + s.text.length;
    cursor = end;
    const { text: _t, ...style } = s;

    if (end < prefix) {
      out.push(s);
    } else if (start > removeEnd) {
      if (!insertedDone && inserted) {
        out.push({ ...inheritStyle, text: inserted });
        insertedDone = true;
      }
      out.push(s);
    } else {
      const before = start < prefix ? s.text.slice(0, prefix - start) : "";
      const after = end > removeEnd ? s.text.slice(removeEnd - start) : "";
      if (before) out.push({ ...style, text: before });
      if (!insertedDone && inserted) {
        out.push({ ...inheritStyle, text: inserted });
        insertedDone = true;
      }
      if (after) out.push({ ...style, text: after });
    }
  }

  if (!insertedDone && inserted) {
    out.push({ ...inheritStyle, text: inserted });
  }
  return normalizeSpans(out);
}

function isMapping(value: unknown): value is ConfigMapping {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getValue(config: ShirtConfig, path: string, fallback: FieldValue): FieldValue {
  let value: unknown = config;
  for (const key of path.split(".")) {
    if (!isMapping(value)) return fallback;
    value = value[key];
  }
  if (value === undefined) return fallback;
  return value as FieldValue;
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function normalizedHex(value: string): string {
  if (/^#[\da-f]{3}$/i.test(value)) {
    return "#" + [...value.slice(1)].map((digit) => digit + digit).join("");
  }
  return value.slice(0, 7);
}

function hexToHsl(hex: string): number[] {
  const rgb = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255);
  const [red, green, blue] = rgb;
  const max = Math.max(...rgb);
  const min = Math.min(...rgb);
  const delta = max - min;
  const lightness = (max + min) / 2;
  let hue = 0;
  let saturation = 0;
  if (delta !== 0) {
    saturation = delta / (1 - Math.abs(2 * lightness - 1));
    if (max === red) hue = ((green - blue) / delta) % 6;
    else if (max === green) hue = (blue - red) / delta + 2;
    else hue = (red - green) / delta + 4;
  }
  return [(hue * 60 + 360) % 360, saturation * 100, lightness * 100];
}

function hslToHex(hue: number, saturation: number, lightness: number): string {
  const s = saturation / 100;
  const l = lightness / 100;
  const amplitude = s * Math.min(l, 1 - l);
  const channels = [0, 8, 4].map((offset) => {
    const segment = (offset + hue / 30) % 12;
    const value = l - amplitude * Math.max(-1, Math.min(segment - 3, 9 - segment, 1));
    return Math.round(value * 255).toString(16).padStart(2, "0");
  });
  return "#" + channels.join("").toUpperCase();
}

export class VisualEditor {
  private readonly fields = document.getElementById("design-fields") as HTMLFieldSetElement;
  private readonly status = document.getElementById("visual-editor-status") as HTMLElement;
  private readonly statusText = document.getElementById("visual-editor-status-text") as HTMLElement;
  private readonly bindings: FieldBinding[] = [];
  private readonly assetSelects: HTMLSelectElement[] = [];
  private readonly latestAssets = new Map<string, LoadedAsset>();
  private readonly zoneStatusEls = new Map<string, HTMLElement>();
  private readonly zoneButtonDots = new Map<string, HTMLElement>();

  constructor(
    private readonly readJson: () => string,
    private readonly onChange: (text: string) => void,
    private readonly onCamera: (preset: CameraPreset) => void,
  ) {
    document.getElementById("design-form")!.addEventListener("submit", (event) => event.preventDefault());
    this.buildDesignDetails();
    this.buildColors();
    this.buildPlacements();
  }

  sync(config: ShirtConfig | null): void {
    this.fields.disabled = config === null;
    this.status.hidden = config !== null;
    if (!config) {
      this.statusText.textContent = "Fix the errors in shirt.json to continue using the visual editor. Your last preview is kept.";
      return;
    }
    for (const binding of this.bindings) binding.sync(config);
  }

  updateZoneIssues(issues: ValidationIssue[]): void {
    for (const [zone, el] of this.zoneStatusEls) {
      const zoneIssues = issues.filter((issue) => issue.path.includes(`placements.${zone}`));
      const errors = zoneIssues.filter((issue) => issue.level === "error").length;
      const warnings = zoneIssues.filter((issue) => issue.level === "warning").length;
      const dot = this.zoneButtonDots.get(zone);
      if (dot) {
        dot.className = "zone-btn-dot";
        dot.hidden = errors === 0 && warnings === 0;
        if (errors > 0) dot.classList.add("is-error");
        else if (warnings > 0) dot.classList.add("is-warning");
      }
      el.className = "zone-status-pill";
      if (errors > 0) {
        el.classList.add("is-error");
        el.textContent = `${errors} error${errors > 1 ? "s" : ""}`;
        el.hidden = false;
      } else if (warnings > 0) {
        el.classList.add("is-warning");
        el.textContent = `${warnings} warning${warnings > 1 ? "s" : ""}`;
        el.hidden = false;
      } else {
        el.textContent = "";
        el.hidden = true;
      }
    }
  }

  updateAssets(assets: Map<string, LoadedAsset>): void {
    this.latestAssets.clear();
    for (const [k, v] of assets) this.latestAssets.set(k, v);
    for (const select of this.assetSelects) {
      this.populateAssetSelect(select, select.value);
    }
  }

  private populateAssetSelect(select: HTMLSelectElement, currentValue: string): void {
    select.replaceChildren(new Option("No image", ""));
    for (const path of this.latestAssets.keys()) {
      select.add(new Option(path.split("/").pop() || path, path));
    }
    if (currentValue && !this.latestAssets.has(currentValue)) {
      select.add(new Option(`${currentValue} (referenced in JSON)`, currentValue));
    }
    select.value = currentValue;
  }

  private write(path: string, value: FieldValue): void {
    this.writeChanges([[path, value]]);
  }

  private writeChanges(changes: [string, FieldValue][]): void {
    try {
      const document: unknown = JSON.parse(this.readJson());
      if (!isMapping(document)) throw new Error("The JSON root must be an object.");
      for (const [path, value] of changes) {
        const keys = path.split(".");
        let parent: ConfigMapping = document;
        for (const key of keys.slice(0, -1)) {
          if (parent[key] === undefined || parent[key] === null) parent[key] = {};
          if (!isMapping(parent[key])) throw new Error(`Correct ${key} in shirt.json first.`);
          parent = parent[key];
        }
        parent[keys[keys.length - 1]] = value;
        if (path === "placements.front_left_chest.asset" && parent.type === undefined) parent.type = "image";
      }
      this.onChange(JSON.stringify(document, null, 2) + "\n");
    } catch (error) {
      this.fields.disabled = true;
      this.status.hidden = false;
      this.statusText.textContent = error instanceof Error ? error.message : "Check shirt.json before editing.";
    }
  }

  private section(title: string, open = true): { content: HTMLElement; meta: HTMLElement } {
    const details = element("details", "control-section");
    details.open = open;
    const summary = element("summary", "section-title");
    summary.append(element("span", "section-label", title));
    const meta = element("span", "section-meta");
    summary.append(meta);
    details.append(summary);
    const content = element("div", "section-content");
    details.append(content);
    this.fields.append(details);
    return { content, meta };
  }

  private labeledField(parent: HTMLElement, title: string, path: string): { row: HTMLElement; id: string } {
    const row = element("div", "design-field");
    const id = `field-${path.replaceAll(".", "-")}`;
    const label = element("label", "field-label", title);
    label.htmlFor = id;
    row.append(label);
    parent.append(row);
    return { row, id };
  }

  private textField(
    parent: HTMLElement,
    title: string,
    path: string,
    fallback = "",
    authors = false,
    options?: { placeholder?: string; required?: boolean },
  ): void {
    const { row, id } = this.labeledField(parent, title, path);
    const input = element("input", "design-input");
    input.type = "text";
    input.id = id;
    if (options?.placeholder) input.placeholder = options.placeholder;
    if (options?.required) {
      input.required = true;
      const label = row.querySelector("label");
      if (label) {
        const star = element("span", "field-required", " *");
        star.title = "Required";
        label.append(star);
      }
    }
    input.addEventListener("input", () => {
      const value = authors ? input.value.split(",").map((author) => author.trim()).filter(Boolean) : input.value;
      this.write(path, value);
    });
    row.append(input);
    this.bindings.push({ sync: (config) => {
      const value = getValue(config, path, fallback);
      const text = Array.isArray(value) ? value.join(", ") : String(value ?? "");
      // Preserve the caret and unfinished author separators while typing.
      if (document.activeElement !== input && input.value !== text) input.value = text;
    } });
  }

  private numberField(parent: HTMLElement, title: string, path: string, fallback: number, min?: number, max?: number, step = "1"): HTMLInputElement {
    const { row, id } = this.labeledField(parent, title, path);
    const input = element("input", "design-input");
    input.type = "number";
    input.id = id;
    input.step = step;
    if (min !== undefined) input.min = String(min);
    if (max !== undefined) input.max = String(max);
    input.addEventListener("input", () => {
      if (input.value !== "" && input.validity.valid && Number.isFinite(input.valueAsNumber)) this.write(path, input.valueAsNumber);
    });
    input.addEventListener("change", () => {
      if (!input.validity.valid) input.reportValidity();
    });
    row.append(input);
    this.bindings.push({ sync: (config) => {
      const value = String(getValue(config, path, fallback));
      if (document.activeElement !== input && input.value !== value) input.value = value;
    } });
    return input;
  }

  private colorField(parent: HTMLElement, title: string, path: string, fallback: string): void {
    const { row, id } = this.labeledField(parent, title, path);
    const controls = element("div", "color-inputs");
    const picker = element("input", "color-picker");
    picker.type = "color";
    picker.id = id;
    const hex = element("input", "design-input hex-input");
    hex.type = "text";
    hex.setAttribute("aria-label", `${title} hex code`);
    hex.pattern = "#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})";
    hex.spellcheck = false;
    hex.addEventListener("input", () => {
      if (hex.value && hex.validity.valid) this.write(path, hex.value);
    });
    hex.addEventListener("change", () => { if (!hex.validity.valid) hex.reportValidity(); });
    picker.addEventListener("input", () => this.write(path, picker.value.toUpperCase()));
    controls.append(picker, hex);
    row.append(controls);

    const fineTune = element("details", "color-tune");
    fineTune.append(element("summary", "", "Color sliders"));
    row.append(fineTune);
    let hsl = hexToHsl(normalizedHex(fallback));
    let lastColor = "";
    const sliders = ["Hue", "Saturation", "Lightness"].map((label, index) => {
      const sliderRow = element("label", "color-slider-row");
      const name = element("span", "", label);
      const slider = element("input", index === 0 ? "color-hue" : "");
      slider.type = "range";
      slider.min = "0";
      slider.max = index === 0 ? "360" : "100";
      slider.step = "1";
      slider.setAttribute("aria-label", `${title} ${label.toLowerCase()}`);
      const output = element("output");
      slider.addEventListener("input", () => {
        hsl[index] = slider.valueAsNumber;
        lastColor = hslToHex(hsl[0], hsl[1], hsl[2]);
        this.write(path, lastColor);
      });
      sliderRow.append(name, slider, output);
      fineTune.append(sliderRow);
      return { slider, output };
    });
    this.bindings.push({ sync: (config) => {
      const color = String(getValue(config, path, fallback));
      const normalized = normalizedHex(/^#([\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(color) ? color : fallback);
      if (color.toUpperCase() !== lastColor.toUpperCase()) {
        hsl = hexToHsl(normalized);
        lastColor = color;
      }
      picker.value = normalized;
      if (document.activeElement !== hex) hex.value = color;
      sliders.forEach(({ slider, output }, index) => {
        if (document.activeElement !== slider) slider.value = String(Math.round(hsl[index]));
        output.value = `${Math.round(hsl[index])}${index === 0 ? "°" : "%"}`;
      });
    } });
  }

  private offsets(parent: HTMLElement, path: string, showHelp = true): void {
    const grid = element("div", "field-grid");
    parent.append(grid);
    this.numberField(grid, "X position (px)", `${path}.offset.x`, 0, undefined, undefined, "any");
    this.numberField(grid, "Y position (px)", `${path}.offset.y`, 0, undefined, undefined, "any");
    if (showHelp) {
      parent.append(element("p", "field-help", "0, 0 is the default placement. Positive Y moves up; negative Y moves down."));
    }
  }

  private transformFields(parent: HTMLElement, path: string, zoneNote?: string): void {
    const details = element("details", "transform-details");
    const summary = element("summary", "transform-summary");
    summary.append(element("span", "section-label", "Position & rotation"));
    const meta = element("span", "section-meta");
    summary.append(meta);
    const body = element("div", "transform-body");
    details.append(summary, body);
    parent.append(details);

    if (zoneNote) body.append(element("p", "field-help transform-note", zoneNote));
    this.offsets(body, path);
    this.numberField(body, "Scale (1 = original size)", `${path}.scale`, 1, 0.05, 5, "0.05");

    const rotationFieldset = element("fieldset", "rotation-fieldset");
    rotationFieldset.append(element("legend", "field-label", "Rotation (°)"));
    const rotation = element("div", "rotation-control");
    const sliderWrap = element("div", "rotation-slider");
    const slider = element("input");
    slider.id = `rotation-${path}`;
    slider.type = "range";
    slider.min = "-180";
    slider.max = "180";
    slider.step = "1";
    slider.setAttribute("aria-label", "Rotation slider");
    const limits = element("div", "range-limits");
    limits.append(element("span", "", "−180°"), element("span", "", "180°"));
    sliderWrap.append(slider, limits);
    rotation.append(sliderWrap);
    const degrees = element("input", "design-input");
    degrees.type = "number";
    degrees.id = `field-${path.replaceAll(".", "-")}-rotation`;
    degrees.step = "any";
    degrees.setAttribute("aria-label", "Degrees");
    degrees.addEventListener("input", () => {
      if (degrees.value !== "" && degrees.validity.valid && Number.isFinite(degrees.valueAsNumber)) {
        this.write(`${path}.rotation`, degrees.valueAsNumber);
      }
    });
    degrees.addEventListener("change", () => {
      if (!degrees.validity.valid) degrees.reportValidity();
    });
    rotation.append(degrees);
    rotationFieldset.append(rotation);
    body.append(rotationFieldset);

    const writeRotation = (value: number): void => {
      slider.value = String(value);
      this.write(`${path}.rotation`, value);
    };
    slider.addEventListener("input", () => writeRotation(slider.valueAsNumber));
    this.bindings.push({ sync: (config) => {
      const ox = Number(getValue(config, `${path}.offset.x`, 0));
      const oy = Number(getValue(config, `${path}.offset.y`, 0));
      const scale = Number(getValue(config, `${path}.scale`, 1));
      const angle = Number(getValue(config, `${path}.rotation`, 0));
      const angleText = String(angle);
      if (document.activeElement !== degrees && degrees.value !== angleText) degrees.value = angleText;
      const normalized = angle >= -180 && angle <= 180 ? angle : ((angle + 180) % 360 + 360) % 360 - 180;
      if (document.activeElement !== slider) slider.value = String(normalized);
      slider.setAttribute("aria-valuetext", `${angle} degrees`);
      degrees.title = "Rotation in degrees; 0 keeps the original orientation";

      const parts: string[] = [];
      if (ox !== 0 || oy !== 0) parts.push(`${ox}, ${oy}px`);
      if (scale !== 1) parts.push(`${scale}×`);
      if (angle !== 0) parts.push(`${angle}°`);
      meta.textContent = parts.length > 0 ? parts.join(" · ") : "Default";
      meta.classList.toggle("is-adjusted", parts.length > 0);
    } });
    const reset = element("button", "btn-link placement-reset", "Reset position, scale & rotation");
    reset.type = "button";
    reset.addEventListener("click", () => {
      this.writeChanges([
        [`${path}.offset`, { x: 0, y: 0 }],
        [`${path}.scale`, 1],
        [`${path}.rotation`, 0],
      ]);
    });
    body.append(reset);
  }

  private buildDesignDetails(): void {
    const { content, meta } = this.section("Design details", false);
    this.textField(content, "Class name", "meta.class_name", "", false, {
      placeholder: "e.g., Class A",
      required: true,
    });
    this.textField(content, "Design name", "meta.design_name", "", false, {
      placeholder: "e.g., Classic Navy Trim",
      required: true,
    });
    this.textField(content, "Authors (separate with commas)", "meta.authors", "", true, {
      placeholder: "e.g., Alice, Bob",
      required: true,
    });
    this.bindings.push({ sync: (config) => {
      const className = String(getValue(config, "meta.class_name", "") ?? "").trim();
      const designName = String(getValue(config, "meta.design_name", "") ?? "").trim();
      const summary = [className, designName].filter(Boolean).join(" · ");
      meta.textContent = summary || "Required";
      meta.classList.toggle("is-adjusted", !className || !designName);
    } });
  }

  private buildColors(): void {
    const { content } = this.section("Shirt colors");
    const primaryGrid = element("div", "shirt-color-grid");
    content.append(primaryGrid);
    this.colorField(primaryGrid, "Body", "colors.body", "#F5F5F0");
    this.colorField(primaryGrid, "Collar / trim", "colors.collar", "#1B2A4A");

    // Separate collar & trim toggle (not implemented on current single-material GLB)
    const splitRow = element("label", "toggle-row split-trim-row");
    const splitCheckbox = element("input");
    splitCheckbox.type = "checkbox";
    splitCheckbox.id = "toggle-separate-collar-trim";
    splitCheckbox.disabled = true;
    const splitLabel = element("span", "", "Separate collar & trim");
    const pendingTag = element("span", "status-chip-pending", "Not implemented yet");
    splitRow.append(splitCheckbox, splitLabel, pendingTag);
    content.append(splitRow);
    content.append(element("p", "field-help split-trim-note", "Requires splitting the collar and trim materials in the 3D model."));

    // Procedural body color gradient controls
    const gradBox = element("div", "gradient-box");
    const gradToggleRow = element("label", "toggle-row");
    const gradCheckbox = element("input");
    gradCheckbox.type = "checkbox";
    gradCheckbox.id = "field-colors-body_gradient-enabled";
    gradToggleRow.append(gradCheckbox, element("span", "", "Body color gradient"));
    gradBox.append(gradToggleRow);

    const gradBody = element("div", "gradient-body");
    gradBody.hidden = true;
    const gradPreview = element("div", "gradient-preview");
    gradBody.append(gradPreview);

    const stopsLabel = element("p", "field-label", "Extra color stops (after Body)");
    gradBody.append(stopsLabel);
    const stopsList = element("div", "gradient-stops-list");
    gradBody.append(stopsList);

    const addStopBtn = element("button", "preset-chip gradient-add-btn", "+ Add color stop");
    addStopBtn.type = "button";
    gradBody.append(addStopBtn);

    // Single multi-knob gradient distribution slider (0–100% across [Body, ...extras])
    const distHeader = element("div", "gradient-dist-header");
    distHeader.append(element("span", "field-label", "Distribution"));
    const evenDistBtn = element("button", "btn-link gradient-even-btn", "Even");
    evenDistBtn.type = "button";
    distHeader.append(evenDistBtn);

    const multiTrackWrap = element("div", "gradient-multi-wrap");
    const multiTrack = element("div", "gradient-multi-track");
    const knobsLayer = element("div", "gradient-multi-knobs");
    multiTrackWrap.append(multiTrack, knobsLayer);
    const distReadout = element("p", "gradient-dist-readout");
    gradBody.append(distHeader, multiTrackWrap, distReadout);

    const evenPositions = (totalCount: number): number[] =>
      totalCount <= 1
        ? [0]
        : Array.from({ length: totalCount }, (_, i) => Math.round((i / (totalCount - 1)) * 100));

    let currentBodyHex = "#F5F5F0";
    let currentStops: string[] = ["#1B2A4A"];
    let currentPositions: number[] = [0, 100];

    const updateDistReadout = (positions: number[]): void => {
      distReadout.textContent = positions
        .map((p, i) => `${i === 0 ? "Body" : `S${i + 1}`} ${Math.round(p)}%`)
        .join(" · ");
    };

    const updateMultiTrackGradient = (bodyHex: string, stops: string[], positions: number[]): void => {
      const sorted = [bodyHex, ...stops]
        .map((hex, i) => ({ hex, pos: positions[i] ?? 0 }))
        .sort((a, b) => a.pos - b.pos)
        .map(({ hex, pos }) => `${hex} ${Math.round(pos)}%`)
        .join(", ");
      multiTrack.style.background = `linear-gradient(90deg, ${sorted})`;
    };

    const renderDistribution = (positions: number[], bodyHex = currentBodyHex, stops = currentStops): void => {
      currentPositions = positions.slice();
      knobsLayer.replaceChildren();
      const colors = [bodyHex, ...stops];
      currentPositions.forEach((pct, index) => {
        const knob = element("button", "gradient-knob");
        knob.type = "button";
        knob.role = "slider";
        knob.setAttribute("aria-label", `${index === 0 ? "Body" : `Gradient stop ${index + 1}`} position`);
        knob.setAttribute("aria-valuemin", "0");
        knob.setAttribute("aria-valuemax", "100");
        knob.setAttribute("aria-valuenow", String(Math.round(pct)));
        knob.style.left = `${Math.max(0, Math.min(100, pct))}%`;
        knob.style.backgroundColor = normalizedHex(/^#([\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(colors[index] || "") ? colors[index] : "#1B2A4A");
        knob.title = `${index === 0 ? "Body" : `Stop ${index + 1}`}: ${Math.round(pct)}% (drag or use arrow keys)`;

        const commitPos = (nextPct: number): void => {
          const clamped = Math.max(0, Math.min(100, Math.round(nextPct)));
          const next = currentPositions.slice();
          next[index] = clamped;
          currentPositions = next;
          knob.style.left = `${clamped}%`;
          knob.setAttribute("aria-valuenow", String(clamped));
          knob.title = `${index === 0 ? "Body" : `Stop ${index + 1}`}: ${clamped}% (drag or use arrow keys)`;
          updateMultiTrackGradient(currentBodyHex, currentStops, next);
          updateDistReadout(next);
          this.write("colors.body_gradient.positions", next);
        };

        const moveAtPointer = (event: PointerEvent): void => {
          const bounds = multiTrack.getBoundingClientRect();
          if (bounds.width <= 0) return;
          const pctFromX = ((event.clientX - bounds.left) / bounds.width) * 100;
          commitPos(pctFromX);
        };

        knob.addEventListener("pointerdown", (event) => {
          if (event.button !== 0 || this.fields.disabled) return;
          event.preventDefault();
          knob.focus();
          knob.setPointerCapture(event.pointerId);
          moveAtPointer(event);
        });
        knob.addEventListener("pointermove", (event) => {
          if (knob.hasPointerCapture(event.pointerId)) moveAtPointer(event);
        });
        knob.addEventListener("keydown", (event) => {
          const step = event.shiftKey ? 5 : 1;
          if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
            event.preventDefault();
            commitPos(currentPositions[index] - step);
          } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
            event.preventDefault();
            commitPos(currentPositions[index] + step);
          } else if (event.key === "Home") {
            event.preventDefault();
            commitPos(0);
          } else if (event.key === "End") {
            event.preventDefault();
            commitPos(100);
          }
        });

        knobsLayer.append(knob);
      });
      updateMultiTrackGradient(bodyHex, stops, currentPositions);
      updateDistReadout(currentPositions);
    };
    renderDistribution(currentPositions);

    evenDistBtn.addEventListener("click", () => {
      this.write("colors.body_gradient.positions", evenPositions(1 + currentStops.length));
    });
    const renderStops = (stops: string[]): void => {
      currentStops = stops.length > 0 ? stops.slice(0, 4) : ["#1B2A4A"];
      stopsList.replaceChildren();
      currentStops.forEach((hex, index) => {
        const stopRow = element("div", "gradient-stop-row");
        const stopName = element("span", "gradient-stop-label", `Stop ${index + 2}`);
        const picker = element("input", "color-picker");
        picker.type = "color";
        picker.value = normalizedHex(/^#([\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(hex) ? hex : "#1B2A4A");
        picker.setAttribute("aria-label", `Gradient stop ${index + 2} color`);
        const hexInput = element("input", "design-input hex-input");
        hexInput.type = "text";
        hexInput.value = hex;
        hexInput.pattern = "#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})";
        hexInput.spellcheck = false;
        hexInput.setAttribute("aria-label", `Gradient stop ${index + 2} hex code`);

        const commitStop = (value: string): void => {
          const next = currentStops.slice();
          next[index] = value;
          this.write("colors.body_gradient.stops", next);
        };
        picker.addEventListener("input", () => commitStop(picker.value.toUpperCase()));
        hexInput.addEventListener("input", () => {
          if (hexInput.value && hexInput.validity.valid) commitStop(hexInput.value.toUpperCase());
        });

        const removeBtn = element("button", "gradient-stop-remove", "×");
        removeBtn.type = "button";
        removeBtn.title = `Remove stop ${index + 2}`;
        removeBtn.setAttribute("aria-label", `Remove gradient stop ${index + 2}`);
        removeBtn.disabled = currentStops.length <= 1;
        removeBtn.addEventListener("click", () => {
          if (currentStops.length <= 1) return;
          const next = currentStops.filter((_, i) => i !== index);
          this.writeChanges([
            ["colors.body_gradient.stops", next],
            ["colors.body_gradient.positions", evenPositions(1 + next.length)],
          ]);
        });

        stopRow.append(stopName, picker, hexInput, removeBtn);
        stopsList.append(stopRow);
      });
      addStopBtn.disabled = currentStops.length >= 4;
      addStopBtn.textContent = currentStops.length >= 4 ? "Max 5 colors reached" : "+ Add color stop";
    };
    renderStops(currentStops);

    addStopBtn.addEventListener("click", () => {
      if (currentStops.length >= 4) return;
      const fallbackColors = ["#1B2A4A", "#0F766E", "#B45309", "#111827"];
      const nextColor = fallbackColors[currentStops.length % fallbackColors.length];
      const nextStops = [...currentStops, nextColor];
      this.writeChanges([
        ["colors.body_gradient.stops", nextStops],
        ["colors.body_gradient.positions", evenPositions(1 + nextStops.length)],
      ]);
    });

    const angleRow = element("label", "gradient-angle-row");
    angleRow.htmlFor = "field-colors-body_gradient-angle";
    const angleLabel = element("span", "field-label", "Orientation");
    const angleSlider = element("input");
    angleSlider.type = "range";
    angleSlider.id = angleRow.htmlFor;
    angleSlider.min = "-180";
    angleSlider.max = "180";
    angleSlider.step = "1";
    const angleOut = element("output", "gradient-angle-out");
    angleRow.append(angleLabel, angleSlider, angleOut);
    gradBody.append(angleRow);

    const presetRow = element("div", "gradient-presets");
    for (const [label, angle] of [["Top → Bottom", 0], ["Left → Right", 90], ["Diagonal", 45]] as const) {
      const btn = element("button", "preset-chip", label);
      btn.type = "button";
      btn.addEventListener("click", () => {
        this.write("colors.body_gradient.angle", angle);
      });
      presetRow.append(btn);
    }
    gradBody.append(presetRow);

    // Optional extra gradient layers with independent orientation & blend opacity
    const layersWrap = element("div", "gradient-layers");
    gradBody.append(layersWrap);
    const layersList = element("div", "gradient-layers-list");
    const addLayerBtn = element("button", "preset-chip gradient-add-btn", "+ Add gradient layer");
    addLayerBtn.type = "button";
    layersWrap.append(layersList, addLayerBtn);

    let currentLayers: GradientLayer[] = [];
    const renderLayers = (layers: GradientLayer[]): void => {
      currentLayers = layers.slice(0, 2).map((l) => ({
        angle: Number.isFinite(l.angle) ? l.angle : 90,
        opacity: Number.isFinite(l.opacity) ? l.opacity : 0.5,
        stops: Array.isArray(l.stops) && l.stops.length >= 2 ? [l.stops[0], l.stops[1]] : ["#0F766E", "#1B2A4A"],
      }));
      layersList.replaceChildren();
      currentLayers.forEach((layer, idx) => {
        const box = element("div", "gradient-layer-card");
        const header = element("div", "gradient-layer-header");
        header.append(element("span", "gradient-layer-title", `Gradient layer ${idx + 2}`));
        const remove = element("button", "gradient-stop-remove", "×");
        remove.type = "button";
        remove.title = `Remove gradient layer ${idx + 2}`;
        remove.setAttribute("aria-label", `Remove gradient layer ${idx + 2}`);
        remove.addEventListener("click", () => {
          const next = currentLayers.filter((_, i) => i !== idx);
          this.write("colors.body_gradient.layers", next);
        });
        header.append(remove);

        const preview = element("div", "gradient-preview layer-preview");
        preview.style.background = `linear-gradient(${180 - layer.angle}deg, ${layer.stops[0]}, ${layer.stops[1]})`;
        box.append(header, preview);

        const colorPair = element("div", "gradient-layer-colors");
        [0, 1].forEach((stopIdx) => {
          const cell = element("div", "gradient-stop-row layer-stop-row");
          const picker = element("input", "color-picker");
          picker.type = "color";
          picker.value = normalizedHex(/^#([\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(layer.stops[stopIdx]) ? layer.stops[stopIdx] : "#0F766E");
          picker.setAttribute("aria-label", `Layer ${idx + 2} color ${stopIdx + 1}`);
          const hexInput = element("input", "design-input hex-input");
          hexInput.type = "text";
          hexInput.value = layer.stops[stopIdx];
          hexInput.pattern = "#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})";
          hexInput.spellcheck = false;
          hexInput.setAttribute("aria-label", `Layer ${idx + 2} hex ${stopIdx + 1}`);
          const commitColor = (val: string): void => {
            const next = currentLayers.map((item, i) => i === idx
              ? { ...item, stops: item.stops.map((c, si) => (si === stopIdx ? val : c)) }
              : item);
            this.write("colors.body_gradient.layers", next);
          };
          picker.addEventListener("input", () => commitColor(picker.value.toUpperCase()));
          hexInput.addEventListener("input", () => {
            if (hexInput.value && hexInput.validity.valid) commitColor(hexInput.value.toUpperCase());
          });
          cell.append(picker, hexInput);
          colorPair.append(cell);
        });
        box.append(colorPair);

        const lAngleRow = element("label", "gradient-angle-row");
        const lAngleSlider = element("input");
        lAngleSlider.type = "range";
        lAngleSlider.min = "-180";
        lAngleSlider.max = "180";
        lAngleSlider.step = "1";
        lAngleSlider.value = String(layer.angle);
        const lAngleOut = element("output", "gradient-angle-out", `${Math.round(layer.angle)}°`);
        lAngleSlider.addEventListener("input", () => {
          const val = lAngleSlider.valueAsNumber;
          lAngleOut.value = `${val}°`;
          const next = currentLayers.map((item, i) => (i === idx ? { ...item, angle: val } : item));
          this.write("colors.body_gradient.layers", next);
        });
        lAngleRow.append(element("span", "field-label", "Orientation"), lAngleSlider, lAngleOut);

        const lOpacityRow = element("label", "gradient-angle-row");
        const lOpacitySlider = element("input");
        lOpacitySlider.type = "range";
        lOpacitySlider.min = "0.1";
        lOpacitySlider.max = "1";
        lOpacitySlider.step = "0.05";
        lOpacitySlider.value = String(layer.opacity ?? 0.5);
        const lOpacityOut = element("output", "gradient-angle-out", `${Math.round((layer.opacity ?? 0.5) * 100)}%`);
        lOpacitySlider.addEventListener("input", () => {
          const val = lOpacitySlider.valueAsNumber;
          lOpacityOut.value = `${Math.round(val * 100)}%`;
          const next = currentLayers.map((item, i) => (i === idx ? { ...item, opacity: val } : item));
          this.write("colors.body_gradient.layers", next);
        });
        lOpacityRow.append(element("span", "field-label", "Blend"), lOpacitySlider, lOpacityOut);

        box.append(lAngleRow, lOpacityRow);
        layersList.append(box);
      });
      addLayerBtn.disabled = currentLayers.length >= 2;
      addLayerBtn.textContent = currentLayers.length >= 2 ? "Max 3 layers reached" : "+ Add gradient layer";
    };
    renderLayers(currentLayers);

    addLayerBtn.addEventListener("click", () => {
      if (currentLayers.length >= 2) return;
      const defaultLayer: GradientLayer = currentLayers.length === 0
        ? { angle: 90, opacity: 0.5, stops: ["#0F766E", "#1B2A4A"] }
        : { angle: 45, opacity: 0.4, stops: ["#B45309", "#111827"] };
      this.write("colors.body_gradient.layers", [...currentLayers, defaultLayer]);
    });

    gradCheckbox.addEventListener("change", () => {
      this.writeChanges([
        ["colors.body_gradient.enabled", gradCheckbox.checked],
        ["colors.body_gradient.stops", currentStops],
        ["colors.body_gradient.angle", Number(angleSlider.value) || 0],
      ]);
    });
    angleSlider.addEventListener("input", () => {
      angleOut.value = `${angleSlider.value}°`;
      this.write("colors.body_gradient.angle", angleSlider.valueAsNumber);
    });

    gradBox.append(gradBody);
    content.append(gradBox);

    // Remaining trim colors (cuffs removed from schema & UI)
    const trimDetails = element("details", "trim-colors-details");
    const trimSummary = element("summary", "trim-colors-summary");
    trimSummary.append(element("span", "section-label", "More trim colors"));
    const dots = element("span", "color-dots");
    const trimDefs = [
      ["Placket", "placket", "#1B2A4A"],
      ["Buttons", "buttons", "#FFFFFF"],
    ] as const;
    const dotEls = trimDefs.map(([label]) => {
      const dot = element("span", "color-dot");
      dot.title = label;
      dots.append(dot);
      return dot;
    });
    trimSummary.append(dots);
    const trimGrid = element("div", "shirt-color-grid trim-color-grid");
    trimDetails.append(trimSummary, trimGrid);
    content.append(trimDetails);

    for (const [label, key, fallback] of trimDefs) {
      this.colorField(trimGrid, label, `colors.${key}`, fallback);
    }

    this.bindings.push({ sync: (config) => {
      const bodyHex = String(getValue(config, "colors.body", "#F5F5F0"));
      const enabled = Boolean(getValue(config, "colors.body_gradient.enabled", false));
      const rawStops = getValue(config, "colors.body_gradient.stops", null);
      const legacyEnd = String(getValue(config, "colors.body_gradient.color_end", "") ?? "");
      const stops = Array.isArray(rawStops) && rawStops.length > 0
        ? rawStops.slice(0, 4).map((s) => String(s))
        : [legacyEnd || "#1B2A4A"];
      const angle = Number(getValue(config, "colors.body_gradient.angle", 0));

      const rawPositions = getValue(config, "colors.body_gradient.positions", null);
      const totalCount = 1 + stops.length;
      const fallbackPositions = evenPositions(totalCount);
      const positions = Array.isArray(rawPositions) && rawPositions.length === totalCount
        ? rawPositions.map((p, i) => (typeof p === "number" && Number.isFinite(p) ? Math.max(0, Math.min(100, p)) : fallbackPositions[i]))
        : fallbackPositions;

      gradCheckbox.checked = enabled;
      gradBody.hidden = !enabled;
      if (document.activeElement !== angleSlider) angleSlider.value = String(angle);
      angleOut.value = `${Math.round(angle)}°`;
      const previewStops = [bodyHex, ...stops]
        .map((hex, i) => ({ hex, pos: positions[i] }))
        .sort((a, b) => a.pos - b.pos)
        .map(({ hex, pos }) => `${hex} ${Math.round(pos)}%`)
        .join(", ");
      gradPreview.style.background = `linear-gradient(${180 - angle}deg, ${previewStops})`;

      currentBodyHex = bodyHex;
      currentStops = stops;
      if (positions.length !== knobsLayer.children.length) {
        renderDistribution(positions, bodyHex, stops);
      } else {
        currentPositions = positions;
        const colors = [bodyHex, ...stops];
        positions.forEach((pct, index) => {
          const knob = knobsLayer.children[index] as HTMLButtonElement | undefined;
          if (!knob) return;
          if (document.activeElement !== knob) {
            knob.style.left = `${Math.max(0, Math.min(100, pct))}%`;
            knob.setAttribute("aria-valuenow", String(Math.round(pct)));
            knob.title = `${index === 0 ? "Body" : `Stop ${index + 1}`}: ${Math.round(pct)}% (drag or use arrow keys)`;
          }
          knob.style.backgroundColor = normalizedHex(/^#([\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(colors[index] || "") ? colors[index] : "#1B2A4A");
        });
        updateMultiTrackGradient(bodyHex, stops, positions);
        updateDistReadout(positions);
      }

      // Rebuild stop rows only when count changes; otherwise update in place so drags stay smooth
      if (stops.length !== stopsList.children.length) {
        renderStops(stops);
      } else {
        currentStops = stops;
        stops.forEach((hex, index) => {
          const row = stopsList.children[index];
          const picker = row?.querySelector('input[type="color"]') as HTMLInputElement | null;
          const hexInput = row?.querySelector('input[type="text"]') as HTMLInputElement | null;
          const normalized = normalizedHex(/^#([\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(hex) ? hex : "#1B2A4A");
          if (picker && document.activeElement !== picker) picker.value = normalized;
          if (hexInput && document.activeElement !== hexInput && hexInput.value !== hex) hexInput.value = hex;
        });
      }

      const rawLayers = getValue(config, "colors.body_gradient.layers", null);
      const layers: GradientLayer[] = Array.isArray(rawLayers) ? rawLayers.slice(0, 2) as GradientLayer[] : [];
      if (layers.length !== layersList.children.length) {
        renderLayers(layers);
      } else {
        currentLayers = layers;
        layers.forEach((layer, idx) => {
          const box = layersList.children[idx];
          if (!box) return;
          const preview = box.querySelector(".layer-preview") as HTMLElement | null;
          if (preview && Array.isArray(layer.stops) && layer.stops.length >= 2) {
            preview.style.background = `linear-gradient(${180 - (layer.angle ?? 90)}deg, ${layer.stops[0]}, ${layer.stops[1]})`;
          }
          const sliders = box.querySelectorAll<HTMLInputElement>('input[type="range"]');
          const outputs = box.querySelectorAll<HTMLOutputElement>(".gradient-angle-out");
          if (sliders[0] && document.activeElement !== sliders[0]) sliders[0].value = String(layer.angle ?? 90);
          if (outputs[0]) outputs[0].value = `${Math.round(layer.angle ?? 90)}°`;
          if (sliders[1] && document.activeElement !== sliders[1]) sliders[1].value = String(layer.opacity ?? 0.5);
          if (outputs[1]) outputs[1].value = `${Math.round((layer.opacity ?? 0.5) * 100)}%`;
        });
      }

      trimDefs.forEach(([, key, fallback], index) => {
        const val = String(getValue(config, `colors.${key}`, fallback));
        dotEls[index].style.backgroundColor = normalizedHex(/^#([\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(val) ? val : fallback);
      });
    } });
  }

  private buildPlacements(): void {
    const { content } = this.section("Artwork & lettering");
    const zoneHeader = element("div", "zone-header");
    const label = element("label", "field-label", "Active area");
    label.htmlFor = "placement-zone";
    const zoneHint = element("span", "zone-req-note", "4 required");
    zoneHeader.append(label, zoneHint);

    // Accessible backing select kept synced with the visual button grid
    const select = element("select", "zone-select-sr");
    select.id = label.htmlFor;
    const zones = [
      ["front_left_chest", "Front · left chest", "Front Chest", "front"],
      ["back", "Back", "Back", "back"],
      ["left_sleeve", "Left sleeve", "Left Sleeve", "left"],
      ["right_sleeve", "Right sleeve", "Right Sleeve", "right"],
    ] as const;

    const switcher = element("div", "zone-switcher");
    switcher.setAttribute("role", "group");
    switcher.setAttribute("aria-label", "Choose shirt area");
    const zoneButtons = new Map<string, HTMLButtonElement>();

    const statusBar = element("div", "zone-status-bar");
    for (const [key, title, shortLabel] of zones) {
      const btn = element("button", "zone-btn");
      btn.type = "button";
      btn.dataset.zoneBtn = key;
      btn.setAttribute("aria-pressed", String(key === "front_left_chest"));
      btn.append(element("span", "zone-btn-label", shortLabel));
      const dot = element("span", "zone-btn-dot");
      dot.hidden = true;
      dot.title = `${title} has warnings or errors`;
      btn.append(dot);
      btn.addEventListener("click", () => {
        if (select.value !== key) {
          select.value = key;
          select.dispatchEvent(new Event("change", { bubbles: true }));
        }
      });
      switcher.append(btn);
      zoneButtons.set(key, btn);
      this.zoneButtonDots.set(key, dot);

      const pill = element("span", "zone-status-pill");
      pill.hidden = true;
      pill.title = `${title} validation status`;
      this.zoneStatusEls.set(key, pill);
    }

    const panels: HTMLElement[] = [];
    content.append(zoneHeader, switcher, select, statusBar);
    const syncSelectedPill = (): void => {
      statusBar.replaceChildren();
      const pill = this.zoneStatusEls.get(select.value);
      if (pill) statusBar.append(pill);
      for (const [key, btn] of zoneButtons) {
        const active = key === select.value;
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-pressed", String(active));
      }
    };
    select.addEventListener("change", syncSelectedPill);

    for (const [key, title, , camera] of zones) {
      select.add(new Option(title, key));
      const panel = element("div", "zone-fields");
      panel.dataset.zone = key;
      panel.hidden = key !== "front_left_chest";
      panel.setAttribute("role", "group");
      panel.setAttribute("aria-label", title);
      content.append(panel);
      panels.push(panel);
      const path = `placements.${key}`;
      this.buildBlockZone(panel, path, key);
      this.transformFields(
        panel,
        path,
        "Moves all blocks in this area together.",
      );
      select.addEventListener("change", () => {
        if (select.value === key) this.onCamera(camera);
      });
    }
    syncSelectedPill();
    select.addEventListener("change", () => {
      for (const panel of panels) panel.hidden = panel.dataset.zone !== select.value;
    });
  }

  private buildBlockZone(panel: HTMLElement, path: string, zoneKey: string): void {
    const gapRow = element("label", "block-gap-row");
    gapRow.htmlFor = `field-${zoneKey}-gap`;
    const gapLabel = element("span", "field-label", "Spacing between blocks (px)");
    const gapInput = element("input", "design-input block-gap-input");
    gapInput.type = "number";
    gapInput.id = gapRow.htmlFor;
    gapInput.min = "0";
    gapInput.max = "200";
    gapInput.step = "2";
    gapRow.append(gapLabel, gapInput);
    panel.append(gapRow);

    const blocksList = element("div", "blocks-list");
    panel.append(blocksList);

    const emptyHint = element("p", "blocks-empty", "This area is empty. Use the buttons below to add content.");
    panel.append(emptyHint);

    // Three shared add bars for every area
    const addBars = element("div", "block-add-bars");
    const addTextBtn = element("button", "block-add-btn", "+ Add text box");
    addTextBtn.type = "button";
    const addImageBtn = element("button", "block-add-btn", "+ Add image");
    addImageBtn.type = "button";
    const addLineBtn = element("button", "block-add-btn is-coming-soon");
    addLineBtn.type = "button";
    addLineBtn.append(element("span", "", "+ Add line styling"), element("span", "status-chip-pending", "Coming soon"));
    addLineBtn.disabled = true;
    addBars.append(addTextBtn, addImageBtn, addLineBtn);
    panel.append(addBars);

    let currentBlocks: ZoneBlock[] = [];
    let renderedSig = "";

    const writeBlocks = (next: ZoneBlock[]): void => {
      currentBlocks = next;
      this.write(`${path}.blocks`, next);
    };

    const structureSignature = (blocks: ZoneBlock[]): string =>
      blocks.map((b) => b.type).join(",");

    const renderBlockCards = (blocks: ZoneBlock[]): void => {
      renderedSig = structureSignature(blocks);
      // Remove previously registered selects belonging to this list
      for (let i = this.assetSelects.length - 1; i >= 0; i--) {
        if (blocksList.contains(this.assetSelects[i])) this.assetSelects.splice(i, 1);
      }
      blocksList.replaceChildren();
      emptyHint.hidden = blocks.length > 0;
      gapRow.hidden = blocks.length < 2;

      blocks.forEach((block, index) => {
        const card = element("div", "block-card");
        card.dataset.blockIndex = String(index);
        card.dataset.blockType = block.type;

        const header = element("div", "block-card-header");
        const title = block.type === "text" ? "Text box" : block.type === "image" ? "Image" : "Line styling";
        header.append(element("span", "block-card-title", `${index + 1}. ${title}`));

        const actions = element("div", "block-card-actions");
        const upBtn = element("button", "block-icon-btn", "↑");
        upBtn.type = "button";
        upBtn.title = "Move up";
        upBtn.disabled = index === 0;
        upBtn.addEventListener("click", () => {
          if (index === 0) return;
          const next = currentBlocks.slice();
          [next[index - 1], next[index]] = [next[index], next[index - 1]];
          writeBlocks(next);
        });

        const downBtn = element("button", "block-icon-btn", "↓");
        downBtn.type = "button";
        downBtn.title = "Move down";
        downBtn.disabled = index === blocks.length - 1;
        downBtn.addEventListener("click", () => {
          if (index >= currentBlocks.length - 1) return;
          const next = currentBlocks.slice();
          [next[index], next[index + 1]] = [next[index + 1], next[index]];
          writeBlocks(next);
        });

        const removeBtn = element("button", "block-icon-btn is-remove", "×");
        removeBtn.type = "button";
        removeBtn.title = "Remove block";
        removeBtn.addEventListener("click", () => {
          writeBlocks(currentBlocks.filter((_, i) => i !== index));
        });

        actions.append(upBtn, downBtn, removeBtn);
        header.append(actions);
        card.append(header);

        if (block.type === "text") {
          this.buildTextBlockControls(card, block, () => currentBlocks[index] as TextBlock, (updated) => {
            writeBlocks(currentBlocks.map((b, i) => (i === index ? updated : b)));
          });
        } else if (block.type === "image") {
          this.buildImageBlockControls(card, block, () => currentBlocks[index] as ImageBlock, (updated) => {
            writeBlocks(currentBlocks.map((b, i) => (i === index ? updated : b)));
          });
        } else {
          card.append(element("p", "field-help", "Line styling is coming soon."));
        }

        blocksList.append(card);
      });
    };

    gapInput.addEventListener("input", () => {
      if (gapInput.value !== "" && gapInput.validity.valid && Number.isFinite(gapInput.valueAsNumber)) {
        this.write(`${path}.gap`, gapInput.valueAsNumber);
      }
    });

    addTextBtn.addEventListener("click", () => {
      const nextBlock: TextBlock = {
        type: "text",
        align: "center",
        font: "Inter, sans-serif",
        color: "#1B2A4A",
        size: 40,
        spans: [{ text: "New text" }],
        offset: { x: 0, y: 0 },
      };
      writeBlocks([...currentBlocks, nextBlock]);
    });

    addImageBtn.addEventListener("click", () => {
      const firstAsset = this.latestAssets.keys().next().value ?? null;
      const nextBlock: ImageBlock = {
        type: "image",
        asset: firstAsset,
        scale: 1,
        rotation: 0,
        offset: { x: 0, y: 0 },
      };
      writeBlocks([...currentBlocks, nextBlock]);
    });

    this.bindings.push({
      sync: (config) => {
        const rawGap = Number(getValue(config, `${path}.gap`, 20));
        if (document.activeElement !== gapInput) gapInput.value = String(Number.isFinite(rawGap) ? rawGap : 20);

        const rawBlocks = getValue(config, `${path}.blocks`, null);
        const blocks: ZoneBlock[] = Array.isArray(rawBlocks) ? rawBlocks as ZoneBlock[] : [];
        currentBlocks = blocks;

        if (structureSignature(blocks) !== renderedSig || blocks.length !== blocksList.children.length) {
          renderBlockCards(blocks);
        } else {
          // Update existing block cards in place to avoid stalling active inputs/sliders
          blocks.forEach((block, i) => {
            const card = blocksList.children[i] as HTMLElement | undefined;
            if (!card) return;
            if (block.type === "text") {
              // Don't overwrite local unapplied draft while the user is editing this block.
              if (card.classList.contains("is-dirty")) return;
              const textarea = card.querySelector<HTMLTextAreaElement>(".block-textarea");
              const fullText = (block.spans ?? []).map((s) => s.text).join("");
              if (textarea && document.activeElement !== textarea && textarea.value !== fullText) {
                textarea.value = fullText;
              }
              const preview = card.querySelector<HTMLElement>(".rich-text-preview");
              if (preview) this.renderRichPreview(preview, block);
            } else if (block.type === "image") {
              const sel = card.querySelector<HTMLSelectElement>(".block-asset-select");
              if (sel && document.activeElement !== sel && sel.value !== (block.asset ?? "")) {
                this.populateAssetSelect(sel, block.asset ?? "");
              }
              const scaleIn = card.querySelector<HTMLInputElement>(".block-img-scale");
              if (scaleIn && document.activeElement !== scaleIn) scaleIn.value = String(block.scale ?? 1);
              const rotIn = card.querySelector<HTMLInputElement>(".block-img-rot");
              if (rotIn && document.activeElement !== rotIn) rotIn.value = String(block.rotation ?? 0);
            }
          });
        }
      },
    });
  }

  private renderRichPreview(container: HTMLElement, block: TextBlock): void {
    container.replaceChildren();
    container.style.textAlign = block.align ?? "center";
    const baseFont = block.font || "Inter, sans-serif";
    const baseColor = block.color || "#1B2A4A";
    const baseSize = block.size ?? 40;
    const text = (block.spans ?? []).map((s) => s.text).join("");
    if (!text.trim()) {
      container.append(element("span", "rich-preview-empty", "Preview appears here"));
      return;
    }
    for (const span of block.spans ?? []) {
      const node = document.createElement("span");
      node.textContent = span.text;
      node.style.fontFamily = span.font || baseFont;
      node.style.color = span.color || baseColor;
      node.style.fontWeight = span.bold ? "700" : "400";
      node.style.fontStyle = span.italic ? "italic" : "normal";
      node.style.fontSize = `${Math.max(10, Math.min(24, Math.round((span.size ?? baseSize) * 0.3)))}px`;
      container.append(node);
    }
  }

  private buildTextBlockControls(
    card: HTMLElement,
    initial: TextBlock,
    getBlock: () => TextBlock,
    onUpdate: (next: TextBlock) => void,
  ): void {
    // Keep a local draft so typing & styling update the inline preview instantly
    // without rebuilding the 3D decal until the user clicks "Apply to shirt".
    let draft: TextBlock = structuredClone(initial);
    let dirty = false;

    const frame = element("div", "rich-editor-frame");
    const toolbar = element("div", "rich-toolbar");
    const alignGroup = element("div", "rich-btn-group");
    const alignIcons: Record<TextAlign, string> = {
      left: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path fill="currentColor" d="M2 3h12v1.5H2zm0 3.5h8V8H2zm0 3.5h12v1.5H2zm0 3.5h7V15H2z"/></svg>',
      center: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path fill="currentColor" d="M2 3h12v1.5H2zm2 3.5h8V8H4zm-2 3.5h12v1.5H2zm2.5 3.5h7V15h-7z"/></svg>',
      right: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path fill="currentColor" d="M2 3h12v1.5H2zm4 3.5h8V8H6zm-4 3.5h12v1.5H2zm5 3.5h7V15H7z"/></svg>',
      justify: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path fill="currentColor" d="M2 3h12v1.5H2zm0 3.5h12V8H2zm0 3.5h12v1.5H2zm0 3.5h12V15H2z"/></svg>',
    };
    const alignOpts: TextAlign[] = ["left", "center", "right", "justify"];
    const alignButtons = new Map<TextAlign, HTMLButtonElement>();
    alignOpts.forEach((align) => {
      const btn = element("button", "rich-btn rich-icon-btn");
      btn.type = "button";
      btn.title = `Align ${align}`;
      btn.setAttribute("aria-label", `Align ${align}`);
      btn.innerHTML = alignIcons[align];
      btn.classList.toggle("active", (draft.align ?? "center") === align);
      btn.addEventListener("click", () => {
        draft = { ...draft, align };
        markDirty();
      });
      alignButtons.set(align, btn);
      alignGroup.append(btn);
    });

    const textarea = element("textarea", "design-input block-textarea");
    textarea.rows = 2;
    textarea.placeholder = "Type text… select words to bold, italicize, resize, or recolor.";
    textarea.value = (draft.spans ?? []).map((s) => s.text).join("");

    const preview = element("div", "rich-text-preview");
    this.renderRichPreview(preview, draft);

    const footer = element("div", "rich-draft-actions");
    const draftStatus = element("span", "rich-draft-status", "Synced with shirt");
    const btnWrap = element("div", "rich-draft-buttons");
    const discardBtn = element("button", "btn-link rich-discard-btn", "Discard");
    discardBtn.type = "button";
    discardBtn.hidden = true;
    const applyBtn = element("button", "btn-apply-block", "Apply to shirt");
    applyBtn.type = "button";
    applyBtn.disabled = true;
    btnWrap.append(discardBtn, applyBtn);
    footer.append(draftStatus, btnWrap);

    const syncDraftUI = (): void => {
      this.renderRichPreview(preview, draft);
      for (const [align, btn] of alignButtons) {
        btn.classList.toggle("active", (draft.align ?? "center") === align);
      }
      card.classList.toggle("is-dirty", dirty);
      applyBtn.disabled = !dirty;
      discardBtn.hidden = !dirty;
      draftStatus.textContent = dirty ? "Unapplied changes" : "Synced with shirt";
      draftStatus.classList.toggle("is-dirty", dirty);
    };

    const markDirty = (): void => {
      dirty = true;
      syncDraftUI();
    };

    const applyPatch = (patch: Partial<Omit<TextSpan, "text">>, fallbackToBlock?: () => Partial<TextBlock>): void => {
      const start = textarea.selectionStart ?? 0;
      const end = textarea.selectionEnd ?? 0;
      if (end > start) {
        draft = { ...draft, spans: applyStyleToRange(draft.spans ?? [], start, end, patch) };
      } else {
        const blockPatch = fallbackToBlock ? fallbackToBlock() : {};
        const spans = (draft.spans ?? []).map((s) => ({ ...s, ...patch }));
        draft = { ...draft, ...blockPatch, spans: normalizeSpans(spans) };
      }
      markDirty();
    };

    const styleGroup = element("div", "rich-btn-group");
    const boldBtn = element("button", "rich-btn rich-bold", "B");
    boldBtn.type = "button";
    boldBtn.title = "Bold (selection or block)";
    boldBtn.addEventListener("click", () => {
      const allBold = (draft.spans ?? []).every((s) => Boolean(s.bold));
      applyPatch({ bold: !allBold });
    });

    const italicBtn = element("button", "rich-btn rich-italic", "I");
    italicBtn.type = "button";
    italicBtn.title = "Italic (selection or block)";
    italicBtn.addEventListener("click", () => {
      const allItalic = (draft.spans ?? []).every((s) => Boolean(s.italic));
      applyPatch({ italic: !allItalic });
    });
    styleGroup.append(boldBtn, italicBtn);

    // Custom inline color popover anchored right-to-left so it never clips off the viewport
    const colorWrap = element("div", "rich-color-popover-wrap");
    const colorTrigger = element("button", "rich-color-trigger");
    colorTrigger.type = "button";
    colorTrigger.title = "Text color (selection or block)";
    colorTrigger.setAttribute("aria-label", "Text color");
    colorTrigger.setAttribute("aria-expanded", "false");
    const colorSwatch = element("span", "rich-color-swatch");
    let activeColor = normalizedHex(draft.color || "#1B2A4A").toUpperCase();
    colorSwatch.style.backgroundColor = activeColor;
    colorTrigger.append(colorSwatch);

    const colorPopover = element("div", "rich-color-popover");
    colorPopover.hidden = true;

    const quickPalette = [
      "#1B2A4A", "#111827", "#FFFFFF", "#F5F5F0",
      "#0F766E", "#B45309", "#DC2626", "#2563EB",
      "#475569", "#166534", "#7C3AED", "#CA8A04",
    ];
    const swatchGrid = element("div", "rich-swatch-grid");
    const hexIn = element("input", "design-input hex-input rich-popover-hex");
    hexIn.type = "text";
    hexIn.value = activeColor;
    hexIn.pattern = "#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})";
    hexIn.spellcheck = false;
    hexIn.setAttribute("aria-label", "Color hex code");

    let hsl = hexToHsl(activeColor);
    const hslSliders: Array<{ slider: HTMLInputElement; out: HTMLOutputElement }> = [];

    const hexRow = element("div", "rich-popover-hex-row");
    const popoverPreview = element("span", "rich-popover-preview");
    popoverPreview.style.backgroundColor = activeColor;
    hexRow.append(popoverPreview, hexIn);

    const commitTextColor = (hex: string, fromHsl = false): void => {
      const upper = normalizedHex(/^#([\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(hex) ? hex : activeColor).toUpperCase();
      activeColor = upper;
      colorSwatch.style.backgroundColor = upper;
      popoverPreview.style.backgroundColor = upper;
      if (document.activeElement !== hexIn) hexIn.value = upper;
      if (!fromHsl) {
        hsl = hexToHsl(upper);
        hslSliders.forEach(({ slider, out }, i) => {
          slider.value = String(Math.round(hsl[i]));
          out.value = `${Math.round(hsl[i])}${i === 0 ? "°" : "%"}`;
        });
      }
      applyPatch({ color: upper }, () => ({ color: upper }));
    };

    for (const hex of quickPalette) {
      const sw = element("button", "rich-swatch-btn");
      sw.type = "button";
      sw.style.backgroundColor = hex;
      sw.title = hex;
      sw.setAttribute("aria-label", `Use color ${hex}`);
      sw.addEventListener("click", () => {
        commitTextColor(hex);
      });
      swatchGrid.append(sw);
    }

    hexIn.addEventListener("input", () => {
      if (hexIn.value && hexIn.validity.valid) commitTextColor(hexIn.value);
    });

    const hslWrap = element("div", "rich-popover-hsl");
    ["H", "S", "L"].forEach((ch, idx) => {
      const row = element("label", "rich-hsl-row");
      const slider = element("input", idx === 0 ? "color-hue" : "");
      slider.type = "range";
      slider.min = "0";
      slider.max = idx === 0 ? "360" : "100";
      slider.step = "1";
      slider.value = String(Math.round(hsl[idx]));
      const out = element("output", "", `${Math.round(hsl[idx])}${idx === 0 ? "°" : "%"}`);
      slider.addEventListener("input", () => {
        hsl[idx] = slider.valueAsNumber;
        out.value = `${Math.round(hsl[idx])}${idx === 0 ? "°" : "%"}`;
        commitTextColor(hslToHex(hsl[0], hsl[1], hsl[2]), true);
      });
      row.append(element("span", "", ch), slider, out);
      hslWrap.append(row);
      hslSliders.push({ slider, out });
    });

    colorPopover.append(swatchGrid, hexRow, hslWrap);
    colorWrap.append(colorTrigger, colorPopover);

    const setPopoverOpen = (open: boolean): void => {
      colorPopover.hidden = !open;
      colorTrigger.setAttribute("aria-expanded", String(open));
    };
    colorTrigger.addEventListener("click", (event) => {
      event.stopPropagation();
      setPopoverOpen(colorPopover.hidden);
    });
    colorPopover.addEventListener("click", (event) => event.stopPropagation());
    document.addEventListener("click", () => {
      if (!colorPopover.hidden) setPopoverOpen(false);
    });
    colorPopover.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        setPopoverOpen(false);
        colorTrigger.focus();
      }
    });

    const sizeInput = element("input", "design-input rich-size-input");
    sizeInput.type = "number";
    sizeInput.min = "8";
    sizeInput.max = "300";
    sizeInput.step = "1";
    sizeInput.title = "Font size (selection or block)";
    sizeInput.value = String(draft.size ?? 40);
    sizeInput.addEventListener("input", () => {
      if (sizeInput.value !== "" && Number.isFinite(sizeInput.valueAsNumber)) {
        const size = Math.max(8, Math.min(300, sizeInput.valueAsNumber));
        applyPatch({ size }, () => ({ size }));
      }
    });

    toolbar.append(alignGroup, styleGroup, colorWrap, sizeInput);

    const fontSelect = element("select", "design-input block-font-select");
    fontSelect.title = "Font family (selection or block)";
    for (const [label, value] of FONT_OPTIONS) fontSelect.add(new Option(label, value));
    fontSelect.value = draft.font || "Inter, sans-serif";
    fontSelect.addEventListener("change", () => {
      const font = fontSelect.value;
      applyPatch({ font }, () => ({ font }));
    });

    textarea.addEventListener("input", () => {
      draft = { ...draft, spans: updateSpansForTextChange(draft.spans ?? [], textarea.value) };
      markDirty();
    });

    // Optional per-block offset & rotation
    const offsetDetails = element("details", "block-offset-details");
    offsetDetails.append(element("summary", "block-offset-summary", "Offset & rotation"));
    const offsetGrid = element("div", "field-grid");
    const oxIn = element("input", "design-input");
    oxIn.type = "number";
    oxIn.step = "any";
    oxIn.value = String(draft.offset?.x ?? 0);
    oxIn.placeholder = "X";
    oxIn.setAttribute("aria-label", "Block X offset");
    const oyIn = element("input", "design-input");
    oyIn.type = "number";
    oyIn.step = "any";
    oyIn.value = String(draft.offset?.y ?? 0);
    oyIn.placeholder = "Y";
    oyIn.setAttribute("aria-label", "Block Y offset");
    const updateOffset = (): void => {
      draft = {
        ...draft,
        offset: {
          x: Number.isFinite(oxIn.valueAsNumber) ? oxIn.valueAsNumber : 0,
          y: Number.isFinite(oyIn.valueAsNumber) ? oyIn.valueAsNumber : 0,
        },
      };
      markDirty();
    };
    oxIn.addEventListener("input", updateOffset);
    oyIn.addEventListener("input", updateOffset);
    offsetGrid.append(oxIn, oyIn);

    const rotRow = element("label", "gradient-angle-row text-rot-row");
    const rotSlider = element("input");
    rotSlider.type = "range";
    rotSlider.min = "-180";
    rotSlider.max = "180";
    rotSlider.step = "1";
    rotSlider.value = String(draft.rotation ?? 0);
    rotSlider.setAttribute("aria-label", "Text rotation");
    const rotOut = element("output", "gradient-angle-out", `${Math.round(draft.rotation ?? 0)}°`);
    rotSlider.addEventListener("input", () => {
      const deg = rotSlider.valueAsNumber;
      rotOut.value = `${deg}°`;
      draft = { ...draft, rotation: deg };
      markDirty();
    });
    rotRow.append(element("span", "field-label", "Rotation"), rotSlider, rotOut);

    offsetDetails.append(offsetGrid, rotRow);

    applyBtn.addEventListener("click", () => {
      dirty = false;
      syncDraftUI();
      onUpdate(structuredClone(draft));
    });

    discardBtn.addEventListener("click", () => {
      draft = structuredClone(getBlock());
      textarea.value = (draft.spans ?? []).map((s) => s.text).join("");
      fontSelect.value = draft.font || "Inter, sans-serif";
      activeColor = normalizedHex(draft.color || "#1B2A4A").toUpperCase();
      colorSwatch.style.backgroundColor = activeColor;
      popoverPreview.style.backgroundColor = activeColor;
      hexIn.value = activeColor;
      hsl = hexToHsl(activeColor);
      hslSliders.forEach(({ slider, out }, i) => {
        slider.value = String(Math.round(hsl[i]));
        out.value = `${Math.round(hsl[i])}${i === 0 ? "°" : "%"}`;
      });
      sizeInput.value = String(draft.size ?? 40);
      oxIn.value = String(draft.offset?.x ?? 0);
      oyIn.value = String(draft.offset?.y ?? 0);
      rotSlider.value = String(draft.rotation ?? 0);
      rotOut.value = `${Math.round(draft.rotation ?? 0)}°`;
      dirty = false;
      syncDraftUI();
    });

    frame.append(preview, textarea);
    card.append(toolbar, frame, fontSelect, offsetDetails, footer);
  }

  private buildImageBlockControls(
    card: HTMLElement,
    initial: ImageBlock,
    getBlock: () => ImageBlock,
    onUpdate: (next: ImageBlock) => void,
  ): void {
    const assetSelect = element("select", "design-input block-asset-select");
    this.populateAssetSelect(assetSelect, initial.asset ?? "");
    this.assetSelects.push(assetSelect);
    assetSelect.addEventListener("change", () => {
      onUpdate({ ...getBlock(), asset: assetSelect.value || null });
    });

    const row = element("div", "field-grid");
    const scaleWrap = element("label", "design-field");
    scaleWrap.append(element("span", "field-label", "Scale"));
    const scaleIn = element("input", "design-input block-img-scale");
    scaleIn.type = "number";
    scaleIn.min = "0.05";
    scaleIn.max = "5";
    scaleIn.step = "0.05";
    scaleIn.value = String(initial.scale ?? 1);
    scaleIn.addEventListener("input", () => {
      if (scaleIn.value !== "" && Number.isFinite(scaleIn.valueAsNumber)) {
        onUpdate({ ...getBlock(), scale: scaleIn.valueAsNumber });
      }
    });
    scaleWrap.append(scaleIn);

    const rotWrap = element("label", "design-field");
    rotWrap.append(element("span", "field-label", "Rotation (°)"));
    const rotIn = element("input", "design-input block-img-rot");
    rotIn.type = "number";
    rotIn.step = "1";
    rotIn.value = String(initial.rotation ?? 0);
    rotIn.addEventListener("input", () => {
      if (rotIn.value !== "" && Number.isFinite(rotIn.valueAsNumber)) {
        onUpdate({ ...getBlock(), rotation: rotIn.valueAsNumber });
      }
    });
    rotWrap.append(rotIn);
    row.append(scaleWrap, rotWrap);

    const offsetDetails = element("details", "block-offset-details");
    offsetDetails.append(element("summary", "block-offset-summary", "Offset nudge"));
    const offsetGrid = element("div", "field-grid");
    const oxIn = element("input", "design-input");
    oxIn.type = "number";
    oxIn.step = "any";
    oxIn.value = String(initial.offset?.x ?? 0);
    oxIn.placeholder = "X";
    const oyIn = element("input", "design-input");
    oyIn.type = "number";
    oyIn.step = "any";
    oyIn.value = String(initial.offset?.y ?? 0);
    oyIn.placeholder = "Y";
    const updateOffset = (): void => {
      const blk = getBlock();
      onUpdate({
        ...blk,
        offset: {
          x: Number.isFinite(oxIn.valueAsNumber) ? oxIn.valueAsNumber : 0,
          y: Number.isFinite(oyIn.valueAsNumber) ? oyIn.valueAsNumber : 0,
        },
      });
    };
    oxIn.addEventListener("input", updateOffset);
    oyIn.addEventListener("input", updateOffset);
    offsetGrid.append(oxIn, oyIn);
    offsetDetails.append(offsetGrid);

    card.append(assetSelect, row, offsetDetails);
  }
}
