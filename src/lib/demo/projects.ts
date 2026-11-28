export interface DemoFile {
  path: string;
  layer: string;
  summary: string;
  source: string;
  x: number;
  y: number;
}

export interface DemoProject {
  id: string;
  name: string;
  repository: string;
  description: string;
  stack: string[];
  files: DemoFile[];
  connections: { source: string; target: string }[];
  modules: { name: string; description: string; directory: string }[];
  guide: { title: string; description: string; file: string }[];
  insight: string;
}

export const demoProjects: DemoProject[] = [
  {
    id: "northstar",
    name: "Northstar Storefront",
    repository: "sample / northstar-storefront",
    description:
      "A small storefront with a product catalog and an authenticated order API. Follow a request from the page to the service layer and into the database.",
    stack: ["TypeScript", "Next.js", "PostgreSQL"],
    insight:
      "The order service is shared by the API layer and depends on the database. Review its validation before changing the checkout flow.",
    files: [
      {
        path: "src/app/page.tsx",
        layer: "Interface",
        summary:
          "The storefront entry point. Loads the product catalog and passes it to the catalog component.",
        x: 14,
        y: 24,
        source: `import { Catalog } from "../components/catalog";
import { getProducts } from "../services/catalog";

export default async function Storefront() {
  const products = await getProducts();
  return <main><h1>Northstar</h1><Catalog products={products} /></main>;
}`,
      },
      {
        path: "src/components/catalog.tsx",
        layer: "Interface",
        summary:
          "Renders product cards from the catalog passed in by the page. It does not query the database.",
        x: 37,
        y: 16,
        source: `type Product = { id: string; name: string; price: number };

export function Catalog({ products }: { products: Product[] }) {
  return <ul>{products.map((product) => (
    <li key={product.id}>
      <h2>{product.name}</h2>
      <p>{product.price.toFixed(2)}</p>
    </li>
  ))}</ul>;
}`,
      },
      {
        path: "src/services/catalog.ts",
        layer: "Services",
        summary:
          "Reads available products through the shared database client. Keeps catalog queries out of the UI.",
        x: 61,
        y: 24,
        source: `import { db } from "../lib/db";

export async function getProducts() {
  return db.product.findMany({
    where: { published: true },
    orderBy: { name: "asc" },
  });
}`,
      },
      {
        path: "src/lib/db.ts",
        layer: "Infrastructure",
        summary:
          "The shared Prisma database connection. Both catalog and order services depend on this boundary.",
        x: 85,
        y: 43,
        source: `import { PrismaClient } from "@prisma/client";

const globalDatabase = globalThis as unknown as { db?: PrismaClient };
export const db = globalDatabase.db ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalDatabase.db = db;
}`,
      },
      {
        path: "src/app/api/orders/route.ts",
        layer: "API",
        summary:
          "The order endpoint. Checks the current user, validates input, and delegates order creation to the service.",
        x: 14,
        y: 74,
        source: `import { requireUser } from "../../../lib/auth";
import { orderSchema } from "../../../lib/schema";
import { createOrder } from "../../../services/orders";

export async function POST(request: Request) {
  const user = await requireUser(request);
  const input = orderSchema.parse(await request.json());
  const order = await createOrder(user.id, input);
  return Response.json(order, { status: 201 });
}`,
      },
      {
        path: "src/services/orders.ts",
        layer: "Services",
        summary:
          "Creates orders for authenticated users. This is the business-logic boundary to review before changing checkout.",
        x: 37,
        y: 77,
        source: `import { db } from "../lib/db";
import type { OrderInput } from "../lib/schema";

export async function createOrder(userId: string, input: OrderInput) {
  return db.order.create({
    data: { userId, productId: input.productId, quantity: input.quantity },
  });
}`,
      },
      {
        path: "src/lib/auth.ts",
        layer: "Infrastructure",
        summary:
          "Checks the session cookie and rejects requests without a valid user. Authentication happens before order creation.",
        x: 61,
        y: 66,
        source: `import { db } from "./db";

export async function requireUser(request: Request) {
  const cookie = request.headers.get("cookie") ?? "";
  const token = cookie.match(/session=([^;]+)/)?.[1];
  const session = token ? await db.session.findUnique({ where: { token } }) : null;
  if (!session || session.expiresAt < new Date()) throw new Error("Unauthorized");
  return { id: session.userId };
}`,
      },
      {
        path: "src/lib/schema.ts",
        layer: "Infrastructure",
        summary:
          "Defines the order input contract. Invalid quantities and missing product IDs are rejected at the API boundary.",
        x: 85,
        y: 85,
        source: `import { z } from "zod";

export const orderSchema = z.object({
  productId: z.string().min(1),
  quantity: z.number().int().min(1).max(20),
});

export type OrderInput = z.infer<typeof orderSchema>;`,
      },
    ],
    connections: [
      { source: "src/app/page.tsx", target: "src/components/catalog.tsx" },
      { source: "src/app/page.tsx", target: "src/services/catalog.ts" },
      { source: "src/services/catalog.ts", target: "src/lib/db.ts" },
      { source: "src/app/api/orders/route.ts", target: "src/lib/auth.ts" },
      { source: "src/app/api/orders/route.ts", target: "src/lib/schema.ts" },
      {
        source: "src/app/api/orders/route.ts",
        target: "src/services/orders.ts",
      },
      { source: "src/services/orders.ts", target: "src/lib/db.ts" },
      { source: "src/services/orders.ts", target: "src/lib/schema.ts" },
      { source: "src/lib/auth.ts", target: "src/lib/db.ts" },
    ],
    modules: [
      {
        name: "Interface",
        directory: "src/app + src/components",
        description:
          "The storefront page and the components that render the catalog.",
      },
      {
        name: "API",
        directory: "src/app/api",
        description:
          "The request boundary: authenticate, validate, then call a service.",
      },
      {
        name: "Services",
        directory: "src/services",
        description:
          "Catalog queries and order creation, separated from presentation.",
      },
      {
        name: "Infrastructure",
        directory: "src/lib",
        description:
          "Shared database access, input contracts, and session validation.",
      },
    ],
    guide: [
      {
        title: "Start with the storefront page",
        file: "src/app/page.tsx",
        description:
          "See how the page loads products and passes them into the UI. This is the quickest way to understand the user-facing entry point.",
      },
      {
        title: "Follow the catalog query",
        file: "src/services/catalog.ts",
        description:
          "Trace data from the page into the service and database. Notice that the UI does not construct its own queries.",
      },
      {
        title: "Walk through an order request",
        file: "src/app/api/orders/route.ts",
        description:
          "Read the authentication and validation steps before following createOrder. The endpoint is the boundary around checkout.",
      },
      {
        title: "Inspect the shared data boundary",
        file: "src/lib/db.ts",
        description:
          "Both service modules share this client. Changes here can affect the catalog, orders, and session validation.",
      },
    ],
  },
  {
    id: "fieldnotes",
    name: "Fieldnotes",
    repository: "sample / fieldnotes",
    description:
      "A note-taking app with a reactive client store and a server API. Explore how a new note moves from the interface into persistent storage.",
    stack: ["TypeScript", "SvelteKit", "SQLite"],
    insight:
      "The client store owns UI state while the server service owns persistence. Keep that boundary intact when adding editing or optimistic updates.",
    files: [
      {
        path: "src/routes/+page.svelte",
        layer: "Interface",
        summary:
          "The notes screen. Renders the note list and uses the client store to create a note.",
        x: 14,
        y: 24,
        source: `<script lang="ts">
  import NoteList from "$lib/components/NoteList.svelte";
  import { addNote } from "$lib/stores/notes";
  let title = "";
</script>

<form on:submit|preventDefault={() => addNote(title)}>
  <input bind:value={title} aria-label="Note title" />
  <button>Add note</button>
</form>
<NoteList />`,
      },
      {
        path: "src/lib/components/NoteList.svelte",
        layer: "Interface",
        summary:
          "Subscribes to the notes store and renders a list. Its only responsibility is presentation.",
        x: 37,
        y: 16,
        source: `<script lang="ts">
  import { notes } from "$lib/stores/notes";
</script>

<ul>
  {#each $notes as note (note.id)}
    <li>{note.title}</li>
  {/each}
</ul>`,
      },
      {
        path: "src/lib/stores/notes.ts",
        layer: "State",
        summary:
          "The reactive client store. Calls the API and updates the visible notes after a successful response.",
        x: 61,
        y: 24,
        source: `import { writable } from "svelte/store";
import { createNote } from "../api";
import type { Note } from "../types";

export const notes = writable<Note[]>([]);

export async function addNote(title: string) {
  const note = await createNote(title);
  notes.update((current) => [note, ...current]);
}`,
      },
      {
        path: "src/lib/api.ts",
        layer: "State",
        summary:
          "The client-side HTTP boundary. Sends note creation requests and rejects unsuccessful responses.",
        x: 85,
        y: 43,
        source: `import type { Note } from "./types";

export async function createNote(title: string): Promise<Note> {
  const response = await fetch("/api/notes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title }),
  });
  if (!response.ok) throw new Error("Could not create note");
  return response.json();
}`,
      },
      {
        path: "src/routes/api/notes/+server.ts",
        layer: "API",
        summary:
          "Validates note titles at the server boundary and delegates persistence to the notes service.",
        x: 14,
        y: 74,
        source: `import { json, error } from "@sveltejs/kit";
import { saveNote } from "$lib/server/notes";

export async function POST({ request }) {
  const { title } = await request.json();
  if (typeof title !== "string" || !title.trim()) error(400, "Title required");
  const note = saveNote(title.trim());
  return json(note, { status: 201 });
}`,
      },
      {
        path: "src/lib/server/notes.ts",
        layer: "Data",
        summary:
          "Creates the note ID and writes the note using the server-only SQLite connection.",
        x: 37,
        y: 77,
        source: `import { randomUUID } from "node:crypto";
import { db } from "./db";
import type { Note } from "../types";

export function saveNote(title: string): Note {
  const note = { id: randomUUID(), title };
  db.prepare("INSERT INTO notes (id, title) VALUES (?, ?)").run(note.id, title);
  return note;
}`,
      },
      {
        path: "src/lib/server/db.ts",
        layer: "Data",
        summary:
          "Opens the server-only SQLite connection. Client components never import this module.",
        x: 61,
        y: 66,
        source: `import Database from "better-sqlite3";

export const db = new Database("fieldnotes.sqlite");
db.exec(
  "CREATE TABLE IF NOT EXISTS notes (id TEXT PRIMARY KEY, title TEXT NOT NULL)"
);`,
      },
      {
        path: "src/lib/types.ts",
        layer: "State",
        summary:
          "The shared note contract used by the client API, reactive store, and server persistence layer.",
        x: 85,
        y: 85,
        source: `export interface Note {
  id: string;
  title: string;
}`,
      },
    ],
    connections: [
      {
        source: "src/routes/+page.svelte",
        target: "src/lib/components/NoteList.svelte",
      },
      { source: "src/routes/+page.svelte", target: "src/lib/stores/notes.ts" },
      {
        source: "src/lib/components/NoteList.svelte",
        target: "src/lib/stores/notes.ts",
      },
      { source: "src/lib/stores/notes.ts", target: "src/lib/api.ts" },
      { source: "src/lib/stores/notes.ts", target: "src/lib/types.ts" },
      { source: "src/lib/api.ts", target: "src/lib/types.ts" },
      {
        source: "src/routes/api/notes/+server.ts",
        target: "src/lib/server/notes.ts",
      },
      { source: "src/lib/server/notes.ts", target: "src/lib/server/db.ts" },
      { source: "src/lib/server/notes.ts", target: "src/lib/types.ts" },
    ],
    modules: [
      {
        name: "Interface",
        directory: "src/routes + src/lib/components",
        description:
          "The notes page and the component that displays reactive state.",
      },
      {
        name: "State",
        directory: "src/lib/stores + src/lib/api",
        description:
          "Reactive state, the HTTP client, and the shared note contract.",
      },
      {
        name: "API",
        directory: "src/routes/api",
        description: "Server endpoints that validate incoming client requests.",
      },
      {
        name: "Data",
        directory: "src/lib/server",
        description: "Server-only note creation and the SQLite connection.",
      },
    ],
    guide: [
      {
        title: "Find the notes screen",
        file: "src/routes/+page.svelte",
        description:
          "Start with the form and list. Notice that user actions go through a store rather than calling the database.",
      },
      {
        title: "Follow a state update",
        file: "src/lib/stores/notes.ts",
        description:
          "The store waits for the HTTP request to succeed before updating the list. This is where optimistic updates would be introduced.",
      },
      {
        title: "Cross the server boundary",
        file: "src/routes/api/notes/+server.ts",
        description:
          "The browser reaches this module through HTTP, not a direct import. Input validation belongs at this boundary.",
      },
      {
        title: "Understand persistence",
        file: "src/lib/server/notes.ts",
        description:
          "Follow saveNote into the SQLite module. These server-only files should remain outside the client import tree.",
      },
    ],
  },
];

