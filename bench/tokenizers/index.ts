// Tokenizer adapters for benchmarks (AON-003). Bench-only: never imported by packages/aon.
// Offline families: OpenAI (js-tiktoken), Qwen2.5 / Mistral-Nemo / DeepSeek-V3 (HF tokenizer.json, pinned
// revisions, fetched by fetch-vendor.ts), Llama 3 (llama3-tokenizer-js).
// Claude: only via the count_tokens API (network, needs credentials) — see anthropic.ts. OpenAI tokenizers
// undercount Claude tokens, so never use them as a Claude proxy.
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { getEncoding } from "js-tiktoken";
import { Tokenizer as HFTokenizer } from "@huggingface/tokenizers";
import llama3Tokenizer from "llama3-tokenizer-js";

export interface TokenCounter {
  id: string;
  family: "openai" | "qwen" | "mistral" | "deepseek" | "llama";
  count(text: string): number;
}

const here = dirname(fileURLToPath(import.meta.url));
export const VENDOR_DIR = join(here, "vendor");

/** Pinned Hugging Face revisions (commit SHAs recorded 2026-12-08). */
export const HF_TOKENIZERS = {
  "qwen2.5": { repo: "Qwen/Qwen2.5-7B-Instruct", rev: "a09a35458c702b33eeacc393d103063234e8bc28", family: "qwen" },
  "mistral-nemo": { repo: "mistralai/Mistral-Nemo-Instruct-2407", rev: "04d8a90549d23fc6bd7f642064003592df51e9b3", family: "mistral" },
  "deepseek-v3": { repo: "deepseek-ai/DeepSeek-V3", rev: "e815299b0bcbac849fa540c768ef21845365c9eb", family: "deepseek" },
} as const;

function tiktoken(id: "o200k_base" | "cl100k_base"): TokenCounter {
  const enc = getEncoding(id);
  return { id, family: "openai", count: (t) => enc.encode(t).length };
}

function hf(name: keyof typeof HF_TOKENIZERS): TokenCounter | null {
  const dir = join(VENDOR_DIR, name);
  if (!existsSync(join(dir, "tokenizer.json"))) return null;
  const json = JSON.parse(readFileSync(join(dir, "tokenizer.json"), "utf8"));
  const cfgPath = join(dir, "tokenizer_config.json");
  const cfg = existsSync(cfgPath) ? JSON.parse(readFileSync(cfgPath, "utf8")) : {};
  const tk = new HFTokenizer(json, cfg);
  // add_special_tokens:false — count only the payload, not BOS/EOS.
  return { id: name, family: HF_TOKENIZERS[name].family, count: (t) => tk.encode(t, { add_special_tokens: false }).ids.length };
}

function llama3(): TokenCounter {
  return { id: "llama3", family: "llama", count: (t) => llama3Tokenizer.encode(t, { bos: false, eos: false }).length };
}

/** All offline tokenizers available on this machine (HF ones only after `node tokenizers/fetch-vendor.ts`). */
export function offlineTokenizers(): TokenCounter[] {
  const list: (TokenCounter | null)[] = [
    tiktoken("o200k_base"),
    tiktoken("cl100k_base"),
    llama3(),
    ...Object.keys(HF_TOKENIZERS).map((k) => hf(k as keyof typeof HF_TOKENIZERS)),
  ];
  return list.filter((t): t is TokenCounter => t !== null);
}
