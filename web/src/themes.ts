import { mixHex, type FrameColors, type FramekitTheme, type TonePalette } from "@bsommers/framekit/react";

export type ThemeId = "mordor" | "illuminated" | "dark" | "light";

export interface ThemeTokens {
  id: ThemeId;
  label: string;
  description: string;
  colorScheme: "dark" | "light";
  canvas: string;
  surface: string;
  surface2: string;
  ink: string;
  muted: string;
  divider: string;
  border: string;
  accent: string;
  onAccent: string;
  focus: string;
  success: string;
  warning: string;
  danger: string;
  info: string;
  radiusSm: string;
  radiusMd: string;
  radiusCard: string;
  glow: string;
}

export const THEME_TOKENS: Record<ThemeId, ThemeTokens> = {
  mordor: {
    id: "mordor",
    label: "Mordor",
    description: "Ash and basalt surfaces with ember accent",
    colorScheme: "dark",
    canvas: "#0E0B0A",
    surface: "#1A1412",
    surface2: "#251C19",
    ink: "#F2E6D8",
    muted: "#B9A596",
    divider: "#3A2C27",
    border: "#8F766A",
    accent: "#FF8A3D",
    onAccent: "#1A0A02",
    focus: "#FFC24B",
    success: "#9CCB6B",
    warning: "#F2C14E",
    danger: "#FF7A6E",
    info: "#8FB8D8",
    radiusSm: "2px",
    radiusMd: "4px",
    radiusCard: "4px",
    glow: "0 0 18px rgba(255, 138, 61, 0.16)",
  },
  illuminated: {
    id: "illuminated",
    label: "Illuminated",
    description: "Parchment, oxblood, and lapis double-rule framing",
    colorScheme: "light",
    canvas: "#F1E3BF",
    surface: "#FBF2D8",
    surface2: "#E9D7A8",
    ink: "#1F1408",
    muted: "#55432A",
    divider: "#C9AE6E",
    border: "#7D6128",
    accent: "#7A1C12",
    onAccent: "#FFF6DD",
    focus: "#14477A",
    success: "#245A2A",
    warning: "#6E4300",
    danger: "#8E1B1B",
    info: "#14477A",
    radiusSm: "2px",
    radiusMd: "4px",
    radiusCard: "6px",
    glow: "none",
  },
  dark: {
    id: "dark",
    label: "Dark",
    description: "High-contrast slate dark mode",
    colorScheme: "dark",
    canvas: "#0F1115",
    surface: "#171A20",
    surface2: "#21262E",
    ink: "#E8EBF0",
    muted: "#A7B0BD",
    divider: "#303743",
    border: "#737D8C",
    accent: "#8AB4FF",
    onAccent: "#0B1526",
    focus: "#8AB4FF",
    success: "#6FD08C",
    warning: "#F0C05A",
    danger: "#FF8F85",
    info: "#7CC7F2",
    radiusSm: "4px",
    radiusMd: "6px",
    radiusCard: "8px",
    glow: "none",
  },
  light: {
    id: "light",
    label: "Light",
    description: "Crisp neutral light mode",
    colorScheme: "light",
    canvas: "#F7F8FA",
    surface: "#FFFFFF",
    surface2: "#EDF0F4",
    ink: "#16191D",
    muted: "#525A66",
    divider: "#D8DDE4",
    border: "#737C8A",
    accent: "#1D4ED8",
    onAccent: "#FFFFFF",
    focus: "#1D4ED8",
    success: "#166534",
    warning: "#7A4B00",
    danger: "#B42318",
    info: "#075985",
    radiusSm: "4px",
    radiusMd: "6px",
    radiusCard: "8px",
    glow: "none",
  },
};

export const THEME_ORDER: ThemeId[] = ["mordor", "illuminated", "dark", "light"];

const SANS_STACK = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const MONO_STACK = 'ui-monospace, "SFMono-Regular", Menlo, Monaco, Consolas, "Liberation Mono", monospace';
const DISPLAY_STACK_ILLUMINATED = 'Georgia, "Palatino Linotype", Palatino, "Book Antiqua", serif';
const DISPLAY_STACK_MORDOR = '"Trebuchet MS", "Segoe UI", system-ui, sans-serif';

