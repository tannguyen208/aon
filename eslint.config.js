// Flat ESLint config. Security bans implement AGENTS.md S1 (no eval / Function / dynamic code).
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/dist/**", "**/node_modules/**", "**/coverage/**", "research/**", "bench/tokenizers/vendor/**", "bench/datasets/out/**"] },
  ...tseslint.configs.recommended,
  {
    rules: {
      "no-eval": "error",
      "no-implied-eval": "error",
      "no-new-func": "error",
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  {
    // The core library must stay runtime-portable (browser/Deno/Bun): no Node built-ins.
    files: ["packages/aon/src/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["node:*", "fs", "path", "crypto", "buffer"],
              message: "packages/aon/src must not import Node built-ins (AGENTS.md §3).",
            },
          ],
        },
      ],
      "no-restricted-globals": ["error", { name: "Buffer", message: "Use Uint8Array/TextEncoder; core must run in browsers." }],
    },
  },
);
