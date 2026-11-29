import globals from "globals";
import base from "@repomind/config/eslint/base";
import { corePackage } from "@repomind/config/eslint/boundaries";

export default [...base, { languageOptions: { globals: { ...globals.node } } }, ...corePackage];
