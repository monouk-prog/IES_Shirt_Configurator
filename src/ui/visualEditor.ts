import type { GradientLayer, LoadedAsset, ShirtConfig, ValidationIssue } from "../config/schema";
import type { CameraPreset } from "../scene/studio";

type FieldValue = string | number | boolean | string[] | number[] | GradientLayer[] | { x: number; y: number } | null;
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
    for (const select of this.assetSelects) {
      const previous = select.value;
      select.replaceChildren(new Option("No image", ""));
      for (const path of assets.keys()) select.add(new Option(path.split("/").pop() || path, path));
      if (previous && !assets.has(previous)) select.add(new Option(`${previous} (referenced in JSON)`, previous));
      select.value = previous;
    }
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

  private selectField(parent: HTMLElement, title: string, path: string, options: readonly (readonly [string, string])[], fallback: string, nullable = false): HTMLSelectElement {
    const { row, id } = this.labeledField(parent, title, path);
    const select = element("select", "design-input");
    select.id = id;
    for (const [label, value] of options) select.add(new Option(label, value));
    select.addEventListener("change", () => this.write(path, nullable && !select.value ? null : select.value));
    row.append(select);
    this.bindings.push({ sync: (config) => {
      const value = String(getValue(config, path, fallback) ?? "");
      if (!Array.from(select.options).some((option) => option.value === value)) select.add(new Option(value, value));
      select.value = value;
      if (path.endsWith(".font")) select.style.fontFamily = value;
    } });
    return select;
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

  private assetField(parent: HTMLElement, path: string): void {
    const select = this.selectField(parent, "Artwork", `${path}.asset`, [["No image", ""]], "", true);
    this.assetSelects.push(select);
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
      if (key === "front_left_chest") {
        const type = this.selectField(panel, "Show on chest", `${path}.type`, [["Logo only", "image"], ["Text only", "text"], ["Logo & text", "both"]], "image");
        this.assetField(panel, path);
        const textFields = element("div", "text-fields");
        panel.append(textFields);
        this.textField(textFields, "Chest text", `${path}.text`);
        this.selectField(textFields, "Font", `${path}.font`, FONT_OPTIONS, "Inter, sans-serif");
        this.numberField(textFields, "Text size (px)", `${path}.size`, 84, 1, 500, "any");
        this.colorField(textFields, "Text color", `${path}.color`, "#1B2A4A");
        this.bindings.push({ sync: () => { textFields.hidden = type.value === "image"; } });
      } else if (key === "back") {
        for (const [field, fieldTitle, size, font] of [
          ["department_text", "Department name", 67, "Montserrat, sans-serif"],
          ["program_text", "Program & majors", 26, "Inter, sans-serif"],
        ] as const) {
          const card = element("div", "control-card");
          card.append(element("h4", "card-subheading", fieldTitle));
          this.textField(card, "Text", `${path}.${field}.text`);
          this.selectField(card, "Font", `${path}.${field}.font`, FONT_OPTIONS, font);
          this.numberField(card, "Text size (px)", `${path}.${field}.size`, size, 1, 500, "any");
          this.colorField(card, "Text color", `${path}.${field}.color`, "#1B2A4A");
          this.offsets(card, `${path}.${field}`, field === "program_text");
          panel.append(card);
        }
        const graphicCard = element("div", "control-card");
        graphicCard.append(element("h4", "card-subheading", "Back graphic (optional)"));
        this.assetField(graphicCard, path);
        panel.append(graphicCard);
      } else {
        this.textField(panel, "Generation", `${path}.generation`);
        this.textField(panel, "Major abbreviation", `${path}.major`);
        this.selectField(panel, "Font", `${path}.font`, FONT_OPTIONS, "Montserrat, sans-serif");
        this.colorField(panel, "Text color", `${path}.color`, "#1B2A4A");
        this.assetField(panel, path);
      }
      this.transformFields(
        panel,
        path,
        key === "back" ? "Moves all back text and artwork together." : undefined,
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
}
