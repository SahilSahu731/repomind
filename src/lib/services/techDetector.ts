import fs from "node:fs";
import path from "node:path";
import type { FileNode, TechStack } from "@/types";

const FRAMEWORK_DEPS: Record<string, string> = {
  react: "React",
  "react-dom": "React",
  next: "Next.js",
  express: "Express",
  "@nestjs/core": "NestJS",
  "@prisma/client": "Prisma",
  tailwindcss: "Tailwind CSS",
  d3: "D3.js",
};

export async function detectTechStack(
  rootDir: string,
  flatFiles: FileNode[]
): Promise<TechStack> {
  const languages = new Set<string>();
  const frameworks = new Set<string>();
  const databases = new Set<string>();
  const tools = new Set<string>();
  const cicd = new Set<string>();
  const testing = new Set<string>();
  const dependencies: Record<string, string> = {};

  for (const file of flatFiles) {
    if (file.language) {
      languages.add(file.language);
    }

    if (file.path === "prisma/schema.prisma") {
      tools.add("Prisma");
      const schema = fs.readFileSync(path.join(rootDir, file.path), "utf8");
      const provider = schema.match(/\bdatasource\s+\w+\s*\{[^}]*?\bprovider\s*=\s*"([^"]+)"/)?.[1];
      const providers: Record<string, string> = {
        postgresql: "PostgreSQL", sqlite: "SQLite", mysql: "MySQL",
        mongodb: "MongoDB", sqlserver: "SQL Server", cockroachdb: "CockroachDB",
      };
      if (provider && providers[provider]) databases.add(providers[provider]);
    }

    if (/^next\.config\.(js|mjs|ts)$/.test(file.path)) {
      frameworks.add("Next.js");
    }

    if (/^\.github\/workflows\/[^/]+\.ya?ml$/i.test(file.path)) {
      cicd.add("GitHub Actions");
    }
  }

  const packageFile = flatFiles.find((f) => f.path === "package.json");
  if (packageFile) {
    const fullPath = path.join(rootDir, packageFile.path);
    let packageJson: { dependencies?: Record<string, string>; devDependencies?: Record<string, string> } = {};
    try {
      packageJson = JSON.parse(fs.readFileSync(fullPath, "utf8")) ?? {};
    } catch {
      // Other source files can still be analyzed when a manifest is incomplete.
    }

    for (const [dep, version] of Object.entries(packageJson.dependencies ?? {})) {
      dependencies[dep] = version;
      const mapped = FRAMEWORK_DEPS[dep];
      if (mapped) {
        frameworks.add(mapped);
      }
    }

    for (const dep of Object.keys(packageJson.devDependencies ?? {})) {
      if (FRAMEWORK_DEPS[dep]) frameworks.add(FRAMEWORK_DEPS[dep]);
      if (dep.includes("jest") || dep.includes("vitest")) {
        testing.add(dep.includes("jest") ? "Jest" : "Vitest");
      }
    }
  }

  return {
    languages: [...languages],
    frameworks: [...frameworks],
    databases: [...databases],
    tools: [...tools],
    cicd: [...cicd],
    testing: [...testing],
    dependencies,
  };
}
