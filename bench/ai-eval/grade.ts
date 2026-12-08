// Exact grading. No LLM judge. Numeric answers compare as exact decimals (no tolerance), so "28.44" and
// "28.4400" are equal but "28.441" is not; string answers compare after trimming only (case-sensitive).
import type { Question } from "./questions.ts";

export type Outcome = "correct" | "wrong" | "unparseable" | "refusal" | "error";

/** Extracts {"answer": …} from model text: the last JSON object containing an "answer" key. */
export function extractAnswer(text: string): string | number | null {
  const matches = [...text.matchAll(/\{[^{}]*"answer"\s*:[^{}]*\}/g)];
  for (let i = matches.length - 1; i >= 0; i--) {
    try {
      const v = JSON.parse(matches[i]![0]).answer;
      if (typeof v === "string" || typeof v === "number") return v;
    } catch {
      /* try earlier match */
    }
  }
  return null;
}

const DEC = /^-?\d+(\.\d+)?$/;
function canonDecimal(s: string): string | null {
  const t = s.trim().replace(/,/g, "");
  if (!DEC.test(t)) return null;
  let [i, f = ""] = t.replace("-", "").split(".");
  i = i!.replace(/^0+(?=\d)/, "");
  f = f.replace(/0+$/, "");
  const neg = t.startsWith("-") && (i !== "0" || f !== "");
  return (neg ? "-" : "") + i + (f ? "." + f : "");
}

export function grade(q: Question, modelText: string): Outcome {
  const a = extractAnswer(modelText);
  if (a === null) return "unparseable";
  if (q.numeric) {
    const got = canonDecimal(String(a)),
      want = canonDecimal(String(q.answer));
    return got !== null && got === want ? "correct" : "wrong";
  }
  return String(a).trim() === String(q.answer).trim() ? "correct" : "wrong";
}
