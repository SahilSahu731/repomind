# @repomind/render

## 0.1.0

### Minor Changes

- d321161: `renderDiffMarkdown` and `codeSpan` move from the CLI into `@repomind/render`, so the website's compare page and `repomind diff --format markdown` write the same report. The live summary line now says "1 file" and "1 cycle" in the singular.
- d321161: `renderEmbedSvg` draws a folder-level map that stays readable at README size, and `renderMessageSvg` draws a short notice. Arrows no longer cross the labels of closed folders in SVG output.
- d3a2f69: `npx repomind` opens the map of the current folder in your browser, with source peek and an "Open file" link to your editor. `repomind export` writes the graph as JSON, Mermaid, SVG, PNG or DOT. `repomind diff <base> [head]` compares the structure of two git refs as text, Markdown or JSON. First release of the layout and render packages they use.

### Patch Changes

- Updated dependencies [d3a2f69]
- Updated dependencies [d3a2f69]
- Updated dependencies [d3a2f69]
  - @repomind/core@0.1.0
  - @repomind/layout@0.1.0
