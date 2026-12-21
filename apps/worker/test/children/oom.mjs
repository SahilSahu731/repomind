const hog = [];
process.on("message", () => {
  for (;;) hog.push(new Array(1e6).fill(Math.random()));
});
