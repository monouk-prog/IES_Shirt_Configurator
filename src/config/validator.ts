import type { LoadedAsset, ShirtConfig, ValidationIssue } from "./schema";

const HEX_COLOR_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

function validateStructure(document: Record<string, unknown>, issues: ValidationIssue[]): void {
  const valueAt = (path: string): unknown => {
    let value: unknown = document;
    for (const key of path.split(".")) {
      if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
      value = (value as Record<string, unknown>)[key];
    }
    return value;
  };
  const check = (path: string, type: "mapping" | "string" | "number" | "boolean" | "authors", nullable = false): void => {
    const value = valueAt(path);
    if (value === undefined || (nullable && value === null)) return;
    let valid = false;
    if (type === "mapping") valid = value !== null && typeof value === "object" && !Array.isArray(value);
    else if (type === "number") valid = typeof value === "number" && Number.isFinite(value);
    else if (type === "boolean") valid = typeof value === "boolean";
    else if (type === "authors") valid = Array.isArray(value) && value.every((author) => typeof author === "string");
    else valid = typeof value === "string";
    if (!valid) issues.push({ level: "error", path, message: `Expected ${type === "authors" ? "a list of author names" : type === "mapping" ? "an object" : `a ${type}`}.` });
  };

  for (const section of ["meta", "colors", "placements", "patterns"]) check(section, "mapping");
  for (const key of ["class_name", "design_name"]) check(`meta.${key}`, "string");
  check("meta.authors", "authors");
  check("fabric", "string");
  const fabric = valueAt("fabric");
  if (fabric !== undefined && !["cotton", "polyester", "denim"].includes(String(fabric))) {
    issues.push({ level: "error", path: "fabric", message: "Choose cotton, polyester, or denim." });
  }
  for (const key of ["body", "collar", "placket", "buttons"]) check(`colors.${key}`, "string");
  check("colors.trim", "string", true);
  check("colors.show_trim", "boolean");
  check("colors.body_gradient", "mapping", true);
  check("colors.body_gradient.enabled", "boolean");
  check("colors.body_gradient.color_end", "string");
  check("colors.body_gradient.angle", "number");
  const gradStops = valueAt("colors.body_gradient.stops");
  if (gradStops !== undefined && (!Array.isArray(gradStops) || !gradStops.every((s) => typeof s === "string"))) {
    issues.push({ level: "error", path: "colors.body_gradient.stops", message: "Expected an array of hex color strings." });
  }
  const gradPositions = valueAt("colors.body_gradient.positions");
  if (gradPositions !== undefined && (!Array.isArray(gradPositions) || !gradPositions.every((p) => typeof p === "number" && Number.isFinite(p)))) {
    issues.push({ level: "error", path: "colors.body_gradient.positions", message: "Expected an array of numeric percentages (0–100)." });
  }
  const gradLayers = valueAt("colors.body_gradient.layers");
  if (gradLayers !== undefined) {
    if (!Array.isArray(gradLayers)) {
      issues.push({ level: "error", path: "colors.body_gradient.layers", message: "Expected an array of gradient layer objects." });
    } else {
      gradLayers.forEach((layer, idx) => {
        if (!layer || typeof layer !== "object" || Array.isArray(layer)) {
          issues.push({ level: "error", path: `colors.body_gradient.layers[${idx}]`, message: "Expected a gradient layer object." });
          return;
        }
        check(`colors.body_gradient.layers.${idx}.angle`, "number");
        check(`colors.body_gradient.layers.${idx}.opacity`, "number");
        const layerStops = (layer as Record<string, unknown>).stops;
        if (!Array.isArray(layerStops) || !layerStops.every((s) => typeof s === "string")) {
          issues.push({ level: "error", path: `colors.body_gradient.layers[${idx}].stops`, message: "Expected an array of hex color strings." });
        }
      });
    }
  }

  const patternLines = valueAt("patterns.lines");
  if (patternLines !== undefined) {
    if (!Array.isArray(patternLines)) {
      issues.push({ level: "error", path: "patterns.lines", message: "Expected an array of line style objects." });
    } else {
      patternLines.forEach((line, i) => {
        if (!line || typeof line !== "object" || Array.isArray(line)) {
          issues.push({ level: "error", path: `patterns.lines[${i}]`, message: "Expected a line style object." });
          return;
        }
        const target = (line as Record<string, unknown>).target;
        if (!["body", "collar", "left_trim", "right_trim", "trim"].includes(String(target))) {
          issues.push({ level: "error", path: `patterns.lines[${i}].target`, message: "Target must be 'body', 'collar', 'left_trim', or 'right_trim'." });
        }
        check(`patterns.lines.${i}.color`, "string");
        check(`patterns.lines.${i}.thickness`, "number");
        check(`patterns.lines.${i}.height`, "number");
        check(`patterns.lines.${i}.rotation`, "number");
        check(`patterns.lines.${i}.pitch`, "number");
      });
    }
  }

  for (const zone of ["front_left_chest", "back", "left_sleeve", "right_sleeve"]) {
    const path = `placements.${zone}`;
    check(path, "mapping", true);
    check(`${path}.asset`, "string", true);
    for (const name of ["text", "font", "color", "generation", "major"]) check(`${path}.${name}`, "string");
    check(`${path}.type`, "string");
    const type = valueAt(`${path}.type`);
    if (zone === "front_left_chest" && type !== undefined && !["image", "text", "both"].includes(String(type))) {
      issues.push({ level: "error", path: `${path}.type`, message: "Choose image, text, or both." });
    }
    for (const number of ["scale", "rotation", "size", "gap", "padding", "padding_top", "padding_right", "padding_bottom", "padding_left"]) {
      check(`${path}.${number}`, "number");
    }
    check(`${path}.auto_layout`, "boolean");
    check(`${path}.align_h`, "string");
    check(`${path}.align_v`, "string");
    const alignH = valueAt(`${path}.align_h`);
    if (alignH !== undefined && !["left", "center", "right"].includes(String(alignH))) {
      issues.push({ level: "error", path: `${path}.align_h`, message: "Choose left, center, or right." });
    }
    const alignV = valueAt(`${path}.align_v`);
    if (alignV !== undefined && !["top", "center", "bottom"].includes(String(alignV))) {
      issues.push({ level: "error", path: `${path}.align_v`, message: "Choose top, center, or bottom." });
    }
    for (const pk of ["padding", "padding_top", "padding_right", "padding_bottom", "padding_left"]) {
      const pv = valueAt(`${path}.${pk}`);
      if (typeof pv === "number" && (pv < 0 || pv > 45)) {
        issues.push({ level: "error", path: `${path}.${pk}`, message: "Use a padding between 0 and 45%." });
      }
    }
    check(`${path}.offset`, "mapping", true);
    check(`${path}.offset.x`, "number");
    check(`${path}.offset.y`, "number");
    const blocks = valueAt(`${path}.blocks`);
    if (blocks !== undefined) {
      if (!Array.isArray(blocks)) {
        issues.push({ level: "error", path: `${path}.blocks`, message: "Expected an array of content blocks." });
      } else {
        blocks.forEach((block, i) => {
          if (!block || typeof block !== "object" || Array.isArray(block)) {
            issues.push({ level: "error", path: `${path}.blocks[${i}]`, message: "Expected a block object." });
            return;
          }
          const bType = (block as Record<string, unknown>).type;
          if (!["text", "image", "line"].includes(String(bType))) {
            issues.push({ level: "error", path: `${path}.blocks[${i}].type`, message: "Block type must be text, image, or line." });
          }
        });
      }
    }
    for (const positive of ["scale", "size"]) {
      const value = valueAt(`${path}.${positive}`);
      if (typeof value === "number" && value <= 0) issues.push({ level: "error", path: `${path}.${positive}`, message: "Use a number greater than zero." });
    }
  }
  for (const name of ["department_text", "program_text"]) {
    const path = `placements.back.${name}`;
    check(path, "mapping", true);
    for (const key of ["text", "font", "color"]) check(`${path}.${key}`, "string");
    check(`${path}.size`, "number");
    const size = valueAt(`${path}.size`);
    if (typeof size === "number" && size <= 0) issues.push({ level: "error", path: `${path}.size`, message: "Use a number greater than zero." });
    check(`${path}.offset`, "mapping", true);
    check(`${path}.offset.x`, "number");
    check(`${path}.offset.y`, "number");
  }
}

