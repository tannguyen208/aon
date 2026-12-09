import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Tests run against the library source (no build of packages/aon needed). The published CLI uses the npm package.
export default defineConfig({
  resolve: { alias: { "@aon-format/aon": fileURLToPath(new URL("../aon/src/index.ts", import.meta.url)) } },
});
