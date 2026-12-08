// Model providers for the AI evaluation. The harness is provider-neutral; each adapter returns raw text plus
// provider-reported token usage. Benchmark rule: never silently switch models (no automatic fallbacks),
// because answers from another model would contaminate the per-model results.
import Anthropic from "@anthropic-ai/sdk";
import type { Question } from "./questions.ts";

/** `user` = data prefix (identical across questions for one dataset×format, so it is cacheable) + `question`. */
export interface CompletionRequest {
  system: string;
  user: string;
  question: string;
  maxTokens: number;
}
export interface CompletionResult {
  text: string;
  inputTokens: number; // uncached input tokens
  cacheReadTokens: number; // input tokens served from the prompt cache
  cacheWriteTokens: number; // input tokens written to the prompt cache
  outputTokens: number; // includes thinking tokens (billed as output)
  latencyMs: number;
  stop: "end" | "max_tokens" | "refusal" | "other";
  model: string;
}
export interface Provider {
  id: string;
  model: string;
  complete(req: CompletionRequest, q?: Question): Promise<CompletionResult>;
}

/** Claude via the official Anthropic TypeScript SDK. Credentials: ANTHROPIC_API_KEY or an `ant auth login` profile. */
export function anthropicProvider(model = "claude-opus-5-5", effort: "low" | "medium" | "high" | "xhigh" | "max" = "medium"): Provider {
  const client = new Anthropic();
  return {
    id: "anthropic",
    model,
    async complete(req) {
      const t0 = performance.now();
      const res = await client.messages.create({
        model,
        max_tokens: req.maxTokens,
        system: req.system,
        thinking: { type: "adaptive" },
        output_config: { effort },
        messages: [
          {
            role: "user",
            content: [
              // Cache breakpoint after the data block: every question on the same dataset×format reuses it.
              { type: "text", text: req.user, cache_control: { type: "ephemeral" } },
              { type: "text", text: req.question },
            ],
          },
        ],
      });
      const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
      return {
        text,
        inputTokens: res.usage.input_tokens,
        cacheReadTokens: res.usage.cache_read_input_tokens ?? 0,
        cacheWriteTokens: res.usage.cache_creation_input_tokens ?? 0,
        outputTokens: res.usage.output_tokens,
        latencyMs: performance.now() - t0,
        stop:
          res.stop_reason === "end_turn"
            ? "end"
            : res.stop_reason === "max_tokens"
              ? "max_tokens"
              : res.stop_reason === "refusal"
                ? "refusal"
                : "other",
        model: res.model,
      };
    },
  };
}

/** Exact input-token count for Claude (used for the pre-run cost estimate; needs credentials). */
export async function anthropicCountTokens(model: string, system: string, user: string, question: string): Promise<number> {
  const client = new Anthropic();
  const r = await client.messages.countTokens({
    model,
    system,
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: user },
          { type: "text", text: question },
        ],
      },
    ],
  });
  return r.input_tokens;
}

/** Offline mock for dry runs: answers correctly with probability `accuracy` (seeded per question id). */
export function mockProvider(accuracy = 0.9): Provider {
  return {
    id: "mock",
    model: `mock-${accuracy}`,
    async complete(req, q) {
      let h = 2166136261;
      for (const ch of (q?.id ?? "") + req.user.length) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
      const right = h / 4294967296 < accuracy;
      const answer = q ? (right ? q.answer : typeof q.answer === "number" ? q.answer + 1 : `${q.answer}x`) : "?";
      // Mock token counts are a rough chars/4 placeholder — mock results are pipeline checks, never reported.
      return {
        text: JSON.stringify({ answer }),
        inputTokens: Math.ceil((req.system.length + req.user.length + req.question.length) / 4),
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        outputTokens: 12,
        latencyMs: 0,
        stop: "end",
        model: `mock-${accuracy}`,
      };
    },
  };
}