export function getDemoProject(id?: string): DemoProject {
  return demoProjects.find((project) => project.id === id) ?? demoProjects[0];
}

export function searchDemoFiles(
  project: DemoProject,
  query: string,
): DemoFile[] {
  const normalized = query.trim().toLowerCase();
  return project.files.filter((file) =>
    `${file.path} ${file.summary} ${file.layer}`
      .toLowerCase()
      .includes(normalized),
  );
}

export function getDemoConnections(project: DemoProject, path: string) {
  return {
    imports: project.connections
      .filter((edge) => edge.source === path)
      .map((edge) => edge.target),
    usedBy: project.connections
      .filter((edge) => edge.target === path)
      .map((edge) => edge.source),
  };
}

export function createDemoReport(project: DemoProject): string {
  return [
    `# ${project.name} — RepoMind demo report`,
    "Illustrative sample project. This is curated demo data, not a live repository analysis.",
    project.description,
    `Stack: ${project.stack.join(", ")}`,
    "## Architecture",
    ...project.modules.map(
      (module) =>
        `### ${module.name}\n${module.directory}\n${module.description}`,
    ),
    "## Files",
    ...project.files.map((file) => `### ${file.path}\n${file.summary}`),
    "## Import relationships",
    ...project.connections.map((edge) => `- ${edge.source} → ${edge.target}`),
    "## Suggested reading path",
    ...project.guide.map(
      (step, index) =>
        `${index + 1}. ${step.title}\n   ${step.file}\n   ${step.description}`,
    ),
  ].join("\n\n");
}
