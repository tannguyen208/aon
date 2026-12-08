// Downloads pinned tokenizer.json / tokenizer_config.json files (data only, parsed with JSON.parse).
// Usage: node tokenizers/fetch-vendor.ts
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { HF_TOKENIZERS, VENDOR_DIR } from "./index.ts";

for (const [name, { repo, rev }] of Object.entries(HF_TOKENIZERS)) {
  const dir = join(VENDOR_DIR, name);
  mkdirSync(dir, { recursive: true });
  for (const file of ["tokenizer.json", "tokenizer_config.json"]) {
    const dest = join(dir, file);
    if (existsSync(dest)) continue;
    const res = await fetch(`https://huggingface.co/${repo}/resolve/${rev}/${file}`);
    if (!res.ok) {
      console.warn(`${name}/${file}: HTTP ${res.status} (skipped)`);
      continue;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    JSON.parse(buf.toString("utf8")); // must be valid JSON; never executed
    writeFileSync(dest, buf);
    console.log(`${name}/${file}  ${buf.length} bytes  sha256=${createHash("sha256").update(buf).digest("hex").slice(0, 16)}`);
  }
}
