export interface Offset2D {
  x: number;
  y: number;
}

export interface StripePattern {
  enabled: boolean;
  colors: string[];
  width: number;
}

export interface TextPlacement {
  text: string;
  font: string;
  color: string;
  size: number;
  offset?: Offset2D;
}

export interface ChestPlacement {
  type: "image" | "text" | "both";
  asset?: string | null;
  text?: string;
  font?: string;
  color?: string;
  size?: number;
  offset?: Offset2D;
  scale?: number;
  rotation?: number;
}

export interface BackPlacement {
  department_text?: TextPlacement;
  program_text?: TextPlacement;
  asset?: string | null;
  offset?: Offset2D;
  scale?: number;
  rotation?: number;
}

export interface SleevePlacement {
  generation?: string;
  major?: string;
  font?: string;
  color?: string;
  asset?: string | null;
  offset?: Offset2D;
  scale?: number;
  rotation?: number;
}

export interface GradientLayer {
  angle: number;
  stops: string[];
  opacity?: number;
}

export interface BodyGradientConfig {
  enabled: boolean;
  /** Legacy 2-stop end color (kept for compatibility when stops is omitted). */
  color_end?: string;
  /** Extra gradient color stops after `colors.body` (total stops = 1 + stops.length, max 5 total). */
  stops?: string[];
  /** Optional percentage position (0–100) for each total stop [body, ...stops]. */
  positions?: number[];
  angle: number;
  /** Optional additional gradient layers blended at their own angles (max 2 extra layers). */
  layers?: GradientLayer[];
}

export type TextAlign = "left" | "center" | "right" | "justify";

export interface TextSpan {
  text: string;
  color?: string;
  size?: number;
  bold?: boolean;
  italic?: boolean;
  font?: string;
}

export interface TextBlock {
  type: "text";
  align?: TextAlign;
  font?: string;
  color?: string;
  size?: number;
  spans: TextSpan[];
  offset?: Offset2D;
  rotation?: number;
}

export interface ImageBlock {
  type: "image";
  asset: string | null;
  scale?: number;
  rotation?: number;
  offset?: Offset2D;
}

export interface LineBlock {
  type: "line";
  coming_soon?: boolean;
}

export type ZoneBlock = TextBlock | ImageBlock | LineBlock;

export interface ZonePlacement {
  /** When true (default), blocks stack automatically using padding, gap, and zone alignment.
   *  When false, each block uses freeform offset (x, y) measured from the UV map center (0, 0). */
  auto_layout?: boolean;
  /** Uniform safe-area padding fallback (%) in auto_layout mode (0..45, default 6). */
  padding?: number;
  /** Figma-style per-side padding (%) pushing objects inward from each edge (0..45). */
  padding_top?: number;
  padding_right?: number;
  padding_bottom?: number;
  padding_left?: number;
  /** Horizontal alignment inside the zone when auto_layout is enabled. */
  align_h?: "left" | "center" | "right";
  /** Vertical alignment inside the zone when auto_layout is enabled. */
  align_v?: "top" | "center" | "bottom";
  /** Top-down gap (px) between stacked blocks in this area. */
  gap?: number;
  /** Unified ordered list of content blocks. */
  blocks?: ZoneBlock[];
  /** Whole-zone transform applied when projecting the decal. */
  offset?: Offset2D;
  scale?: number;
  rotation?: number;

  // Legacy per-zone fields kept optional for backwards compatibility.
  type?: "image" | "text" | "both";
  asset?: string | null;
  text?: string;
  font?: string;
  color?: string;
  size?: number;
  department_text?: TextPlacement;
  program_text?: TextPlacement;
  generation?: string;
  major?: string;
}

export type LineTarget = "body" | "collar" | "left_trim" | "right_trim";

export interface LineStyle {
  target: LineTarget;
  color: string;
  thickness: number; // % of target height (0.5..15)
  height: number;    // % along target height (0..100)
  rotation: number;  // degrees (-90..90) roll / side-to-side tilt
  pitch?: number;    // degrees (-90..90) front-to-back tilt
}

export type FabricType = "cotton" | "polyester" | "denim";

