// Probe which Gemini service the key in bench/.env belongs to and which models it can use.
// Usage (from bench/): node tokenizers/gemini-probe.ts      — never prints the key.
import { GoogleGenAI } from "@google/genai";

process.loadEnvFile(new URL("../.env", import.meta.url));
const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) throw new Error("GEMINI_API_KEY is empty in bench/.env");

const modes: { label: string; client: () => GoogleGenAI }[] = [
  { label: "Gemini Developer API", client: () => new GoogleGenAI({ apiKey }) },
  { label: "Vertex AI express mode", client: () => new GoogleGenAI({ vertexai: true, apiKey }) },
];

for (const m of modes) {
  try {
    const ai = m.client();
    const names: string[] = [];
    const pager = await ai.models.list();
    for await (const model of pager) {
      const actions = model.supportedActions ?? [];
      if (/gemini/i.test(model.name ?? "") && (actions.length === 0 || actions.includes("generateContent")))
        names.push(`${model.name}${model.inputTokenLimit ? ` (in ${model.inputTokenLimit})` : ""}`);
      if (names.length >= 60) break;
    }
    console.log(`OK  ${m.label}: ${names.length} Gemini models`);
    for (const n of names) console.log(`    ${n}`);
    process.exit(0);
  } catch (e) {
    const msg = String((e as Error).message ?? e)
      .replace(apiKey, "***")
      .slice(0, 220);
    console.log(`ERR ${m.label}: ${msg}`);
  }
}
process.exit(1);
