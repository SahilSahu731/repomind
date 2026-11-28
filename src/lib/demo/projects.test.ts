import assert from "node:assert/strict";
import test from "node:test";
import {
  createDemoReport,
  demoProjects,
  getDemoConnections,
  getDemoProject,
  searchDemoFiles,
} from "./projects";

test("every dependency and reading step points to a file in its own demo", () => {
  assert.equal(
    new Set(demoProjects.map((project) => project.id)).size,
    demoProjects.length,
  );
  for (const project of demoProjects) {
    const paths = new Set(project.files.map((file) => file.path));
    assert.equal(paths.size, project.files.length);
    for (const edge of project.connections) {
      assert.ok(
        paths.has(edge.source),
        `${project.id}: missing source ${edge.source}`,
      );
      assert.ok(
        paths.has(edge.target),
        `${project.id}: missing target ${edge.target}`,
      );
      assert.notEqual(edge.source, edge.target);
    }
    for (const step of project.guide) assert.ok(paths.has(step.file));
    for (const layer of project.modules)
      assert.ok(project.files.some((file) => file.layer === layer.name));
  }
});

test("search matches filenames, responsibilities, and architectural layers", () => {
  const project = getDemoProject("northstar");
  assert.equal(
    searchDemoFiles(project, "  ORDERS.TS  ")[0].path,
    "src/services/orders.ts",
  );
  assert.ok(searchDemoFiles(project, "database").length > 0);
  assert.ok(
    searchDemoFiles(project, "Infrastructure").every(
      (file) => file.layer === "Infrastructure",
    ),
  );
  assert.equal(searchDemoFiles(project, "no-such-demo-file").length, 0);
  assert.equal(searchDemoFiles(project, "").length, project.files.length);
});

test("file inspection distinguishes imports from incoming dependencies", () => {
  const project = getDemoProject("northstar");
  const database = getDemoConnections(project, "src/lib/db.ts");
  assert.equal(database.imports.length, 0);
  assert.deepEqual(database.usedBy.sort(), [
    "src/lib/auth.ts",
    "src/services/catalog.ts",
    "src/services/orders.ts",
  ]);
  const page = getDemoConnections(project, "src/app/page.tsx");
  assert.equal(page.usedBy.length, 0);
  assert.ok(page.imports.includes("src/components/catalog.tsx"));
});

test("an unknown sample safely falls back and switching projects changes the data", () => {
  assert.equal(getDemoProject("missing").id, "northstar");
  assert.equal(getDemoProject("fieldnotes").id, "fieldnotes");
  assert.notEqual(
    getDemoProject("fieldnotes").files[0].path,
    getDemoProject("northstar").files[0].path,
  );
});

test("export contains the selected sample and clearly identifies fictional demo data", () => {
  for (const project of demoProjects) {
    const report = createDemoReport(project);
    assert.ok(report.includes(project.name));
    assert.ok(
      report.includes("curated demo data, not a live repository analysis"),
    );
    for (const file of project.files) assert.ok(report.includes(file.path));
    for (const step of project.guide) assert.ok(report.includes(step.title));
    assert.ok(!report.includes("undefined"));
  }
});
