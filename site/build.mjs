// Builds the static website (home + playground) for hosting, e.g. GitHub Pages:
//   npm run build && node site/build.mjs   →   site/dist/
//     index.html              home / get started   (from site/index.html)
//     playground/index.html   playground           (from playground/index.html)
//     playground/aon.js       the built library    (from packages/aon/dist/index.js)
// The source pages are fragments (no <html>/<head>/<body>), so they can also be published as-is.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const out = new URL("site/dist/", root);
mkdirSync(new URL("playground/", out), { recursive: true });

const wrap = (fragment) =>
  `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8" />\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />\n</head>\n<body>\n${fragment}\n</body>\n</html>\n`;

writeFileSync(new URL("index.html", out), wrap(readFileSync(new URL("site/index.html", root), "utf8")));
writeFileSync(new URL("playground/index.html", out), wrap(readFileSync(new URL("playground/index.html", root), "utf8")));
copyFileSync(new URL("packages/aon/dist/index.js", root), new URL("playground/aon.js", out));
console.log("wrote site/dist/{index.html, playground/index.html, playground/aon.js}");
