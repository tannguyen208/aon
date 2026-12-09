// Exact Gemini token counts via the official SDK (models.countTokens — a free call that generates nothing).
// Bench-only. Reads GEMINI_API_KEY from bench/.env. Never logs the key.
import { GoogleGenAI } from "@google/genai";

export interface AsyncTokenCounter {
  id: string;
  count(text: string): Promise<number>;
}

export function geminiCounter(model: string, concurrency = 4): AsyncTokenCounter {
  try {
    process.loadEnvFile(new URL("../.env", import.meta.url));
  } catch {
    /* .env is optional when the variable is set in the environment */
  }
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not set (bench/.env)");
  const ai = new GoogleGenAI({ apiKey });
  let active = 0;
  const queue: (() => void)[] = [];
  const acquire = () =>
    active < concurrency ? (active++, Promise.resolve()) : new Promise<void>((r) => queue.push(() => (active++, r())));
  const release = () => {
    active--;
    queue.shift()?.();
  };
  return {
    id: `gemini:${model}`,
    async count(text: string): Promise<number> {
      await acquire();
      try {
        for (let attempt = 0; ; attempt++) {
          try {
            const r = await ai.models.countTokens({ model, contents: text });
            if (typeof r.totalTokens !== "number") throw new Error("countTokens returned no totalTokens");
            return r.totalTokens;
          } catch (e) {
            const msg = String((e as Error).message ?? e).replace(apiKey, "***");
            const retryable = /429|RESOURCE_EXHAUSTED|503|UNAVAILABLE|ECONNRESET|fetch failed/i.test(msg);
            if (!retryable || attempt >= 6) throw new Error(`gemini countTokens failed: ${msg.slice(0, 200)}`);
            await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
          }
        }
      } finally {
        release();
      }
    },
  };
}
