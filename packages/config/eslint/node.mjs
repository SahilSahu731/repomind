import globals from "globals";
import base from "./base.mjs";
import { serverPackage } from "./boundaries.mjs";

/** Node.js services and server-only packages. */
const node = [...base, { languageOptions: { globals: { ...globals.node } } }, ...serverPackage];

export default node;
