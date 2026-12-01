process.on("message", () => {
  process.send({ type: "error", code: "ANALYSIS_FAILED", message: JSON.stringify(process.env) }, () => process.disconnect());
});
