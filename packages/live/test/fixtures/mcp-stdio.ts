// Started by the stdio protocol test: `tsx mcp-stdio.ts <root>`.
import { runMcpStdio } from "../../src/mcp";

await runMcpStdio({ root: process.argv[2]! });