export function normalizeAssetPath(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\.\//, "").trim();
}

export function resolveAsset(
  assets: Map<string, LoadedAsset>,
  path: string | null | undefined,
): LoadedAsset | undefined {
  if (!path) return undefined;
  const key = normalizeAssetPath(path);
  if (assets.has(key)) return assets.get(key);
  if (assets.has(`assets/${key}`)) return assets.get(`assets/${key}`);
  const base = key.split("/").pop();
  if (base) {
    for (const [k, v] of assets.entries()) {
      if (k.split("/").pop() === base) return v;
    }
  }
  return undefined;
}

export function parseAndValidateJson(
  jsonText: string,
  assets: Map<string, LoadedAsset>,
): { config: ShirtConfig | null; issues: ValidationIssue[] } {
  const issues: ValidationIssue[] = [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    issues.push({
      level: "error",
      path: "shirt.json",
      message: `JSON syntax error: ${msg}`,
    });
    return { config: null, issues };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    issues.push({
      level: "error",
      path: "shirt.json",
      message: "Root JSON value must be an object.",
    });
    return { config: null, issues };
  }

  validateStructure(parsed as Record<string, unknown>, issues);
  if (issues.some((issue) => issue.level === "error")) return { config: null, issues };

  const raw = parsed as Partial<ShirtConfig>;

  // Validate required Design Details (non-blocking warnings)
  const meta = raw.meta;
  if (!meta?.class_name?.trim()) {
    issues.push({
      level: "warning",
      path: "meta.class_name",
      message: "Class name is required (fill in Design details).",
    });
  }
  if (!meta?.design_name?.trim()) {
    issues.push({
      level: "warning",
      path: "meta.design_name",
      message: "Design name is required (fill in Design details).",
    });
  }
  if (!meta?.authors || meta.authors.filter((a) => a.trim()).length === 0) {
    issues.push({
      level: "warning",
      path: "meta.authors",
      message: "At least one author name is required (fill in Design details).",
    });
  }

  // Validate colors
  const colors = raw.colors as (Partial<ShirtConfig["colors"]> & { cuffs?: unknown }) | undefined;
  if (!colors || typeof colors !== "object") {
    issues.push({
      level: "error",
      path: "colors",
      message: "Missing required 'colors' section.",
    });
  } else {
    if ("cuffs" in colors && colors.cuffs !== undefined) {
      issues.push({
        level: "warning",
        path: "colors.cuffs",
        message: "Cuff color has been removed and is no longer supported. Remove 'colors.cuffs' from shirt.json.",
      });
    }
    for (const key of ["body", "collar", "placket", "buttons"] as const) {
      const val = colors[key];
      if (!val || typeof val !== "string" || !HEX_COLOR_RE.test(val)) {
        issues.push({
          level: "warning",
          path: `colors.${key}`,
          message: `Color '${key}' should be a valid hex code (e.g. #1B2A4A).`,
        });
      }
    }
    if (colors.trim !== undefined && colors.trim !== null && (!colors.trim || !HEX_COLOR_RE.test(colors.trim))) {
      issues.push({
        level: "warning",
        path: "colors.trim",
        message: "Color 'trim' should be a valid hex code (e.g. #1B2A4A).",
      });
    }
    if (colors.body_gradient?.enabled) {
      const extraStops = Array.isArray(colors.body_gradient.stops) && colors.body_gradient.stops.length > 0
        ? colors.body_gradient.stops
        : colors.body_gradient.color_end ? [colors.body_gradient.color_end] : [];
      if (extraStops.length === 0) {
        issues.push({
          level: "warning",
          path: "colors.body_gradient.stops",
          message: "Gradient is enabled but has no extra color stops.",
        });
      }
      extraStops.forEach((stop, index) => {
        if (!HEX_COLOR_RE.test(stop || "")) {
          issues.push({
            level: "warning",
            path: `colors.body_gradient.stops[${index}]`,
            message: `Gradient stop ${index + 2} should be a valid hex code (e.g. #1B2A4A).`,
          });
        }
      });
      if (Array.isArray(colors.body_gradient.layers)) {
        colors.body_gradient.layers.forEach((layer, layerIdx) => {
          layer.stops?.forEach((stop, stopIdx) => {
            if (!HEX_COLOR_RE.test(stop || "")) {
              issues.push({
                level: "warning",
                path: `colors.body_gradient.layers[${layerIdx}].stops[${stopIdx}]`,
                message: `Gradient layer ${layerIdx + 2} color ${stopIdx + 1} should be a valid hex code.`,
              });
            }
          });
        });
      }
    }
  }

  // Validate mandatory competition zones (non-blocking warnings)
  const placements = raw.placements;
  if (!placements || typeof placements !== "object") {
    issues.push({
      level: "warning",
      path: "placements",
      message: "No 'placements' section defined. All 4 mandatory zones are empty.",
    });
  } else {
    const validateBlockZone = (
      zoneKey: "front_left_chest" | "back" | "left_sleeve" | "right_sleeve",
      label: string,
      minWidth: number,
    ): boolean => {
      const zone = placements[zoneKey];
      if (!zone || !Array.isArray(zone.blocks)) return false;

      let hasContent = false;
      zone.blocks.forEach((block, i) => {
        if (block.type === "text") {
          const text = Array.isArray(block.spans) ? block.spans.map((s) => s.text || "").join("") : "";
          if (text.trim()) hasContent = true;
        } else if (block.type === "image") {
          if (block.asset) {
            const key = normalizeAssetPath(block.asset);
            const asset = resolveAsset(assets, block.asset);
            if (!asset) {
              issues.push({
                level: "warning",
                path: `placements.${zoneKey}.blocks[${i}].asset`,
                message: `Asset not found: "${block.asset}". Upload it via Open ZIP or + Add Image.`,
              });
            } else {
              hasContent = true;
              if (!key.toLowerCase().endsWith(".svg") && asset.width < minWidth) {
                issues.push({
                  level: "warning",
                  path: `placements.${zoneKey}.blocks[${i}].asset`,
                  message: `Low-res raster image (${asset.width}×${asset.height}px). SVG or ≥${minWidth}px PNG recommended.`,
                });
              }
            }
          }
        }
      });

      if (!hasContent) {
        issues.push({
          level: "warning",
          path: `placements.${zoneKey}`,
          message: `Mandatory ${label} area is empty. Add a text box or image.`,
        });
      }
      if (zone.scale !== undefined && (zone.scale < 0.2 || zone.scale > 2.2)) {
        issues.push({
          level: "warning",
          path: `placements.${zoneKey}.scale`,
          message: `Scale ${zone.scale} may push ${label} outside safe print bounds.`,
        });
      }
      return true;
    };

    // 1. Front Left Chest
    if (!validateBlockZone("front_left_chest", "Front Left Chest", 300)) {
      const chest = placements.front_left_chest;
      if (!chest) {
        issues.push({
          level: "warning",
          path: "placements.front_left_chest",
          message: "Missing mandatory Front Left Chest university logo.",
        });
      } else if (chest.asset) {
        const key = normalizeAssetPath(chest.asset);
        const asset = resolveAsset(assets, chest.asset);
        if (!asset) {
          issues.push({
            level: "warning",
            path: "placements.front_left_chest.asset",
            message: `Asset not found: "${chest.asset}". Upload it via Open ZIP or + Add Image.`,
          });
        } else if (!key.toLowerCase().endsWith(".svg") && asset.width < 300) {
          issues.push({
            level: "warning",
            path: "placements.front_left_chest.asset",
            message: `Low-res raster logo (${asset.width}×${asset.height}px). SVG or ≥300px PNG recommended.`,
          });
        }
      }
    }

    // 2. Back
    if (!validateBlockZone("back", "Back", 1200)) {
      const back = placements.back;
      if (!back) {
        issues.push({
          level: "warning",
          path: "placements.back",
          message: "Missing mandatory Back department & program text.",
        });
      } else {
        if (!back.department_text?.text?.trim()) {
          issues.push({
            level: "warning",
            path: "placements.back.department_text.text",
            message: "Back department name is empty.",
          });
        }
        if (!back.program_text?.text?.trim()) {
          issues.push({
            level: "warning",
            path: "placements.back.program_text.text",
            message: "Back program & majors text is empty.",
          });
        }
      }
    }

    // 3. Left Sleeve
    if (!validateBlockZone("left_sleeve", "Left Sleeve", 300)) {
      const ls = placements.left_sleeve;
      if (!ls || (!ls.generation?.trim() && !ls.major?.trim() && !ls.asset)) {
        issues.push({
          level: "warning",
          path: "placements.left_sleeve",
          message: "Missing mandatory Left Sleeve generation & major abbreviation.",
        });
      }
    }

    // 4. Right Sleeve
    if (!validateBlockZone("right_sleeve", "Right Sleeve", 300)) {
      const rs = placements.right_sleeve;
      if (!rs || (!rs.generation?.trim() && !rs.major?.trim() && !rs.asset)) {
        issues.push({
          level: "warning",
          path: "placements.right_sleeve",
          message: "Missing mandatory Right Sleeve generation & major abbreviation.",
        });
      }
    }
  }

  return { config: issues.some((issue) => issue.level === "error") ? null : raw as ShirtConfig, issues };
}
