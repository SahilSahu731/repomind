# @repomind/render

Draws [RepoMind](https://github.com/SahilSahu731/repomind) graphs as SVG, PNG, Mermaid, Graphviz DOT, JSON and badges.

```ts
import { analyze } from "@repomind/core";
import { renderDiagramSvg } from "@repomind/render";
import { renderPng } from "@repomind/render/png"; // Node.js only

const { graph } = await analyze({ root: "." });
const svg = await renderDiagramSvg(graph, { theme: "auto" });
const png = renderPng(svg, { width: 1600 });
```

File names are escaped in every format, and SVG output never contains scripts or links to other hosts.

MIT. The bundled Inter font is under the SIL Open Font License (`fonts/OFL.txt`).
