/** Token values from 02 §3 and §15, as literal colors so every SVG consumer (browsers, resvg) agrees. */
export interface ThemeColors {
  bg: string;
  canvas: string;
  surface: string;
  subtle: string;
  border: string;
  borderStrong: string;
  text: string;
  text2: string;
  muted: string;
  accentStrong: string;
  edge: string;
  edgeStrong: string;
  cycle: string;
  added: string;
  removed: string;
  changed: string;
  external: string;
  groups: readonly string[];
  /** Folder tint opacity (02 §3.2: 14% light, 22% dark). */
  tint: number;
}

export const LIGHT: ThemeColors = {
  bg: "#FAF9F5",
  canvas: "#F5F3EC",
  surface: "#FFFFFF",
  subtle: "#F0EEE6",
  border: "#E3DFD3",
  borderStrong: "#CBC6B8",
  text: "#141413",
  text2: "#3D3D3A",
  muted: "#6B6A63",
  accentStrong: "#C6613F",
  edge: "rgba(20,20,19,.28)",
  edgeStrong: "rgba(20,20,19,.6)",
  cycle: "#C23B3B",
  added: "#2F8F5B",
  removed: "#9C9A91",
  changed: "#B7791F",
  external: "#6B6A63",
  groups: ["#C6613F", "#5E7F4E", "#3E7CB1", "#8A5A9E", "#9A7412", "#2F8378", "#B04A68", "#5F6875"],
  tint: 0.14,
};

export const DARK: ThemeColors = {
  bg: "#141413",
  canvas: "#0E0E0D",
  surface: "#201F1D",
  subtle: "#1B1A18",
  border: "#34332F",
  borderStrong: "#4B4944",
  text: "#F5F4EE",
  text2: "#D2D0C7",
  muted: "#9C9A91",
  accentStrong: "#EB9C7E",
  edge: "rgba(245,244,238,.26)",
  edgeStrong: "rgba(245,244,238,.6)",
  cycle: "#F07070",
  added: "#5BC48A",
  removed: "#6F6D66",
  changed: "#E0B050",
  external: "#9C9A91",
  groups: ["#EB9C7E", "#9DC28A", "#7AB2E6", "#C79BDB", "#E0B050", "#6CCBBE", "#E98AA6", "#A7B0BD"],
  tint: 0.22,
};

/** System stacks (02 §4): embeds can't load web fonts. Inter comes first so resvg uses the bundled files. */
export const SANS = "Inter,ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif";
export const MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,monospace";
