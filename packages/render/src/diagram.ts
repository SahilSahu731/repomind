import type { RepoGraph } from "@repomind/core/graph";
import { aggregate, layoutGraph, type Direction, type ElkLike, type ViewState } from "@repomind/layout";
import { renderSvg, type SvgOptions } from "./svg";

export interface DiagramOptions extends SvgOptions {
  /** Most boxes to show (02 §11: embeds show at most 40). */
  items?: number;
  direction?: Direction;
  /** Extra view settings; the defaults give a folder-level picture without packages. */
  view?: ViewState;
  elk?: ElkLike;
}

/**
 * A static, folder-level diagram of a whole graph: aggregate (05 §4.1), lay out (05 §4.2), and
 * render (05 §4.3). Used for README embeds, OG images, and `pnpm analyze --svg`.
 */
export async function renderDiagramSvg(graph: RepoGraph, options: DiagramOptions = {}): Promise<string> {
  const visible = aggregate(graph, {
    initialItems: options.items ?? 40,
    ...options.view,
    // Edges into one "Packages" box cross the whole picture; static diagrams leave packages out.
    hide: { packages: true, ...options.view?.hide },
  });
  const layout = await layoutGraph(visible, {
    direction: options.direction ?? "RIGHT",
    ...(options.elk ? { elk: options.elk } : {}),
  });
  const { items: _items, direction: _direction, view: _view, elk: _elk, ...svg } = options;
  return renderSvg(layout, svg);
}
