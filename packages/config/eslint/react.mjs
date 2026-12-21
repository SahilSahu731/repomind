import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import base from "./base.mjs";
import { browserPackage } from "./boundaries.mjs";

/** Browser React packages (ui, viewer). */
const react = [
  ...base,
  { languageOptions: { globals: { ...globals.browser } } },
  reactHooks.configs.flat["recommended-latest"],
  ...browserPackage,
];

export default react;
