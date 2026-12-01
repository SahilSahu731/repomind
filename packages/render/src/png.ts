import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";

/**
 * PNG rasterization (05 §4.3) for OG images and exports. Node only (a native module), so it
 * lives in the `@repomind/render/png` entry point and never reaches browser bundles.
 * Text uses the bundled Inter files; system fonts are never loaded, so output is the same everywhere.
 */

const font = (name: string): string => fileURLToPath(new URL(`../fonts/${name}`, import.meta.url));
export const INTER_FONT_FILES = [font("Inter-Regular.ttf"), font("Inter-SemiBold.ttf")];

export interface PngOptions {
  /** Output width in px (the height follows the aspect ratio). Defaults to the SVG's width. */
  width?: number;
  /** Fill behind transparent areas, e.g. "#FAF9F5". */
  background?: string;
}

export function renderPng(svg: string, options: PngOptions = {}): Buffer {
  const resvg = new Resvg(svg, {
    ...(options.width ? { fitTo: { mode: "width" as const, value: Math.round(options.width) } } : {}),
    ...(options.background ? { background: options.background } : {}),
    font: {
      fontFiles: INTER_FONT_FILES,
      loadSystemFonts: false,
      defaultFontFamily: "Inter",
      sansSerifFamily: "Inter",
      monospaceFamily: "Inter",
    },
    // Never fetch anything referenced by the SVG.
    imageRendering: 0,
    shapeRendering: 2,
    textRendering: 1,
  });
  return resvg.render().asPng();
}
