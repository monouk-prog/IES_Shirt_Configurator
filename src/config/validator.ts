import yaml from "js-yaml";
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
  const check = (path: string, type: "mapping" | "string" | "number" | "authors", nullable = false): void => {
    const value = valueAt(path);
    if (value === undefined || (nullable && value === null)) return;
    let valid = false;
    if (type === "mapping") valid = value !== null && typeof value === "object" && !Array.isArray(value);
    else if (type === "number") valid = typeof value === "number" && Number.isFinite(value);
    else if (type === "authors") valid = Array.isArray(value) && value.every((author) => typeof author === "string");
    else valid = typeof value === "string";
    if (!valid) issues.push({ level: "error", path, message: `Expected ${type === "authors" ? "a list of author names" : `a ${type}`}.` });
  };

  for (const section of ["meta", "colors", "placements", "patterns"]) check(section, "mapping");
  for (const key of ["class_name", "design_name"]) check(`meta.${key}`, "string");
  check("meta.authors", "authors");
  for (const key of ["body", "collar", "placket", "cuffs", "buttons"]) check(`colors.${key}`, "string");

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
    for (const number of ["scale", "rotation", "size"]) check(`${path}.${number}`, "number");
    check(`${path}.offset`, "mapping", true);
    check(`${path}.offset.x`, "number");
    check(`${path}.offset.y`, "number");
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

export function parseAndValidateYaml(
  yamlText: string,
  assets: Map<string, LoadedAsset>,
): { config: ShirtConfig | null; issues: ValidationIssue[] } {
  const issues: ValidationIssue[] = [];

  let parsed: unknown;
  try {
    parsed = yaml.load(yamlText);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    issues.push({
      level: "error",
      path: "shirt.yaml",
      message: `YAML syntax error: ${msg}`,
    });
    return { config: null, issues };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    issues.push({
      level: "error",
      path: "shirt.yaml",
      message: "Root YAML document must be a mapping/object.",
    });
    return { config: null, issues };
  }

  validateStructure(parsed as Record<string, unknown>, issues);
  if (issues.some((issue) => issue.level === "error")) return { config: null, issues };

  const raw = parsed as Partial<ShirtConfig>;

  // Validate colors
  const colors = raw.colors;
  if (!colors || typeof colors !== "object") {
    issues.push({
      level: "error",
      path: "colors",
      message: "Missing required 'colors' section.",
    });
  } else {
    for (const key of ["body", "collar", "placket", "cuffs", "buttons"] as const) {
      const val = colors[key];
      if (!val || typeof val !== "string" || !HEX_COLOR_RE.test(val)) {
        issues.push({
          level: "warning",
          path: `colors.${key}`,
          message: `Color '${key}' should be a valid hex code (e.g. #1B2A4A).`,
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
    // 1. Front Left Chest
    const chest = placements.front_left_chest;
    if (!chest) {
      issues.push({
        level: "warning",
        path: "placements.front_left_chest",
        message: "Missing mandatory Front Left Chest university logo.",
      });
    } else {
      if (chest.asset) {
        const key = normalizeAssetPath(chest.asset);
        const asset = resolveAsset(assets, chest.asset);
        if (!asset) {
          issues.push({
            level: "warning",
            path: "placements.front_left_chest.asset",
            message: `Asset not found: "${chest.asset}". Upload it via Load Folder/ZIP or + Add Image.`,
          });
        } else if (!key.toLowerCase().endsWith(".svg") && asset.width < 300) {
          issues.push({
            level: "warning",
            path: "placements.front_left_chest.asset",
            message: `Low-res raster logo (${asset.width}×${asset.height}px). SVG or ≥300px PNG recommended.`,
          });
        }
      } else if (chest.type === "image" || chest.type === "both") {
        issues.push({
          level: "warning",
          path: "placements.front_left_chest.asset",
          message: "Front Left Chest logo asset is empty.",
        });
      }
      if (chest.scale !== undefined && (chest.scale < 0.2 || chest.scale > 2.2)) {
        issues.push({
          level: "warning",
          path: "placements.front_left_chest.scale",
          message: `Scale ${chest.scale} may push the chest logo outside safe print bounds.`,
        });
      }
    }

    // 2. Back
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
      if (back.asset) {
        const key = normalizeAssetPath(back.asset);
        const asset = resolveAsset(assets, back.asset);
        if (!asset) {
          issues.push({
            level: "warning",
            path: "placements.back.asset",
            message: `Back asset not found: "${back.asset}".`,
          });
        } else if (!key.toLowerCase().endsWith(".svg") && asset.width < 1200) {
          issues.push({
            level: "warning",
            path: "placements.back.asset",
            message: `Back graphic is ${asset.width}px wide. Competition recommends vector or 300 DPI (~3000px).`,
          });
        }
      }
    }

    // 3. Left Sleeve
    const ls = placements.left_sleeve;
    if (!ls || (!ls.generation?.trim() && !ls.major?.trim() && !ls.asset)) {
      issues.push({
        level: "warning",
        path: "placements.left_sleeve",
        message: "Missing mandatory Left Sleeve generation & major abbreviation.",
      });
    } else if (ls.asset && !resolveAsset(assets, ls.asset)) {
      issues.push({
        level: "warning",
        path: "placements.left_sleeve.asset",
        message: `Left sleeve asset not found: "${ls.asset}".`,
      });
    }

    // 4. Right Sleeve
    const rs = placements.right_sleeve;
    if (!rs || (!rs.generation?.trim() && !rs.major?.trim() && !rs.asset)) {
      issues.push({
        level: "warning",
        path: "placements.right_sleeve",
        message: "Missing mandatory Right Sleeve generation & major abbreviation.",
      });
    } else if (rs.asset && !resolveAsset(assets, rs.asset)) {
      issues.push({
        level: "warning",
        path: "placements.right_sleeve.asset",
        message: `Right sleeve asset not found: "${rs.asset}".`,
      });
    }
  }

  return { config: issues.some((issue) => issue.level === "error") ? null : raw as ShirtConfig, issues };
}
