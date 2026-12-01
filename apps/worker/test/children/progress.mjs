process.on("message", async (m) => {
  for (let i = 1; i <= 20; i++) process.send({ type: "progress", step: "parsing", done: i, total: 20 });
  process.send({ type: "result", graphPath: m.graphPath, summary: { files: 1 } }, () => process.disconnect());
});
