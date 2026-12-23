import type {
  FabricType,
  GradientLayer,
  ImageBlock,
  LineStyle,
  LineTarget,
  LoadedAsset,
  ShirtConfig,
  TextAlign,
  TextBlock,
  TextSpan,
  ValidationIssue,
  ZoneBlock,
} from "../config/schema";
import type { CameraPreset } from "../scene/studio";
import { createColorPopover, type ColorPopoverHandle } from "./colorPopover";

type FieldValue =
  | string
  | number
  | boolean
  | string[]
  | number[]
  | GradientLayer[]
  | LineStyle[]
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

function getOverlappingSpans(spans: TextSpan[], start: number, end: number): TextSpan[] {
  if (end <= start) return spans.filter((s) => s.text.length > 0);
  const hit: TextSpan[] = [];
  let cursor = 0;
  for (const span of spans) {
    const spanStart = cursor;
    const spanEnd = cursor + span.text.length;
    cursor = spanEnd;
    if (spanEnd > start && spanStart < end && span.text.length > 0) {
      hit.push(span);
    }
  }
  return hit;
}

function isRangeFullyStyled(
  spans: TextSpan[],
  start: number,
  end: number,
  prop: "bold" | "italic",
): boolean {
  const target = getOverlappingSpans(spans, start, end);
  return target.length > 0 && target.every((s) => Boolean(s[prop]));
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

function makeSliderNumberBox(
  slider: HTMLInputElement,
  initial: number,
  unit: string,
  label: string,
  onCommit: (val: number) => void,
  displayScale = 1,
): { wrap: HTMLElement; input: HTMLInputElement; setDisplay: (rawVal: number) => void } {
  const wrap = element("span", "slider-num-wrap");
  const input = element("input", "slider-num-input");
  input.type = "number";
  input.step = "any";
  input.setAttribute("aria-label", `${label} value`);
  const formatVal = (rawVal: number): string => {
    const scaled = rawVal * displayScale;
    return Number.isInteger(scaled) ? String(scaled) : String(Number(scaled.toFixed(2)));
  };
  input.value = formatVal(initial);
  const unitSpan = element("span", "slider-num-unit", unit);
  wrap.append(input, unitSpan);

  input.addEventListener("input", () => {
    if (input.value === "" || !Number.isFinite(input.valueAsNumber)) return;
    const rawVal = input.valueAsNumber / displayScale;
    if (document.activeElement !== slider) slider.value = String(rawVal);
    onCommit(rawVal);
  });

  return {
    wrap,
    input,
    setDisplay: (rawVal: number) => {
      if (document.activeElement !== input) {
        const text = formatVal(rawVal);
        if (input.value !== text) input.value = text;
      }
    },
  };
}

function normalizedHex(value: string): string {
  if (/^#[\da-f]{3}$/i.test(value)) {
    return "#" + [...value.slice(1)].map((digit) => digit + digit).join("");
  }
  return value.slice(0, 7);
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
  private cachedDoc: ConfigMapping | null = null;
  private cachedRawJson = "";
  private assetsEpoch = 0;

  constructor(
    private readonly readJson: () => string,
    private readonly onChange: (text: string) => void,
    private readonly onCamera: (preset: CameraPreset) => void,
    private readonly computeFreeformOffsets?: (zoneKey: string) => Array<{ x: number; y: number }>,
  ) {
    document.getElementById("design-form")!.addEventListener("submit", (event) => event.preventDefault());
    this.buildDesignDetails();
    this.buildColors();
    this.buildLineStyling();
    this.buildPlacements();
  }

  sync(config: ShirtConfig | null): void {
    this.fields.disabled = config === null;
    this.status.hidden = config !== null;
    if (!config) {
      this.cachedDoc = null;
      this.cachedRawJson = "";
      this.statusText.textContent = "Fix the errors in shirt.json to continue using the visual editor. Your last preview is kept.";
      return;
    }
    this.cachedDoc = config as unknown as ConfigMapping;
    this.cachedRawJson = this.readJson();
    for (const binding of this.bindings) binding.sync(config);
  }

  /** Returns true if any text box has unapplied local edits. */
  hasDirtyDrafts(): boolean {
    return this.fields.querySelector(".block-card-body.is-dirty") !== null;
  }

  /** Commits all unapplied text box drafts so export, reorder, and add actions never drop typed text. */
  applyDirtyDrafts(): number {
    const dirtyBodies = Array.from(this.fields.querySelectorAll<HTMLElement>(".block-card-body.is-dirty"));
    for (const body of dirtyBodies) {
      body.querySelector<HTMLButtonElement>(".btn-apply-block")?.click();
    }
    return dirtyBodies.length;
  }

  /**
   * Opens any collapsed section containing the field for `path` (e.g. "meta.class_name")
   * and focuses the input so Checks warnings can jump directly to the field.
   */
  focusField(path: string): boolean {
    const id = `field-${path.replaceAll(".", "-")}`;
    const target = document.getElementById(id) as HTMLElement | null;
    if (!target) return false;
    let node: HTMLElement | null = target;
    while (node) {
      if (node.tagName === "DETAILS") {
        (node as HTMLDetailsElement).open = true;
      }
      node = node.parentElement;
    }
    target.scrollIntoView({ behavior: "smooth", block: "center" });
    target.focus({ preventScroll: true });
    return true;
  }

  /** Opens Artwork & lettering, switches to `zoneKey`, and scrolls it into view. */
  selectZone(zoneKey: string): boolean {
    const select = document.getElementById("placement-zone") as HTMLSelectElement | null;
    if (!select) return false;
    const section = select.closest("details") as HTMLDetailsElement | null;
    if (section) section.open = true;
    select.value = zoneKey;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    select.scrollIntoView({ behavior: "smooth", block: "center" });
    return true;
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
    this.assetsEpoch++;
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
      const currentRaw = this.readJson();
      let document: unknown;
      if (this.cachedDoc && currentRaw === this.cachedRawJson) {
        document = this.cachedDoc;
      } else {
        document = JSON.parse(currentRaw);
      }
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
      const nextJson = JSON.stringify(document, null, 2) + "\n";
      this.cachedDoc = document;
      this.cachedRawJson = nextJson;
      this.onChange(nextJson);
    } catch (error) {
      this.cachedDoc = null;
      this.cachedRawJson = "";
      this.fields.disabled = true;
      this.status.hidden = false;
      this.statusText.textContent = error instanceof Error ? error.message : "Check shirt.json before editing.";
    }
  }

  private section(title: string, open = true): { content: HTMLElement; meta: HTMLElement } {
    const details = element("details", "control-section");
    details.open = open;
    const tabMap: Record<string, string> = {
      "Design details": "details",
      "Shirt colors": "colors",
      "Line styling": "lines",
      "Artwork & lettering": "artwork",
    };
    if (tabMap[title]) details.dataset.mobileTab = tabMap[title];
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
    const popover = createColorPopover({
      initialColor: fallback,
      label: title,
      id,
      triggerClass: "color-field-trigger",
      onChange: (val) => this.write(path, val),
    });
    const hex = element("input", "design-input hex-input");
    hex.type = "text";
    hex.setAttribute("aria-label", `${title} hex code`);
    hex.pattern = "#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})";
    hex.spellcheck = false;
    hex.addEventListener("input", () => {
      if (hex.value && hex.validity.valid) {
        const upper = hex.value.toUpperCase();
        popover.setValue(upper);
        this.write(path, upper);
      }
    });
    hex.addEventListener("change", () => { if (!hex.validity.valid) hex.reportValidity(); });
    controls.append(popover.element, hex);
    row.append(controls);

    this.bindings.push({ sync: (config) => {
      const color = String(getValue(config, path, fallback));
      const normalized = normalizedHex(/^#([\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(color) ? color : fallback);
      popover.setValue(normalized);
      if (document.activeElement !== hex) hex.value = color;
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
    const degNum = makeSliderNumberBox(slider, 0, "°", "Degrees", (v) => {
      this.write(`${path}.rotation`, v);
    });
    degNum.input.id = `field-${path.replaceAll(".", "-")}-rotation`;
    degNum.input.title = "Rotation in degrees; 0 keeps the original orientation";
    rotation.append(degNum.wrap);
    rotationFieldset.append(rotation);
    body.append(rotationFieldset);

    const writeRotation = (value: number): void => {
      slider.value = String(value);
      degNum.setDisplay(value);
      this.write(`${path}.rotation`, value);
    };
    slider.addEventListener("input", () => writeRotation(slider.valueAsNumber));
    this.bindings.push({ sync: (config) => {
      const ox = Number(getValue(config, `${path}.offset.x`, 0));
      const oy = Number(getValue(config, `${path}.offset.y`, 0));
      const scale = Number(getValue(config, `${path}.scale`, 1));
      const angle = Number(getValue(config, `${path}.rotation`, 0));
      if (document.activeElement !== degNum.input) degNum.setDisplay(angle);
      const normalized = angle >= -180 && angle <= 180 ? angle : ((angle + 180) % 360 + 360) % 360 - 180;
      if (document.activeElement !== slider) slider.value = String(normalized);
      slider.setAttribute("aria-valuetext", `${angle} degrees`);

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
    const { content, meta } = this.section("Shirt colors");

    // Fabric material selector (segmented control matching zone/line tabs)
    const fabricOptions: ReadonlyArray<{ id: FabricType; label: string; desc: string }> = [
      { id: "cotton", label: "Cotton", desc: "Matte jersey knit" },
      { id: "polyester", label: "Polyester", desc: "Smooth woven herringbone" },
      { id: "denim", label: "Denim", desc: "Coarse matte twill" },
    ];
    const fabricGroup = element("div", "fabric-field");
    const fabricLabelRow = element("div", "zone-header");
    fabricLabelRow.append(element("span", "field-label", "Fabric"));
    const fabricDesc = element("span", "zone-req-note", "Matte jersey knit");
    fabricLabelRow.append(fabricDesc);
    const fabricSwitcher = element("div", "fabric-switcher");
    fabricSwitcher.setAttribute("role", "group");
    fabricSwitcher.setAttribute("aria-label", "Shirt fabric texture");
    const fabricBtns = new Map<FabricType, HTMLButtonElement>();
    for (const opt of fabricOptions) {
      const btn = element("button", "zone-btn fabric-btn", opt.label);
      btn.type = "button";
      btn.dataset.fabric = opt.id;
      btn.setAttribute("aria-pressed", String(opt.id === "cotton"));
      btn.addEventListener("click", () => {
        this.write("fabric", opt.id);
      });
      fabricBtns.set(opt.id, btn);
      fabricSwitcher.append(btn);
    }
    fabricGroup.append(fabricLabelRow, fabricSwitcher);
    content.append(fabricGroup);

    const primaryGrid = element("div", "shirt-color-grid");
    content.append(primaryGrid);
    this.colorField(primaryGrid, "Body", "colors.body", "#F5F5F0");
    this.colorField(primaryGrid, "Collar / trim", "colors.collar", "#1B2A4A");
    const collarFieldEl = primaryGrid.lastElementChild as HTMLElement;
    const collarLabelEl = collarFieldEl.querySelector("label") as HTMLLabelElement | null;

    // Trim visibility & separate collar/trim controls grouped inside one tonal card
    const trimBox = element("div", "trim-options-box");
    trimBox.append(element("p", "field-label trim-options-heading", "Trim options"));
    const trimControls = element("div", "trim-toggles-group");
    const showTrimRow = element("label", "toggle-row trim-toggle-row");
    const showTrimCheckbox = element("input");
    showTrimCheckbox.type = "checkbox";
    showTrimCheckbox.id = "field-colors-show_trim";
    showTrimCheckbox.checked = true;
    showTrimRow.append(showTrimCheckbox, element("span", "", "Show trim"));

    const splitRow = element("label", "toggle-row split-trim-row is-enabled");
    const splitCheckbox = element("input");
    splitCheckbox.type = "checkbox";
    splitCheckbox.id = "toggle-separate-collar-trim";
    splitRow.append(splitCheckbox, element("span", "", "Separate collar & trim"));
    trimControls.append(showTrimRow, splitRow);

    const separateTrimWrap = element("div", "separate-trim-wrap");
    separateTrimWrap.hidden = true;
    this.colorField(separateTrimWrap, "Trim", "colors.trim", "#1B2A4A");
    trimBox.append(trimControls, separateTrimWrap);
    content.append(trimBox);

    showTrimCheckbox.addEventListener("change", () => {
      this.write("colors.show_trim", showTrimCheckbox.checked);
    });

    splitCheckbox.addEventListener("change", () => {
      if (splitCheckbox.checked) {
        let collarColor = "#1B2A4A";
        try {
          const parsed = JSON.parse(this.readJson()) as Partial<ShirtConfig>;
          if (typeof parsed.colors?.collar === "string" && parsed.colors.collar) {
            collarColor = parsed.colors.collar;
          }
        } catch {
          // Keep default fallback
        }
        this.write("colors.trim", collarColor);
      } else {
        this.write("colors.trim", null);
      }
    });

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
    const stopPopovers: ColorPopoverHandle[] = [];
    const renderStops = (stops: string[]): void => {
      currentStops = stops.length > 0 ? stops.slice(0, 4) : ["#1B2A4A"];
      stopPopovers.length = 0;
      stopsList.replaceChildren();
      currentStops.forEach((hex, index) => {
        const stopRow = element("div", "gradient-stop-row");
        const stopName = element("span", "gradient-stop-label", `Stop ${index + 2}`);
        const commitStop = (value: string): void => {
          const next = currentStops.slice();
          next[index] = value;
          this.write("colors.body_gradient.stops", next);
        };
        const popover = createColorPopover({
          initialColor: hex,
          label: `Gradient stop ${index + 2} color`,
          triggerClass: "compact-color-trigger",
          onChange: (val) => commitStop(val),
        });
        stopPopovers.push(popover);
        const hexInput = element("input", "design-input hex-input");
        hexInput.type = "text";
        hexInput.value = hex;
        hexInput.pattern = "#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})";
        hexInput.spellcheck = false;
        hexInput.setAttribute("aria-label", `Gradient stop ${index + 2} hex code`);
        hexInput.addEventListener("input", () => {
          if (hexInput.value && hexInput.validity.valid) {
            const upper = hexInput.value.toUpperCase();
            popover.setValue(upper);
            commitStop(upper);
          }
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

        stopRow.append(stopName, popover.element, hexInput, removeBtn);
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

    const angleRow = element("div", "gradient-angle-row");
    const angleLabel = element("label", "field-label", "Orientation");
    angleLabel.htmlFor = "field-colors-body_gradient-angle";
    const angleSlider = element("input");
    angleSlider.type = "range";
    angleSlider.id = angleLabel.htmlFor;
    angleSlider.min = "-180";
    angleSlider.max = "180";
    angleSlider.step = "1";
    const angleNum = makeSliderNumberBox(angleSlider, 0, "°", "Gradient orientation", (v) => {
      this.write("colors.body_gradient.angle", v);
    });
    angleRow.append(angleLabel, angleSlider, angleNum.wrap);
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
          const commitColor = (val: string): void => {
            const next = currentLayers.map((item, i) => i === idx
              ? { ...item, stops: item.stops.map((c, si) => (si === stopIdx ? val : c)) }
              : item);
            this.write("colors.body_gradient.layers", next);
          };
          const popover = createColorPopover({
            initialColor: layer.stops[stopIdx],
            label: `Layer ${idx + 2} color ${stopIdx + 1}`,
            triggerClass: "compact-color-trigger",
            onChange: (val) => commitColor(val),
          });
          const hexInput = element("input", "design-input hex-input");
          hexInput.type = "text";
          hexInput.value = layer.stops[stopIdx];
          hexInput.pattern = "#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})";
          hexInput.spellcheck = false;
          hexInput.setAttribute("aria-label", `Layer ${idx + 2} hex ${stopIdx + 1}`);
          hexInput.addEventListener("input", () => {
            if (hexInput.value && hexInput.validity.valid) {
              const upper = hexInput.value.toUpperCase();
              popover.setValue(upper);
              commitColor(upper);
            }
          });
          cell.append(popover.element, hexInput);
          colorPair.append(cell);
        });
        box.append(colorPair);

        const lAngleRow = element("div", "gradient-angle-row");
        const lAngleSlider = element("input");
        lAngleSlider.type = "range";
        lAngleSlider.min = "-180";
        lAngleSlider.max = "180";
        lAngleSlider.step = "1";
        lAngleSlider.value = String(layer.angle);
        const lAngleNum = makeSliderNumberBox(lAngleSlider, layer.angle, "°", `Layer ${idx + 2} orientation`, (val) => {
          const next = currentLayers.map((item, i) => (i === idx ? { ...item, angle: val } : item));
          this.write("colors.body_gradient.layers", next);
        });
        lAngleSlider.addEventListener("input", () => {
          const val = lAngleSlider.valueAsNumber;
          lAngleNum.setDisplay(val);
          const next = currentLayers.map((item, i) => (i === idx ? { ...item, angle: val } : item));
          this.write("colors.body_gradient.layers", next);
        });
        lAngleRow.append(element("span", "field-label", "Orientation"), lAngleSlider, lAngleNum.wrap);

        const lOpacityRow = element("div", "gradient-angle-row");
        const lOpacitySlider = element("input");
        lOpacitySlider.type = "range";
        lOpacitySlider.min = "0.1";
        lOpacitySlider.max = "1";
        lOpacitySlider.step = "0.05";
        lOpacitySlider.value = String(layer.opacity ?? 0.5);
        const lOpacityNum = makeSliderNumberBox(lOpacitySlider, layer.opacity ?? 0.5, "%", `Layer ${idx + 2} blend`, (val) => {
          const next = currentLayers.map((item, i) => (i === idx ? { ...item, opacity: val } : item));
          this.write("colors.body_gradient.layers", next);
        }, 100);
        lOpacitySlider.addEventListener("input", () => {
          const val = lOpacitySlider.valueAsNumber;
          lOpacityNum.setDisplay(val);
          const next = currentLayers.map((item, i) => (i === idx ? { ...item, opacity: val } : item));
          this.write("colors.body_gradient.layers", next);
        });
        lOpacityRow.append(element("span", "field-label", "Blend"), lOpacitySlider, lOpacityNum.wrap);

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
      angleNum.setDisplay(angleSlider.valueAsNumber);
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
      const rawFabric = String(getValue(config, "fabric", "cotton") ?? "cotton");
      const activeFabric = fabricOptions.find((f) => f.id === rawFabric) ?? fabricOptions[0];
      const showTrimSummary = getValue(config, "colors.show_trim", true) !== false;
      meta.textContent = showTrimSummary ? activeFabric.label : `${activeFabric.label} · Trim off`;
      fabricDesc.textContent = activeFabric.desc;
      for (const opt of fabricOptions) {
        const btn = fabricBtns.get(opt.id)!;
        const active = opt.id === activeFabric.id;
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-pressed", String(active));
      }

      const showTrim = getValue(config, "colors.show_trim", true) !== false;
      if (document.activeElement !== showTrimCheckbox) showTrimCheckbox.checked = showTrim;
      splitRow.hidden = !showTrim;

      const rawTrim = getValue(config, "colors.trim", null);
      const hasSeparateTrim = typeof rawTrim === "string" && rawTrim.length > 0;
      if (document.activeElement !== splitCheckbox) splitCheckbox.checked = hasSeparateTrim;
      separateTrimWrap.hidden = !showTrim || !hasSeparateTrim;
      if (collarLabelEl) {
        collarLabelEl.textContent = !showTrim || hasSeparateTrim ? "Collar" : "Collar / trim";
      }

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
      angleNum.setDisplay(angle);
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
          const hexInput = row?.querySelector('input[type="text"]') as HTMLInputElement | null;
          stopPopovers[index]?.setValue(hex);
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
          const nums = box.querySelectorAll<HTMLInputElement>(".slider-num-input");
          if (sliders[0] && document.activeElement !== sliders[0]) sliders[0].value = String(layer.angle ?? 90);
          if (nums[0] && document.activeElement !== nums[0]) nums[0].value = String(Number((layer.angle ?? 90).toFixed(2)));
          if (sliders[1] && document.activeElement !== sliders[1]) sliders[1].value = String(layer.opacity ?? 0.5);
          if (nums[1] && document.activeElement !== nums[1]) nums[1].value = String(Number(((layer.opacity ?? 0.5) * 100).toFixed(2)));
        });
      }

      trimDefs.forEach(([, key, fallback], index) => {
        const val = String(getValue(config, `colors.${key}`, fallback));
        dotEls[index].style.backgroundColor = normalizedHex(/^#([\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(val) ? val : fallback);
      });
    } });
  }

  private buildLineStyling(): void {
    const { content, meta } = this.section("Line styling", false);
    const targets: ReadonlyArray<{ key: LineTarget; label: string; defaults: Required<Omit<LineStyle, "target" | "color">> }> = [
      { key: "body", label: "Body", defaults: { thickness: 3, height: 50, rotation: 0, pitch: 0 } },
      { key: "collar", label: "Collar", defaults: { thickness: 5.5, height: 65, rotation: 0, pitch: 0 } },
      { key: "left_trim", label: "Left Trim", defaults: { thickness: 0.5, height: 23, rotation: 0, pitch: 0 } },
      { key: "right_trim", label: "Right Trim", defaults: { thickness: 0.5, height: 21, rotation: 0, pitch: 0 } },
    ];

    let activeTarget: LineTarget = "body";
    const switcher = element("div", "line-target-switcher");
    switcher.setAttribute("role", "group");
    switcher.setAttribute("aria-label", "Choose line target");
    const targetBtns = new Map<LineTarget, HTMLButtonElement>();
    const targetCounts = new Map<LineTarget, HTMLElement>();

    const sharedNote = element(
      "p",
      "field-help line-section-help",
      "Being implemented — Collar lines need a dedicated collar UV/mesh in Blender to wrap cleanly.",
    );
    sharedNote.hidden = true;

    const list = element("div", "blocks-list");
    const empty = element("p", "blocks-empty", "No lines on this area yet.");
    const addBtn = element("button", "block-add-btn", "+ Add body line");
    addBtn.type = "button";

    let currentLines: LineStyle[] = [];
    let trimVisible = true;
    let renderedSig = "";
    const linePopovers = new Map<number, ColorPopoverHandle>();

    const writeLines = (next: LineStyle[]): void => {
      currentLines = next;
      this.write("patterns.lines", next);
    };

    const syncTargetUI = (): void => {
      for (const t of targets) {
        const btn = targetBtns.get(t.key)!;
        const active = t.key === activeTarget;
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-pressed", String(active));
        const count = currentLines.filter((l) => l.target === t.key).length;
        const badge = targetCounts.get(t.key)!;
        badge.textContent = count > 0 ? String(count) : "";
        badge.hidden = count === 0;
      }
      const spec = targets.find((t) => t.key === activeTarget)!;
      addBtn.textContent = `+ Add ${spec.label.toLowerCase()} line`;
      if (activeTarget === "collar") {
        sharedNote.textContent = "Wraps along the outer collar only. Use Pitch to gently curve the line.";
        sharedNote.hidden = false;
        addBtn.disabled = currentLines.filter((l) => l.target === activeTarget).length >= 6;
      } else if (activeTarget === "left_trim" || activeTarget === "right_trim") {
        sharedNote.textContent = trimVisible
          ? "Rotates around this sleeve only and clips where it meets the torso/body."
          : "Trim is currently hidden under Shirt colors. Enable Show trim to preview these lines.";
        sharedNote.hidden = false;
        addBtn.disabled = currentLines.filter((l) => l.target === activeTarget).length >= 6;
      } else {
        sharedNote.hidden = true;
        addBtn.disabled = currentLines.filter((l) => l.target === activeTarget).length >= 6;
      }
    };

    for (const t of targets) {
      const btn = element("button", "zone-btn line-zone-btn");
      btn.type = "button";
      btn.append(element("span", "zone-btn-label", t.label));
      const countBadge = element("span", "line-count-badge");
      countBadge.hidden = true;
      btn.append(countBadge);
      btn.addEventListener("click", () => {
        activeTarget = t.key;
        renderedSig = "";
        syncTargetUI();
        renderLines(currentLines);
      });
      targetBtns.set(t.key, btn);
      targetCounts.set(t.key, countBadge);
      switcher.append(btn);
    }

    content.append(switcher, sharedNote, list, empty, addBtn);

    const renderLines = (lines: LineStyle[]): void => {
      const matching = lines
        .map((line, globalIdx) => ({ line, globalIdx }))
        .filter(({ line }) => line.target === activeTarget);

      renderedSig = `${activeTarget}:${matching.map((m) => m.globalIdx).join(",")}`;
      linePopovers.clear();
      list.replaceChildren();
      empty.hidden = matching.length > 0;
      const spec = targets.find((t) => t.key === activeTarget)!;
      addBtn.disabled = matching.length >= 6;
      if (matching.length >= 6) addBtn.textContent = `Max 6 ${spec.label.toLowerCase()} lines reached`;
      else addBtn.textContent = `+ Add ${spec.label.toLowerCase()} line`;

      matching.forEach(({ line, globalIdx }, localIdx) => {
        const card = element("details", "block-card");
        card.open = true;
        card.dataset.globalIndex = String(globalIdx);

        const header = element("summary", "block-card-header");
        const title = element("span", "block-card-title", `${spec.label} line ${localIdx + 1}`);
        const actions = element("div", "block-card-actions");
        actions.addEventListener("click", (e) => e.stopPropagation());
        const removeBtn = element("button", "block-icon-btn is-remove", "×");
        removeBtn.type = "button";
        removeBtn.title = "Remove line";
        removeBtn.addEventListener("click", () => {
          writeLines(currentLines.filter((_, i) => i !== globalIdx));
        });
        actions.append(removeBtn);
        header.append(title, actions);
        card.append(header);

        const body = element("div", "block-card-body");

        // Color popover + hex
        const colorRow = element("div", "gradient-stop-row line-color-row");
        colorRow.append(element("span", "gradient-stop-label", "Color"));
        const commitColor = (hex: string): void => {
          const next = currentLines.map((item, i) => (i === globalIdx ? { ...item, color: hex } : item));
          writeLines(next);
        };
        const popover = createColorPopover({
          initialColor: line.color || "#1B2A4A",
          label: `${spec.label} line ${localIdx + 1} color`,
          triggerClass: "compact-color-trigger",
          onChange: (hex) => commitColor(hex),
        });
        linePopovers.set(globalIdx, popover);
        const hexIn = element("input", "design-input hex-input");
        hexIn.type = "text";
        hexIn.value = line.color || "#1B2A4A";
        hexIn.pattern = "#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})";
        hexIn.spellcheck = false;
        hexIn.setAttribute("aria-label", `${spec.label} line ${localIdx + 1} hex code`);
        hexIn.addEventListener("input", () => {
          if (hexIn.value && hexIn.validity.valid) {
            const upper = hexIn.value.toUpperCase();
            popover.setValue(upper);
            commitColor(upper);
          }
        });
        colorRow.append(popover.element, hexIn);
        body.append(colorRow);

        const addLineSlider = (
          labelText: string,
          min: number,
          max: number,
          step: number,
          val: number,
          unit: string,
          onVal: (v: number) => void,
        ): void => {
          const row = element("div", "gradient-angle-row");
          const slider = element("input");
          slider.type = "range";
          slider.min = String(min);
          slider.max = String(max);
          slider.step = String(step);
          slider.value = String(val);
          const num = makeSliderNumberBox(slider, val, unit, `${spec.label} line ${localIdx + 1} ${labelText}`, onVal);
          slider.addEventListener("input", () => {
            const v = slider.valueAsNumber;
            num.setDisplay(v);
            onVal(v);
          });
          row.append(element("span", "field-label", labelText), slider, num.wrap);
          body.append(row);
        };

        addLineSlider("Thickness", 0.5, 15, 0.5, line.thickness ?? spec.defaults.thickness, "%", (v) => {
          writeLines(currentLines.map((item, i) => (i === globalIdx ? { ...item, thickness: v } : item)));
        });
        addLineSlider("Height", 0, 100, 1, line.height ?? spec.defaults.height, "%", (v) => {
          writeLines(currentLines.map((item, i) => (i === globalIdx ? { ...item, height: v } : item)));
        });
        addLineSlider("Rotation", -90, 90, 1, line.rotation ?? spec.defaults.rotation, "°", (v) => {
          writeLines(currentLines.map((item, i) => (i === globalIdx ? { ...item, rotation: v } : item)));
        });
        addLineSlider("Pitch", -90, 90, 1, line.pitch ?? spec.defaults.pitch, "°", (v) => {
          writeLines(currentLines.map((item, i) => (i === globalIdx ? { ...item, pitch: v } : item)));
        });

        card.append(body);
        list.append(card);
      });
    };

    addBtn.addEventListener("click", () => {
      const spec = targets.find((t) => t.key === activeTarget)!;
      const existingCount = currentLines.filter((l) => l.target === activeTarget).length;
      if (existingCount >= 6) return;
      const heightOffset = existingCount === 0 ? 0 : (existingCount % 2 === 1 ? -1 : 1) * Math.ceil(existingCount / 2) * 10;
      const next: LineStyle = {
        target: activeTarget,
        color: activeTarget === "body" ? "#1B2A4A" : "#FFFFFF",
        thickness: spec.defaults.thickness,
        height: Math.max(5, Math.min(95, spec.defaults.height + heightOffset)),
        rotation: spec.defaults.rotation,
        pitch: spec.defaults.pitch,
      };
      writeLines([...currentLines, next]);
    });

    syncTargetUI();

    this.bindings.push({
      sync: (config) => {
        const raw = getValue(config, "patterns.lines", null);
        const lines: LineStyle[] = Array.isArray(raw) ? raw as LineStyle[] : [];
        currentLines = lines;
        trimVisible = getValue(config, "colors.show_trim", true) !== false;
        meta.textContent = lines.length > 0 ? `${lines.length} line${lines.length > 1 ? "s" : ""}` : "None";
        meta.classList.toggle("is-adjusted", lines.length > 0);
        syncTargetUI();

        const matching = lines
          .map((line, globalIdx) => ({ line, globalIdx }))
          .filter(({ line }) => line.target === activeTarget);
        const nextSig = `${activeTarget}:${matching.map((m) => m.globalIdx).join(",")}`;
        if (nextSig !== renderedSig) {
          renderLines(lines);
        } else {
          matching.forEach(({ line, globalIdx }, localIdx) => {
            const card = list.children[localIdx] as HTMLElement | undefined;
            if (!card) return;
            linePopovers.get(globalIdx)?.setValue(line.color || "#1B2A4A");
            const hexIn = card.querySelector<HTMLInputElement>('input[type="text"]');
            if (hexIn && document.activeElement !== hexIn && hexIn.value !== line.color) {
              hexIn.value = line.color || "#1B2A4A";
            }
            const sliders = card.querySelectorAll<HTMLInputElement>('input[type="range"]');
            const nums = card.querySelectorAll<HTMLInputElement>(".slider-num-input");
            const fmt = (n: number) => (Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2))));
            if (sliders[0] && document.activeElement !== sliders[0]) sliders[0].value = String(line.thickness ?? 3);
            if (nums[0] && document.activeElement !== nums[0]) nums[0].value = fmt(line.thickness ?? 3);
            if (sliders[1] && document.activeElement !== sliders[1]) sliders[1].value = String(line.height ?? 50);
            if (nums[1] && document.activeElement !== nums[1]) nums[1].value = fmt(line.height ?? 50);
            if (sliders[2] && document.activeElement !== sliders[2]) sliders[2].value = String(line.rotation ?? 0);
            if (nums[2] && document.activeElement !== nums[2]) nums[2].value = fmt(line.rotation ?? 0);
            if (sliders[3] && document.activeElement !== sliders[3]) sliders[3].value = String(line.pitch ?? 0);
            if (nums[3] && document.activeElement !== nums[3]) nums[3].value = fmt(line.pitch ?? 0);
          });
        }
      },
    });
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
      if (this.cachedDoc) this.sync(this.cachedDoc as unknown as ShirtConfig);
    });
  }

  private buildBlockZone(panel: HTMLElement, path: string, zoneKey: string): void {
    // Integrated layout section (no nested card island): Auto layout vs Freeform center-origin (x, y)
    const layoutBox = element("div", "zone-layout-section");
    const layoutToggleRow = element("label", "toggle-row zone-layout-toggle");
    const layoutToggle = element("input");
    layoutToggle.type = "checkbox";
    layoutToggle.id = `toggle-layout-${zoneKey}`;
    layoutToggle.checked = true;
    layoutToggleRow.append(layoutToggle, element("span", "", "Auto layout (padding, spacing & align)"));
    layoutBox.append(layoutToggleRow);

    const autoControls = element("div", "zone-layout-controls");
    // Compact 2-row padding grid: row 1 = horizontal (L / R), row 2 = vertical (T / B)
    const padSection = element("div", "zone-pad-section");
    padSection.append(element("span", "field-label", "Padding (%)"));
    const padGrid = element("div", "figma-pad-rows");
    const makePadInput = (side: "top" | "right" | "bottom" | "left", short: string, label: string) => {
      const wrap = element("label", `figma-pad-cell is-${side}`);
      wrap.title = `${label} padding (%)`;
      wrap.append(element("span", "figma-pad-tag", short));
      const input = element("input", "figma-pad-input");
      input.type = "number";
      input.id = `field-${zoneKey}-padding_${side}`;
      input.min = "0";
      input.max = "45";
      input.step = "1";
      input.value = "6";
      input.setAttribute("aria-label", `${zoneKey} ${label.toLowerCase()} padding`);
      input.addEventListener("input", () => {
        if (input.value !== "" && Number.isFinite(input.valueAsNumber)) {
          this.write(`${path}.padding_${side}`, Math.max(0, Math.min(45, input.valueAsNumber)));
        }
      });
      wrap.append(input);
      return { wrap, input };
    };
    const padLeftIn = makePadInput("left", "L", "Left");
    const padRightIn = makePadInput("right", "R", "Right");
    const padTopIn = makePadInput("top", "T", "Top");
    const padBottomIn = makePadInput("bottom", "B", "Bottom");
    const hPadRow = element("div", "figma-pad-row");
    hPadRow.append(padLeftIn.wrap, padRightIn.wrap);
    const vPadRow = element("div", "figma-pad-row");
    vPadRow.append(padTopIn.wrap, padBottomIn.wrap);
    padGrid.append(hPadRow, vPadRow);
    padSection.append(padGrid);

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

    const alignWrap = element("div", "align-3x3-wrap");
    alignWrap.append(element("span", "field-label", "Align"));
    const align3x3 = element("div", "align-3x3-grid");
    align3x3.setAttribute("role", "group");
    align3x3.setAttribute("aria-label", `${zoneKey} 3x3 alignment`);
    const alignBtns = new Map<string, HTMLButtonElement>();
    const vVals = ["top", "center", "bottom"] as const;
    const hVals = ["left", "center", "right"] as const;
    for (const v of vVals) {
      for (const h of hVals) {
        const key = `${v}:${h}`;
        const label = `Align ${v} ${h}`;
        const btn = element("button", "align-3x3-cell");
        btn.type = "button";
        btn.title = `${v[0].toUpperCase()}${v.slice(1)} ${h}`;
        btn.setAttribute("aria-label", label);
        btn.append(element("span", "align-3x3-dot"));
        btn.addEventListener("click", () => {
          this.writeChanges([
            [`${path}.align_h`, h],
            [`${path}.align_v`, v],
          ]);
        });
        alignBtns.set(key, btn);
        align3x3.append(btn);
      }
    }
    alignWrap.append(align3x3);

    const layoutTopRow = element("div", "zone-layout-top-row");
    layoutTopRow.append(alignWrap, padSection);

    autoControls.append(layoutTopRow, gapRow);
    const freeformHint = element(
      "p",
      "field-help zone-freeform-hint",
      "Freeform mode — each block's X and Y are measured from the center of the UV map (0, 0). Rotation & scale still work.",
    );
    freeformHint.hidden = true;
    layoutBox.append(autoControls, freeformHint);
    panel.append(layoutBox);

    let isAutoLayout = true;
    layoutToggle.addEventListener("change", () => {
      const nextAuto = layoutToggle.checked;
      if (!nextAuto && isAutoLayout && this.computeFreeformOffsets && currentBlocks.length > 0) {
        // Convert each block's current stacked position into real center-origin (x, y) coordinates so nothing jumps
        const offsets = this.computeFreeformOffsets(zoneKey);
        const converted = currentBlocks.map((block, i) => {
          if (block.type === "line") return block;
          const off = offsets[i];
          if (!off) return block;
          return { ...block, offset: { x: off.x, y: off.y } };
        });
        currentBlocks = converted;
        this.writeChanges([
          [`${path}.auto_layout`, false],
          [`${path}.blocks`, converted],
        ]);
      } else {
        this.write(`${path}.auto_layout`, nextAuto);
      }
    });

    const blocksList = element("div", "blocks-list");
    panel.append(blocksList);

    const emptyHint = element("p", "blocks-empty", "This area is empty. Use the buttons below to add content.");
    panel.append(emptyHint);

    // Two shared add bars for Artwork & lettering (Line styling has its own dedicated section)
    const addBars = element("div", "block-add-bars");
    const addTextBtn = element("button", "block-add-btn", "+ Add text box");
    addTextBtn.type = "button";
    const addImageBtn = element("button", "block-add-btn", "+ Add image");
    addImageBtn.type = "button";
    addBars.append(addTextBtn, addImageBtn);
    panel.append(addBars);

    let currentBlocks: ZoneBlock[] = [];
    let renderedSig = "";
    let dragFromIndex: number | null = null;
    let cachedOffsetsSig = "";
    let cachedOffsets: Array<{ x: number; y: number }> | null = null;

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
        const card = element("details", "block-card");
        card.open = true;
        card.dataset.blockIndex = String(index);
        card.dataset.blockType = block.type;
        card.draggable = blocks.length > 1;

        card.addEventListener("dragstart", (event) => {
          const target = event.target as HTMLElement | null;
          // Don't initiate drag when selecting text inside inputs/editors
          if (target && target.closest("input, textarea, select, button, [contenteditable]")) {
            event.preventDefault();
            return;
          }
          dragFromIndex = index;
          card.classList.add("is-dragging");
          if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", String(index));
          }
        });
        card.addEventListener("dragend", () => {
          dragFromIndex = null;
          card.classList.remove("is-dragging");
          for (const el of blocksList.querySelectorAll(".is-drop-target")) {
            el.classList.remove("is-drop-target");
          }
        });
        card.addEventListener("dragover", (event) => {
          if (dragFromIndex === null || dragFromIndex === index) return;
          event.preventDefault();
          if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
          card.classList.add("is-drop-target");
        });
        card.addEventListener("dragleave", () => {
          card.classList.remove("is-drop-target");
        });
        card.addEventListener("drop", (event) => {
          event.preventDefault();
          card.classList.remove("is-drop-target");
          if (dragFromIndex === null || dragFromIndex === index) return;
          this.applyDirtyDrafts();
          const next = currentBlocks.slice();
          const [moved] = next.splice(dragFromIndex, 1);
          next.splice(index, 0, moved);
          dragFromIndex = null;
          writeBlocks(next);
        });

        const header = element("summary", "block-card-header");
        if (blocks.length > 1) {
          const handle = element("span", "block-drag-handle", "⋮⋮");
          handle.title = "Drag to reorder";
          handle.setAttribute("aria-hidden", "true");
          header.append(handle);
        }
        const title = block.type === "text" ? "Text box" : block.type === "image" ? "Image" : "Line styling";
        header.append(element("span", "block-card-title", `${index + 1}. ${title}`));

        const actions = element("div", "block-card-actions");
        actions.addEventListener("click", (event) => event.stopPropagation());
        const upBtn = element("button", "block-icon-btn", "↑");
        upBtn.type = "button";
        upBtn.title = "Move up";
        upBtn.disabled = index === 0;
        upBtn.addEventListener("click", () => {
          if (index === 0) return;
          this.applyDirtyDrafts();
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
          this.applyDirtyDrafts();
          const next = currentBlocks.slice();
          [next[index], next[index + 1]] = [next[index + 1], next[index]];
          writeBlocks(next);
        });

        const removeBtn = element("button", "block-icon-btn is-remove", "×");
        removeBtn.type = "button";
        removeBtn.title = "Remove block";
        removeBtn.addEventListener("click", () => {
          const label = block.type === "text" ? "text box" : block.type === "image" ? "image" : "block";
          if (!window.confirm(`Remove this ${label} from the shirt?`)) return;
          this.applyDirtyDrafts();
          writeBlocks(currentBlocks.filter((_, i) => i !== index));
        });

        actions.append(upBtn, downBtn, removeBtn);
        header.append(actions);
        card.append(header);

        const body = element("div", "block-card-body");
        card.append(body);

        if (block.type === "text") {
          this.buildTextBlockControls(body, block, () => currentBlocks[index] as TextBlock, (updated) => {
            writeBlocks(currentBlocks.map((b, i) => (i === index ? updated : b)));
          });
        } else if (block.type === "image") {
          this.buildImageBlockControls(body, block, () => currentBlocks[index] as ImageBlock, (updated) => {
            writeBlocks(currentBlocks.map((b, i) => (i === index ? updated : b)));
          });
        } else {
          body.append(element("p", "field-help", "Line styling is coming soon."));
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
      this.applyDirtyDrafts();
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
      this.applyDirtyDrafts();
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
        const autoLayout = getValue(config, `${path}.auto_layout`, true) !== false;
        isAutoLayout = autoLayout;
        if (document.activeElement !== layoutToggle) layoutToggle.checked = autoLayout;
        autoControls.hidden = !autoLayout;
        freeformHint.hidden = autoLayout;

        const basePad = Number(getValue(config, `${path}.padding`, 6));
        const safeBasePad = Number.isFinite(basePad) ? Math.max(0, Math.min(45, basePad)) : 6;
        const syncPad = (input: HTMLInputElement, side: string): void => {
          const raw = getValue(config, `${path}.padding_${side}`, safeBasePad);
          const v = Number(raw);
          const clamped = Number.isFinite(v) ? Math.max(0, Math.min(45, v)) : safeBasePad;
          if (document.activeElement !== input && input.value !== String(clamped)) {
            input.value = String(clamped);
          }
        };
        syncPad(padTopIn.input, "top");
        syncPad(padRightIn.input, "right");
        syncPad(padBottomIn.input, "bottom");
        syncPad(padLeftIn.input, "left");

        const alignH = String(getValue(config, `${path}.align_h`, "center") ?? "center");
        const alignV = String(getValue(config, `${path}.align_v`, "center") ?? "center");
        const activeKey = `${alignV}:${alignH}`;
        for (const [key, btn] of alignBtns) {
          const isActive = key === activeKey;
          btn.classList.toggle("active", isActive);
          btn.setAttribute("aria-pressed", String(isActive));
        }

        const rawGap = Number(getValue(config, `${path}.gap`, 20));
        if (document.activeElement !== gapInput) gapInput.value = String(Number.isFinite(rawGap) ? rawGap : 20);

        const rawBlocks = getValue(config, `${path}.blocks`, null);
        const blocks: ZoneBlock[] = Array.isArray(rawBlocks) ? rawBlocks as ZoneBlock[] : [];
        currentBlocks = blocks;
        gapRow.hidden = !autoLayout || blocks.length < 2;

        if (structureSignature(blocks) !== renderedSig || blocks.length !== blocksList.children.length) {
          renderBlockCards(blocks);
        } else {
          // Update existing block cards in place to avoid stalling active inputs/sliders.
          // Only recompute freeform offsets when this zone is visible and its layout/blocks/assets changed.
          let computedOffsets: Array<{ x: number; y: number }> | null = null;
          if (autoLayout && this.computeFreeformOffsets && !panel.hidden) {
            const offsetsSig = `${this.assetsEpoch}|${JSON.stringify(getValue(config, path, null))}`;
            if (offsetsSig !== cachedOffsetsSig) {
              cachedOffsetsSig = offsetsSig;
              cachedOffsets = this.computeFreeformOffsets(zoneKey);
            }
            computedOffsets = cachedOffsets;
          }
          blocks.forEach((block, i) => {
            const card = blocksList.children[i] as HTMLElement | undefined;
            if (!card) return;
            const oxInput = card.querySelector<HTMLInputElement>(".block-offset-x");
            const oyInput = card.querySelector<HTMLInputElement>(".block-offset-y");
            const isDirtyText = block.type === "text" && card.querySelector(".block-card-body")?.classList.contains("is-dirty");
            if (!isDirtyText && (oxInput || oyInput)) {
              const displayX = computedOffsets?.[i]?.x ?? (block.type !== "line" ? (block.offset?.x ?? 0) : 0);
              const displayY = computedOffsets?.[i]?.y ?? (block.type !== "line" ? (block.offset?.y ?? 0) : 0);
              if (oxInput && document.activeElement !== oxInput && oxInput.value !== String(displayX)) {
                oxInput.value = String(displayX);
              }
              if (oyInput && document.activeElement !== oyInput && oyInput.value !== String(displayY)) {
                oyInput.value = String(displayY);
              }
              if (oxInput) oxInput.readOnly = autoLayout;
              if (oyInput) oyInput.readOnly = autoLayout;
            }
            if (block.type === "text") {
              // Don't overwrite local unapplied draft while the user is editing this block.
              if (isDirtyText) return;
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

  private renderRichPreview(
    container: HTMLElement,
    block: TextBlock,
    highlightRange?: { start: number; end: number } | null,
  ): void {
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

    const hlStart = highlightRange && highlightRange.end > highlightRange.start ? highlightRange.start : -1;
    const hlEnd = highlightRange && highlightRange.end > highlightRange.start ? highlightRange.end : -1;

    const createStyledSpan = (chunk: string, span: TextSpan): HTMLSpanElement => {
      const node = document.createElement("span");
      node.textContent = chunk;
      node.style.fontFamily = span.font || baseFont;
      node.style.color = span.color || baseColor;
      node.style.fontWeight = span.bold ? "700" : "400";
      node.style.fontStyle = span.italic ? "italic" : "normal";
      node.style.fontSize = `${Math.max(10, Math.min(75, Math.round((span.size ?? baseSize) * 0.3)))}px`;
      return node;
    };

    let cursor = 0;
    for (const span of block.spans ?? []) {
      const spanStart = cursor;
      const spanEnd = cursor + span.text.length;
      cursor = spanEnd;
      if (hlEnd <= spanStart || hlStart >= spanEnd) {
        container.append(createStyledSpan(span.text, span));
        continue;
      }
      if (spanStart < hlStart) {
        container.append(createStyledSpan(span.text.slice(0, hlStart - spanStart), span));
      }
      const midStart = Math.max(0, hlStart - spanStart);
      const midEnd = Math.min(span.text.length, hlEnd - spanStart);
      const mark = document.createElement("mark");
      mark.className = "rich-selection-mark";
      mark.append(createStyledSpan(span.text.slice(midStart, midEnd), span));
      container.append(mark);
      if (spanEnd > hlEnd) {
        container.append(createStyledSpan(span.text.slice(hlEnd - spanStart), span));
      }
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

    // Persisted selection range so the preview keeps highlighting selected text
    // even when focus moves to toolbar buttons, size input, or the color popover.
    let activeRange: { start: number; end: number } | null = null;
    let syncToolbarFromSelection = (): void => {};
    const captureSelection = (): void => {
      const start = textarea.selectionStart ?? 0;
      const end = textarea.selectionEnd ?? 0;
      activeRange = end > start ? { start, end } : null;
      syncToolbarFromSelection();
      this.renderRichPreview(preview, draft, activeRange);
    };

    const preview = element("div", "rich-text-preview");
    this.renderRichPreview(preview, draft, activeRange);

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

    const styleGroup = element("div", "rich-btn-group");
    const boldBtn = element("button", "rich-btn rich-bold", "B");
    boldBtn.type = "button";
    boldBtn.title = "Bold (selection or block)";
    boldBtn.setAttribute("aria-pressed", "false");

    const italicBtn = element("button", "rich-btn rich-italic", "I");
    italicBtn.type = "button";
    italicBtn.title = "Italic (selection or block)";
    italicBtn.setAttribute("aria-pressed", "false");
    styleGroup.append(boldBtn, italicBtn);

    const getEffectiveRange = (): { start: number; end: number } => {
      if (activeRange && activeRange.end > activeRange.start) return activeRange;
      return { start: textarea.selectionStart ?? 0, end: textarea.selectionEnd ?? 0 };
    };

    const syncDraftUI = (): void => {
      this.renderRichPreview(preview, draft, activeRange);
      syncToolbarFromSelection();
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
      const { start, end } = getEffectiveRange();
      if (end > start) {
        draft = { ...draft, spans: applyStyleToRange(draft.spans ?? [], start, end, patch) };
      } else {
        const blockPatch = fallbackToBlock ? fallbackToBlock() : {};
        const spans = (draft.spans ?? []).map((s) => ({ ...s, ...patch }));
        draft = { ...draft, ...blockPatch, spans: normalizeSpans(spans) };
      }
      markDirty();
    };

    boldBtn.addEventListener("click", () => {
      const { start, end } = getEffectiveRange();
      const currentlyBold = isRangeFullyStyled(draft.spans ?? [], start, end, "bold");
      applyPatch({ bold: !currentlyBold });
    });

    italicBtn.addEventListener("click", () => {
      const { start, end } = getEffectiveRange();
      const currentlyItalic = isRangeFullyStyled(draft.spans ?? [], start, end, "italic");
      applyPatch({ italic: !currentlyItalic });
    });

    textarea.addEventListener("select", captureSelection);
    textarea.addEventListener("keyup", captureSelection);
    textarea.addEventListener("mouseup", captureSelection);
    textarea.addEventListener("touchend", captureSelection);

    // Use the shared portaled color popover so it opens directly below the trigger
    // and is never clipped by the sidebar scroll container or 3D viewport.
    const colorPopover = createColorPopover({
      initialColor: draft.color || "#1B2A4A",
      label: "Text color (selection or block)",
      onChange: (hex) => applyPatch({ color: hex }, () => ({ color: hex })),
    });

    const sizeInput = element("input", "design-input rich-size-input");
    sizeInput.type = "number";
    sizeInput.min = "8";
    sizeInput.max = "250";
    sizeInput.step = "1";
    sizeInput.title = "Font size (8–250, selection or block)";
    sizeInput.value = String(draft.size ?? 40);
    sizeInput.addEventListener("input", () => {
      if (sizeInput.value !== "" && Number.isFinite(sizeInput.valueAsNumber)) {
        const size = Math.max(8, Math.min(250, sizeInput.valueAsNumber));
        applyPatch({ size }, () => ({ size }));
      }
    });

    toolbar.append(alignGroup, styleGroup, colorPopover.element, sizeInput);

    const fontSelect = element("select", "design-input block-font-select");
    fontSelect.title = "Font family (selection or block)";
    const mixedFontOption = new Option("—", "");
    mixedFontOption.hidden = true;
    mixedFontOption.disabled = true;
    fontSelect.add(mixedFontOption);
    for (const [label, value] of FONT_OPTIONS) fontSelect.add(new Option(label, value));
    fontSelect.value = draft.font || "Inter, sans-serif";
    fontSelect.addEventListener("change", () => {
      if (!fontSelect.value) return;
      const font = fontSelect.value;
      applyPatch({ font }, () => ({ font }));
    });

    const readUniform = <T>(
      spans: TextSpan[],
      resolve: (span: TextSpan) => T,
      normalize: (v: T) => string = (v) => String(v),
    ): { mixed: true } | { mixed: false; value: T } => {
      if (spans.length === 0) return { mixed: true };
      const first = resolve(spans[0]);
      const firstKey = normalize(first);
      for (let i = 1; i < spans.length; i++) {
        if (normalize(resolve(spans[i])) !== firstKey) return { mixed: true };
      }
      return { mixed: false, value: first };
    };

    const setColorMixedUI = (mixed: boolean, hex?: string): void => {
      if (mixed) {
        colorPopover.setMixed(true);
      } else if (hex) {
        colorPopover.setValue(hex);
      }
    };

    syncToolbarFromSelection = (): void => {
      const { start, end } = getEffectiveRange();
      const spans = draft.spans ?? [];
      const boldActive = isRangeFullyStyled(spans, start, end, "bold");
      const italicActive = isRangeFullyStyled(spans, start, end, "italic");
      boldBtn.classList.toggle("active", boldActive);
      boldBtn.setAttribute("aria-pressed", String(boldActive));
      italicBtn.classList.toggle("active", italicActive);
      italicBtn.setAttribute("aria-pressed", String(italicActive));

      const baseFont = draft.font || "Inter, sans-serif";
      const baseColor = draft.color || "#1B2A4A";
      const baseSize = draft.size ?? 40;

      if (end <= start) {
        if (document.activeElement !== sizeInput) {
          sizeInput.value = String(baseSize);
          sizeInput.placeholder = "";
        }
        fontSelect.value = baseFont;
        setColorMixedUI(false, baseColor);
        return;
      }

      const selectedSpans = getOverlappingSpans(spans, start, end);

      const sizeRes = readUniform(selectedSpans, (s) => s.size ?? baseSize);
      if (document.activeElement !== sizeInput) {
        if (sizeRes.mixed) {
          sizeInput.value = "";
          sizeInput.placeholder = "—";
        } else {
          sizeInput.value = String(sizeRes.value);
          sizeInput.placeholder = "";
        }
      }

      const fontRes = readUniform(selectedSpans, (s) => s.font || baseFont);
      if (fontRes.mixed) {
        fontSelect.value = "";
      } else {
        if (!Array.from(fontSelect.options).some((opt) => opt.value === fontRes.value)) {
          fontSelect.add(new Option(fontRes.value, fontRes.value));
        }
        fontSelect.value = fontRes.value;
      }

      const colorRes = readUniform(
        selectedSpans,
        (s) => s.color || baseColor,
        (v) => normalizedHex(/^#([\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(v) ? v : baseColor).toUpperCase(),
      );
      if (colorRes.mixed) {
        setColorMixedUI(true);
      } else {
        setColorMixedUI(false, colorRes.value);
      }
    };

    syncToolbarFromSelection();

    textarea.addEventListener("input", () => {
      draft = { ...draft, spans: updateSpansForTextChange(draft.spans ?? [], textarea.value) };
      const start = textarea.selectionStart ?? 0;
      const end = textarea.selectionEnd ?? 0;
      activeRange = end > start ? { start, end } : null;
      markDirty();
    });
    textarea.addEventListener("keydown", (event) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      const key = event.key.toLowerCase();
      if (key === "b") {
        event.preventDefault();
        boldBtn.click();
      } else if (key === "i") {
        event.preventDefault();
        italicBtn.click();
      }
    });

    // Optional per-block offset & rotation
    const offsetDetails = element("details", "block-offset-details");
    offsetDetails.append(element("summary", "block-offset-summary", "Offset & rotation"));
    const offsetGrid = element("div", "field-grid");
    const oxIn = element("input", "design-input block-offset-x");
    oxIn.type = "number";
    oxIn.step = "any";
    oxIn.value = String(draft.offset?.x ?? 0);
    oxIn.placeholder = "X";
    oxIn.setAttribute("aria-label", "Block X offset");
    const oyIn = element("input", "design-input block-offset-y");
    oyIn.type = "number";
    oyIn.step = "any";
    oyIn.value = String(draft.offset?.y ?? 0);
    oyIn.placeholder = "Y";
    oyIn.setAttribute("aria-label", "Block Y offset");
    const updateOffset = (): void => {
      if (oxIn.readOnly || oyIn.readOnly) return;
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

    const rotRow = element("div", "gradient-angle-row text-rot-row");
    const rotSlider = element("input");
    rotSlider.type = "range";
    rotSlider.min = "-180";
    rotSlider.max = "180";
    rotSlider.step = "1";
    rotSlider.value = String(draft.rotation ?? 0);
    rotSlider.setAttribute("aria-label", "Text rotation");
    const rotNum = makeSliderNumberBox(rotSlider, draft.rotation ?? 0, "°", "Text rotation", (deg) => {
      draft = { ...draft, rotation: deg };
      markDirty();
    });
    rotSlider.addEventListener("input", () => {
      const deg = rotSlider.valueAsNumber;
      rotNum.setDisplay(deg);
      draft = { ...draft, rotation: deg };
      markDirty();
    });
    rotRow.append(element("span", "field-label", "Rotation"), rotSlider, rotNum.wrap);

    offsetDetails.append(offsetGrid, rotRow);

    applyBtn.addEventListener("click", () => {
      activeRange = null;
      dirty = false;
      syncDraftUI();
      onUpdate(structuredClone(draft));
    });

    discardBtn.addEventListener("click", () => {
      activeRange = null;
      draft = structuredClone(getBlock());
      textarea.value = (draft.spans ?? []).map((s) => s.text).join("");
      fontSelect.value = draft.font || "Inter, sans-serif";
      colorPopover.setValue(draft.color || "#1B2A4A");
      sizeInput.value = String(draft.size ?? 40);
      oxIn.value = String(draft.offset?.x ?? 0);
      oyIn.value = String(draft.offset?.y ?? 0);
      rotSlider.value = String(draft.rotation ?? 0);
      rotNum.setDisplay(draft.rotation ?? 0);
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
    const oxIn = element("input", "design-input block-offset-x");
    oxIn.type = "number";
    oxIn.step = "any";
    oxIn.value = String(initial.offset?.x ?? 0);
    oxIn.placeholder = "X";
    const oyIn = element("input", "design-input block-offset-y");
    oyIn.type = "number";
    oyIn.step = "any";
    oyIn.value = String(initial.offset?.y ?? 0);
    oyIn.placeholder = "Y";
    const updateOffset = (): void => {
      if (oxIn.readOnly || oyIn.readOnly) return;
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