export interface ShirtConfig {
  meta: {
    class_name: string;
    design_name: string;
    authors: string[];
  };
  fabric?: FabricType;
  colors: {
    body: string;
    body_gradient?: BodyGradientConfig;
    collar: string;
    trim?: string | null;
    show_trim?: boolean;
    placket: string;
    buttons: string;
  };
  patterns?: {
    collar_stripes?: StripePattern;
    cuff_stripes?: StripePattern;
    lines?: LineStyle[];
  };
  placements: {
    front_left_chest?: ZonePlacement;
    back?: ZonePlacement;
    left_sleeve?: ZonePlacement;
    right_sleeve?: ZonePlacement;
  };
}

export interface ValidationIssue {
  level: "error" | "warning";
  path: string;
  message: string;
}

export interface LoadedAsset {
  path: string;
  blob: Blob;
  url: string;
  image: HTMLImageElement;
  width: number;
  height: number;
}

export const DEFAULT_CONFIG: ShirtConfig = {
  meta: {
    class_name: "",
    design_name: "",
    authors: [],
  },
  fabric: "cotton",
  colors: {
    body: "#F5F5F0",
    body_gradient: {
      enabled: false,
      stops: ["#1B2A4A"],
      angle: 0,
    },
    collar: "#1B2A4A",
    placket: "#1B2A4A",
    buttons: "#FFFFFF",
  },
  patterns: {
    collar_stripes: {
      enabled: false,
      colors: ["#FFFFFF"],
      width: 6,
    },
    cuff_stripes: {
      enabled: false,
      colors: ["#FFFFFF"],
      width: 6,
    },
    lines: [],
  },
  placements: {
    front_left_chest: {
      gap: 24,
      blocks: [
        {
          type: "image",
          asset: "assets/Institute_of_Technology_of_Cambodia_logo.png",
          offset: { x: 0, y: 0 },
          scale: 1.0,
          rotation: 0,
        },
      ],
      offset: { x: 0, y: 0 },
      scale: 1.0,
      rotation: 0,
    },
    back: {
      gap: 2,
      blocks: [
        {
          type: "text",
          align: "center",
          font: "Montserrat, sans-serif",
          color: "#1B2A4A",
          size: 67,
          spans: [
            {
              text: "International Programme",
              bold: true,
              size: 53,
              italic: false,
              color: "#CA8A04",
            },
          ],
          offset: { x: 0, y: 0 },
        },
        {
          type: "text",
          align: "center",
          font: "Inter, sans-serif",
          color: "#334155",
          size: 26,
          spans: [{ text: "Computer Science •  AI Engineering and Cyber Security" }],
          offset: { x: 0, y: 0 },
        },
      ],
      offset: { x: 0, y: 0 },
      scale: 1.0,
      rotation: 0,
    },
    left_sleeve: {
      gap: 16,
      blocks: [
        {
          type: "text",
          align: "center",
          font: "Montserrat, sans-serif",
          color: "#1B2A4A",
          size: 102,
          spans: [
            {
              size: 110,
              bold: true,
              font: '"Courier New", monospace',
              italic: true,
              text: "Genie 1\n",
              color: "#CA8A04",
            },
            {
              size: 75,
              bold: false,
              font: '"Courier New", monospace',
              italic: false,
              text: "AIECS",
            },
          ],
          offset: { x: 0, y: 0 },
        },
      ],
      offset: { x: 0, y: 0 },
      scale: 1.0,
      rotation: 0,
    },
    right_sleeve: {
      gap: 16,
      blocks: [
        {
          type: "text",
          align: "center",
          font: "Montserrat, sans-serif",
          color: "#1B2A4A",
          size: 102,
          spans: [
            {
              size: 110,
              bold: true,
              font: '"Courier New", monospace',
              italic: true,
              text: "Genie 1\n",
              color: "#CA8A04",
            },
            {
              size: 75,
              bold: false,
              font: '"Courier New", monospace',
              italic: false,
              text: "AIECS",
            },
          ],
          offset: { x: 0, y: 0 },
        },
      ],
      offset: { x: 0, y: 0 },
      scale: 1.0,
      rotation: 0,
    },
  },
};
