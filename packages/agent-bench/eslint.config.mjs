import node from "@repomind/config/eslint/node";

// `.work` holds downloaded repositories, and `tasks` patches and checks for them.
export default [{ ignores: [".work/**", "tasks/**", "results/**"] }, ...node];
