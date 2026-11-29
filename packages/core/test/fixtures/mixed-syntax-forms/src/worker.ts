/// <reference path="./globals.d.ts" />
import type { Job } from "./job";
import { type Queue, createQueue } from "./queue";
import "./polyfill";
import fs = require("node:fs");
const lazy = () => import("./lazy");
const tpl = () => import(`./tpl`);
const dyn = (n: string) => import(`./locale/${n}`);
const glob = import.meta.glob("./plugins/*.ts");
const alias = () => import("#app/aliased");
type T = import("./types-only").T;
export const w: [Job | null, Queue | null, typeof fs, unknown, unknown, unknown, unknown, unknown, T | null] = [null, null, fs, lazy, tpl, dyn, glob, alias, null];
export default createQueue;
