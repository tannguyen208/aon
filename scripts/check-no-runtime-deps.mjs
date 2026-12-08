// CI gate for acceptance criterion H10: the published core package has zero runtime dependencies.
import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("../packages/aon/package.json", import.meta.url), "utf8"));
const forbidden = ["dependencies", "peerDependencies", "optionalDependencies"].filter((k) => pkg[k] && Object.keys(pkg[k]).length > 0);
if (forbidden.length) {
  console.error(`packages/aon must have no runtime dependencies (found: ${forbidden.join(", ")}). Adding one needs an ADR.`);
  process.exit(1);
}
console.log("ok: packages/aon has zero runtime dependencies");