function buildTone(solid: string, tokens: ThemeTokens, contrast: string): FrameColors {
  return {
    solid,
    contrast,
    fg: solid,
    subtle: mixHex(solid, tokens.surface, tokens.colorScheme === "dark" ? 0.14 : 0.1),
    muted: mixHex(solid, tokens.surface, tokens.colorScheme === "dark" ? 0.22 : 0.16),
    border: mixHex(solid, tokens.border, 0.55),
    accent: solid,
    surface: tokens.surface,
    ink: tokens.ink,
  };
}

function buildFramekitTheme(tokens: ThemeTokens): FramekitTheme {
  const tones: TonePalette = {
    neutral: {
      solid: tokens.muted,
      contrast: tokens.colorScheme === "dark" ? tokens.canvas : "#FFFFFF",
      fg: tokens.ink,
      subtle: tokens.surface2,
      muted: tokens.divider,
      border: tokens.border,
      accent: tokens.muted,
      surface: tokens.surface,
      ink: tokens.ink,
    },
    primary: buildTone(tokens.accent, tokens, tokens.onAccent),
    success: buildTone(tokens.success, tokens, tokens.colorScheme === "dark" ? "#0B1606" : "#FFFFFF"),
    warning: buildTone(tokens.warning, tokens, tokens.colorScheme === "dark" ? "#1A1200" : "#FFFFFF"),
    danger: buildTone(tokens.danger, tokens, tokens.colorScheme === "dark" ? "#1D0706" : "#FFFFFF"),
    info: buildTone(tokens.info, tokens, tokens.colorScheme === "dark" ? "#061520" : "#FFFFFF"),
  };

  return {
    name: tokens.id,
    label: tokens.label,
    hint: tokens.description,
    source: "one-ring-phase5-web",
    canvas: tokens.canvas,
    panel: tokens.surface,
    ink: tokens.ink,
    mutedText: tokens.muted,
    fonts: {
      sans: SANS_STACK,
      mono: MONO_STACK,
      display:
        tokens.id === "illuminated"
          ? DISPLAY_STACK_ILLUMINATED
          : tokens.id === "mordor"
            ? DISPLAY_STACK_MORDOR
            : SANS_STACK,
    },
    radii: {
      sm: tokens.radiusSm,
      md: tokens.radiusMd,
      card: tokens.radiusCard,
      pill: "9999px",
    },
    tones,
    defaults: {
      variant: "surface",
      tone: "neutral",
      radius: tokens.radiusCard,
    },
    effects: {
      glow: tokens.glow,
      scanlines: "none",
      grid: "none",
    },
    colorScheme: tokens.colorScheme,
  };
}

export const FRAMEKIT_THEMES: Record<ThemeId, FramekitTheme> = {
  mordor: buildFramekitTheme(THEME_TOKENS.mordor),
  illuminated: buildFramekitTheme(THEME_TOKENS.illuminated),
  dark: buildFramekitTheme(THEME_TOKENS.dark),
  light: buildFramekitTheme(THEME_TOKENS.light),
};

export function loadSavedTheme(): ThemeId {
  try {
    const saved = localStorage.getItem("repograph-theme");
    if (saved === "mordor" || saved === "illuminated" || saved === "dark" || saved === "light") {
      return saved;
    }
  } catch {
    // ignore storage failures
  }
  return "mordor";
}

export function applyTheme(id: ThemeId): void {
  document.documentElement.setAttribute("data-theme", id);
  try {
    localStorage.setItem("repograph-theme", id);
  } catch {
    // ignore storage failures
  }
}

export function themeStyleVars(tokens: ThemeTokens): Record<string, string> {
  return {
    "--or-canvas": tokens.canvas,
    "--or-surface": tokens.surface,
    "--or-surface-2": tokens.surface2,
    "--or-ink": tokens.ink,
    "--or-muted": tokens.muted,
    "--or-divider": tokens.divider,
    "--or-border": tokens.border,
    "--or-accent": tokens.accent,
    "--or-on-accent": tokens.onAccent,
    "--or-focus": tokens.focus,
    "--or-success": tokens.success,
    "--or-warning": tokens.warning,
    "--or-danger": tokens.danger,
    "--or-info": tokens.info,
    "--fk-focus-ring": tokens.focus,
  };
}
