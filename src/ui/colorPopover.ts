export interface ColorPopoverOptions {
  initialColor: string;
  label?: string;
  triggerClass?: string;
  id?: string;
  onChange: (hex: string) => void;
}

export interface ColorPopoverHandle {
  element: HTMLElement;
  trigger: HTMLButtonElement;
  getValue(): string;
  setValue(hex: string): void;
  setMixed(mixed: boolean): void;
}

const HEX_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

const QUICK_PALETTE = [
  "#1B2A4A", "#111827", "#FFFFFF", "#F5F5F0",
  "#0F766E", "#B45309", "#DC2626", "#2563EB",
  "#475569", "#166534", "#7C3AED", "#CA8A04",
];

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

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

let activeCloseFn: (() => void) | null = null;
let docListenerBound = false;

function ensureGlobalCloseListener(): void {
  if (docListenerBound) return;
  docListenerBound = true;
  document.addEventListener("click", () => {
    if (activeCloseFn) {
      activeCloseFn();
      activeCloseFn = null;
    }
  });
}

export function createColorPopover(options: ColorPopoverOptions): ColorPopoverHandle {
  ensureGlobalCloseListener();

  let activeColor = normalizedHex(HEX_RE.test(options.initialColor) ? options.initialColor : "#1B2A4A").toUpperCase();
  let hsl = hexToHsl(activeColor);

  const wrap = el("div", "rich-color-popover-wrap");
  const trigger = el("button", `rich-color-trigger ${options.triggerClass ?? ""}`.trim());
  trigger.type = "button";
  if (options.id) trigger.id = options.id;
  trigger.title = options.label || "Pick color";
  trigger.setAttribute("aria-label", options.label || "Pick color");
  trigger.setAttribute("aria-expanded", "false");

  const swatch = el("span", "rich-color-swatch");
  swatch.style.backgroundColor = activeColor;
  trigger.append(swatch);

  const popover = el("div", "rich-color-popover");
  popover.hidden = true;

  const swatchGrid = el("div", "rich-swatch-grid");
  const hexRow = el("div", "rich-popover-hex-row");
  const popoverPreview = el("span", "rich-popover-preview");
  popoverPreview.style.backgroundColor = activeColor;

  const hexIn = el("input", "design-input hex-input rich-popover-hex");
  hexIn.type = "text";
  hexIn.value = activeColor;
  hexIn.pattern = "#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})";
  hexIn.spellcheck = false;
  hexIn.setAttribute("aria-label", `${options.label || "Color"} hex code`);
  hexRow.append(popoverPreview, hexIn);

  const hslSliders: Array<{ slider: HTMLInputElement; numInput: HTMLInputElement; unit: string }> = [];

  const formatNum = (v: number): string => (Number.isInteger(v) ? String(v) : String(Number(v.toFixed(1))));

  const setMixedVisual = (mixed: boolean): void => {
    swatch.classList.toggle("is-mixed", mixed);
    popoverPreview.classList.toggle("is-mixed", mixed);
    swatch.textContent = mixed ? "?" : "";
    popoverPreview.textContent = mixed ? "?" : "";
    if (mixed) {
      swatch.style.backgroundColor = "";
      popoverPreview.style.backgroundColor = "";
      if (document.activeElement !== hexIn) {
        hexIn.value = "";
        hexIn.placeholder = "—";
      }
    } else {
      hexIn.placeholder = "";
      swatch.style.backgroundColor = activeColor;
      popoverPreview.style.backgroundColor = activeColor;
      if (document.activeElement !== hexIn) hexIn.value = activeColor;
    }
  };

  const syncVisuals = (hex: string, fromHsl = false): void => {
    const upper = normalizedHex(HEX_RE.test(hex) ? hex : activeColor).toUpperCase();
    activeColor = upper;
    swatch.classList.remove("is-mixed");
    popoverPreview.classList.remove("is-mixed");
    swatch.textContent = "";
    popoverPreview.textContent = "";
    hexIn.placeholder = "";
    swatch.style.backgroundColor = upper;
    popoverPreview.style.backgroundColor = upper;
    if (document.activeElement !== hexIn) hexIn.value = upper;
    if (!fromHsl) {
      hsl = hexToHsl(upper);
      hslSliders.forEach(({ slider, numInput }, i) => {
        if (document.activeElement !== slider) slider.value = String(hsl[i]);
        if (document.activeElement !== numInput) numInput.value = formatNum(hsl[i]);
      });
    }
  };

  const commit = (hex: string, fromHsl = false): void => {
    syncVisuals(hex, fromHsl);
    options.onChange(activeColor);
  };

  for (const hex of QUICK_PALETTE) {
    const sw = el("button", "rich-swatch-btn");
    sw.type = "button";
    sw.style.backgroundColor = hex;
    sw.title = hex;
    sw.setAttribute("aria-label", `Use color ${hex}`);
    sw.addEventListener("click", () => commit(hex));
    swatchGrid.append(sw);
  }

  hexIn.addEventListener("input", () => {
    if (hexIn.value && hexIn.validity.valid) commit(hexIn.value);
  });

  const hslWrap = el("div", "rich-popover-hsl");
  ["H", "S", "L"].forEach((ch, idx) => {
    const unit = idx === 0 ? "°" : "%";
    const row = el("div", "rich-hsl-row");
    const slider = el("input", idx === 0 ? "color-hue" : "");
    slider.type = "range";
    slider.min = "0";
    slider.max = idx === 0 ? "360" : "100";
    slider.step = "1";
    slider.value = String(Math.round(hsl[idx]));
    slider.setAttribute("aria-label", `${options.label || "Color"} ${idx === 0 ? "hue" : idx === 1 ? "saturation" : "lightness"}`);
    const numWrap = el("span", "slider-num-wrap");
    const numInput = el("input", "slider-num-input");
    numInput.type = "number";
    numInput.step = "any";
    numInput.value = formatNum(hsl[idx]);
    numInput.setAttribute("aria-label", `${options.label || "Color"} ${ch} value`);
    numWrap.append(numInput, el("span", "slider-num-unit", unit));

    slider.addEventListener("input", () => {
      hsl[idx] = slider.valueAsNumber;
      if (document.activeElement !== numInput) numInput.value = formatNum(hsl[idx]);
      commit(hslToHex(hsl[0], hsl[1], hsl[2]), true);
    });
    numInput.addEventListener("input", () => {
      if (numInput.value === "" || !Number.isFinite(numInput.valueAsNumber)) return;
      const maxVal = idx === 0 ? 360 : 100;
      hsl[idx] = Math.max(0, Math.min(maxVal, numInput.valueAsNumber));
      if (document.activeElement !== slider) slider.value = String(hsl[idx]);
      commit(hslToHex(hsl[0], hsl[1], hsl[2]), true);
    });
    row.append(el("span", "", ch), slider, numWrap);
    hslWrap.append(row);
    hslSliders.push({ slider, numInput, unit });
  });

  popover.append(swatchGrid, hexRow, hslWrap);
  wrap.append(trigger, popover);

  const positionPopover = (): void => {
    const rect = trigger.getBoundingClientRect();
    const popW = 224;
    const popH = popover.offsetHeight || 220;
    const margin = 8;

    // Prefer opening rightward for triggers on the left half of their container/viewport,
    // leftward for triggers near the right edge, clamped strictly inside the screen.
    let left = rect.right - popW;
    if (left < margin) left = rect.left;
    left = Math.max(margin, Math.min(window.innerWidth - popW - margin, left));

    let top = rect.bottom + 6;
    if (top + popH > window.innerHeight - margin) {
      top = Math.max(margin, rect.top - popH - 6);
    }

    popover.style.left = `${Math.round(left)}px`;
    popover.style.top = `${Math.round(top)}px`;
  };

  let closeTimer = 0;
  let pointerInsidePopover = false;
  let pointerInsideTrigger = false;
  let isDragging = false;

  const cancelCloseTimer = (): void => {
    window.clearTimeout(closeTimer);
    closeTimer = 0;
  };

  const close = (): void => {
    cancelCloseTimer();
    isDragging = false;
    popover.hidden = true;
    if (popover.parentElement === document.body) wrap.append(popover);
    trigger.setAttribute("aria-expanded", "false");
    if (activeCloseFn === close) activeCloseFn = null;
  };

  const scheduleCloseIfOutside = (): void => {
    cancelCloseTimer();
    if (popover.hidden || isDragging || pointerInsidePopover || pointerInsideTrigger) return;
    closeTimer = window.setTimeout(() => {
      if (!isDragging && !pointerInsidePopover && !pointerInsideTrigger) close();
    }, 220);
  };

  trigger.addEventListener("mouseenter", () => {
    pointerInsideTrigger = true;
    cancelCloseTimer();
  });
  trigger.addEventListener("mouseleave", () => {
    pointerInsideTrigger = false;
    scheduleCloseIfOutside();
  });
  popover.addEventListener("mouseenter", () => {
    pointerInsidePopover = true;
    cancelCloseTimer();
  });
  popover.addEventListener("mouseleave", () => {
    pointerInsidePopover = false;
    scheduleCloseIfOutside();
  });
  popover.addEventListener("pointerdown", () => {
    isDragging = true;
    cancelCloseTimer();
  });
  window.addEventListener("pointerup", () => {
    if (!isDragging) return;
    isDragging = false;
    scheduleCloseIfOutside();
  });

  trigger.addEventListener("click", (event) => {
    event.stopPropagation();
    const shouldOpen = popover.hidden;
    if (activeCloseFn && activeCloseFn !== close) activeCloseFn();
    if (shouldOpen) {
      // Portal to body while open so scroll containers (.design-panel) and the 3D viewport never clip it.
      document.body.append(popover);
      popover.hidden = false;
      positionPopover();
      trigger.setAttribute("aria-expanded", "true");
      activeCloseFn = close;
      cancelCloseTimer();
    } else {
      close();
    }
  });

  popover.addEventListener("click", (event) => event.stopPropagation());
  popover.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      close();
      trigger.focus();
    }
  });

  return {
    element: wrap,
    trigger,
    getValue: () => activeColor,
    setValue: (hex: string) => syncVisuals(hex, false),
    setMixed: (mixed: boolean) => setMixedVisual(mixed),
  };
}
