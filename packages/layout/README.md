# @repomind/layout

Turns a [RepoMind](https://github.com/SahilSahu731/repomind) graph into a readable picture: groups files into folders, then positions the boxes and arrows with [ELK](https://github.com/kieler/elkjs). Works in browsers and in Node.js 22 or later.

```ts
import { analyze } from "@repomind/core";
import { aggregate, layoutGraph } from "@repomind/layout";

const { graph } = await analyze({ root: "." });
const visible = aggregate(graph, { initialItems: 40 });
const layout = await layoutGraph(visible, { direction: "RIGHT" });
```

`aggregate` also takes a file to focus on, what to hide, or a diff to draw. The same graph and options always give the same layout.

MIT. ELK, a dependency, is EPL-2.0.
