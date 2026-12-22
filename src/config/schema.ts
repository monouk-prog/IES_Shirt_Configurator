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

export interface ShirtConfig {
  meta: {
    class_name: string;
    design_name: string;
    authors: string[];
  };
  colors: {
    body: string;
    body_gradient?: BodyGradientConfig;
    collar: string;
    trim?: string;
    placket: string;
    buttons: string;
  };
  patterns?: {
    collar_stripes?: StripePattern;
    cuff_stripes?: StripePattern;
  };
  placements: {
    front_left_chest?: ChestPlacement;
    back?: BackPlacement;
    left_sleeve?: SleevePlacement;
    right_sleeve?: SleevePlacement;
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
  },
  placements: {
    front_left_chest: {
      type: "image",
      asset: "assets/Institute_of_Technology_of_Cambodia_logo.png",
      offset: { x: 0, y: 0 },
      scale: 1.0,
      rotation: 0,
    },
    back: {
      department_text: {
        text: "International Programme",
        font: "Montserrat, sans-serif",
        color: "#1B2A4A",
        size: 67,
        offset: { x: 0, y: 0 },
      },
      program_text: {
        text: "Computer Science • Business • Engineering",
        font: "Inter, sans-serif",
        color: "#334155",
        size: 26,
        offset: { x: 0, y: 0 },
      },
      asset: null,
    },
    left_sleeve: {
      generation: "Gen 1",
      major: "CS",
      font: "Montserrat, sans-serif",
      color: "#1B2A4A",
      asset: null,
      offset: { x: 0, y: 0 },
      scale: 1.0,
      rotation: 0,
    },
    right_sleeve: {
      generation: "Gen 1",
      major: "CS",
      font: "Montserrat, sans-serif",
      color: "#1B2A4A",
      asset: null,
      offset: { x: 0, y: 0 },
      scale: 1.0,
      rotation: 0,
    },
  },
};
