// One lint config for the whole workspace (flat config). Run from the root:
//   pnpm lint
import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    // Generated or built: not ours to lint, and slow to parse.
    ignores: ["**/dist/**", "**/node_modules/**", "apps/api/src/generated/**"],
  },

  js.configs.recommended,

  // Type-aware: these rules read TypeScript's own type information, which is
  // what lets them see a floating promise or an async function passed where a
  // plain callback is expected. Slower than syntax-only linting; worth it.
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        // Finds the right tsconfig for each file (api, web app, web node).
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },

  {
    files: ["apps/api/**/*.ts"],
    languageOptions: { globals: globals.node },
  },

  {
    files: ["apps/web/**/*.{ts,tsx}"],
    languageOptions: { globals: globals.browser },
    // Named rules rather than the plugin's preset: its preset's export name has
    // changed between majors; these two rule names have not.
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
    },
  },

  {
    // This file and other plain JS config: no tsconfig covers them.
    files: ["**/*.{js,mjs,cjs}"],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { globals: globals.node },
  },
);
