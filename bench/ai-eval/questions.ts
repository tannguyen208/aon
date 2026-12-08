// Programmatic question generation with code-computed ground truth (AON-006).
// Every answer is computed from the data by code; no LLM is involved in creating or grading answers.
import { createRng, type Rng } from "../lib/rng.ts";

type J = null | boolean | number | string | J[] | { [k: string]: J };
type Row = Record<string, J>;
export type TaskType = "lookup" | "count" | "sum" | "argmax" | "join";
export interface Question {
  id: string;
  dataset: string;
  type: TaskType;
  text: string;
  answer: string | number; // canonical expected answer
  numeric: boolean; // numeric answers are compared as exact decimals
}

const sumDec = (vals: string[]): string => {
  // exact decimal sum via scaled bigint
  const scale = Math.max(0, ...vals.map((v) => (v.split(".")[1] ?? "").length));
  const total = vals.reduce((a, v) => {
    const [i, f = ""] = v.replace("-", "").split(".");
    const n = BigInt(i + f.padEnd(scale, "0"));
    return a + (v.startsWith("-") ? -n : n);
  }, 0n);
  const neg = total < 0n;
  const s = (neg ? -total : total).toString().padStart(scale + 1, "0");
  return (neg ? "-" : "") + (scale ? `${s.slice(0, -scale)}.${s.slice(-scale)}` : s);
};

type Template = (data: Record<string, J>, r: Rng, ds: string) => Question | null;
const q = (
  ds: string,
  type: TaskType,
  text: string,
  answer: string | number,
  numeric = typeof answer === "number",
): Omit<Question, "id"> => ({ dataset: ds, type, text, answer, numeric });

const TEMPLATES: Record<string, Template[]> = {
  "users-uuidv4": [
    (d, r, ds) => {
      const u = r.pick(d.users as Row[]);
      return { id: "", ...q(ds, "lookup", `What is the email of the user whose id is ${u.id}?`, u.email as string) };
    },
    (d, r, ds) => {
      const dept = r.pick(["Engineering", "QualityAssurance", "Management", "Sales", "Support"]);
      return {
        id: "",
        ...q(ds, "count", `How many users are in the ${dept} department?`, (d.users as Row[]).filter((u) => u.department === dept).length),
      };
    },
    (d, r, ds) => {
      const role = r.pick(["developer", "tester", "manager", "analyst", "designer"]);
      const us = (d.users as Row[]).filter((u) => u.role === role);
      return {
        id: "",
        ...q(
          ds,
          "sum",
          `What is the total score of all users with role ${role}?`,
          us.reduce((a, u) => a + (u.score as number), 0),
        ),
      };
    },
    (d, _r, ds) => {
      const us = d.users as Row[];
      const max = Math.max(...us.map((u) => u.score as number));
      const top = us.filter((u) => u.score === max);
      return top.length === 1
        ? { id: "", ...q(ds, "argmax", "Which user (give the id) has the highest score?", top[0]!.id as string) }
        : null;
    },
  ],
  "relational-fk": [
    (d, r, ds) => {
      const o = r.pick(d.orders as Row[]);
      const c = (d.customers as Row[]).find((x) => x.id === o.customerId)!;
      return { id: "", ...q(ds, "join", `What is the name of the customer who placed order ${o.id}?`, c.name as string) };
    },
    (d, r, ds) => {
      const p = r.pick(d.products as Row[]);
      return { id: "", ...q(ds, "lookup", `What is the price of product ${p.sku}?`, p.price as string, true) };
    },
    (d, r, ds) => {
      const c = r.pick(d.customers as Row[]);
      return {
        id: "",
        ...q(
          ds,
          "count",
          `How many orders were placed by customer ${c.id}?`,
          (d.orders as Row[]).filter((o) => o.customerId === c.id).length,
        ),
      };
    },
    (d, r, ds) => {
      const st = r.pick(["done", "pending", "error"]);
      const os = (d.orders as Row[]).filter((o) => o.status === st);
      return {
        id: "",
        ...q(
          ds,
          "sum",
          `What is the total quantity across all orders with status ${st}?`,
          os.reduce((a, o) => a + (o.qty as number), 0),
        ),
      };
    },
  ],
  "civil-structures": [
    (d, r, ds) => {
      const s = r.pick(d.stations as Row[]);
      return { id: "", ...q(ds, "lookup", `What is the elevation of station ${s.station}?`, s.elevation as string, true) };
    },
    (d, r, ds) => {
      const s = r.pick(d.stations as Row[]);
      return { id: "", ...q(ds, "lookup", `What is the distance of station ${s.station}?`, s.distance as number) };
    },
    (d, r, ds) => {
      const lim = r.int(1, 9) * 10;
      const ss = (d.stations as Row[]).filter((s) => (s.distance as number) < lim * 20);
      return { id: "", ...q(ds, "count", `How many stations have a distance less than ${lim * 20}?`, ss.length) };
    },
    (d, _r, ds) => {
      const ss = d.stations as Row[];
      const max = Math.max(...ss.map((s) => Number(s.elevation)));
      const top = ss.filter((s) => Number(s.elevation) === max);
      return top.length === 1
        ? { id: "", ...q(ds, "argmax", "Which station number has the highest elevation?", top[0]!.station as number) }
        : null;
    },
  ],
  "financial-decimals": [
    (d, r, ds) => {
      const e = r.pick(d.ledger as Row[]);
      return { id: "", ...q(ds, "lookup", `What is the amount of ledger entry ${e.entry}?`, e.amount as string, true) };
    },
    (d, r, ds) => {
      const acc = r.pick(["1100-Cash", "1200-AR", "2100-AP", "4000-Revenue"]);
      const es = (d.ledger as Row[]).filter((e) => e.account === acc).slice(0, 10);
      if (es.length < 2) return null;
      return {
        id: "",
        ...q(
          ds,
          "sum",
          `What is the exact sum of the amounts of the first ${es.length} ledger entries for account ${acc}?`,
          sumDec(es.map((e) => e.amount as string)),
          true,
        ),
      };
    },
    (d, r, ds) => {
      const acc = r.pick(["1100-Cash", "1200-AR", "2100-AP", "4000-Revenue"]);
      return {
        id: "",
        ...q(ds, "count", `How many ledger entries are for account ${acc}?`, (d.ledger as Row[]).filter((e) => e.account === acc).length),
      };
    },
  ],
  logs: [
    (d, r, ds) => {
      const l = r.pick(d.logs as Row[]);
      return { id: "", ...q(ds, "lookup", `What is the latencyMs of the log entry with timestamp ${l.ts}?`, l.latencyMs as number) };
    },
    (d, r, ds) => {
      const lv = r.pick(["INFO", "WARN", "ERROR", "DEBUG"]);
      return {
        id: "",
        ...q(ds, "count", `How many log entries have level ${lv}?`, (d.logs as Row[]).filter((l) => l.level === lv).length),
      };
    },
    (d, r, ds) => {
      const sv = r.pick(["api", "worker", "auth"]);
      const ls = (d.logs as Row[]).filter((l) => l.service === sv && l.level === "ERROR");
      return { id: "", ...q(ds, "count", `How many ERROR entries came from service ${sv}?`, ls.length) };
    },
  ],
  "enum-heavy": [
    (d, r, ds) => {
      const t = r.pick(d.tickets as Row[]);
      return { id: "", ...q(ds, "lookup", `What is the category of ticket ${t.id}?`, t.category as string) };
    },
    (d, r, ds) => {
      const st = r.pick(["Open", "InProgress", "Blocked", "Resolved", "Closed"]);
      const pr = r.pick(["Low", "Medium", "High", "Critical"]);
      return {
        id: "",
        ...q(
          ds,
          "count",
          `How many tickets have status ${st} and priority ${pr}?`,
          (d.tickets as Row[]).filter((t) => t.status === st && t.priority === pr).length,
        ),
      };
    },
  ],
  "multi-turn-agent": [
    (d, r, ds) => {
      const t = r.pick(d.tasks as Row[]);
      const p = (d.projects as Row[]).find((x) => x.id === t.projectId)!;
      return { id: "", ...q(ds, "join", `Which project (give its name) does "${t.title}" belong to?`, p.name as string) };
    },
    (d, r, ds) => {
      const p = r.pick(d.projects as Row[]);
      return {
        id: "",
        ...q(ds, "count", `How many tasks belong to ${p.name}?`, (d.tasks as Row[]).filter((t) => t.projectId === p.id).length),
      };
    },
    (d, r, ds) => {
      const p = r.pick(d.projects as Row[]);
      const st = r.pick(["todo", "doing", "done"]);
      return {
        id: "",
        ...q(
          ds,
          "count",
          `How many tasks in ${p.name} have status ${st}?`,
          (d.tasks as Row[]).filter((t) => t.projectId === p.id && t.status === st).length,
        ),
      };
    },
  ],
};

export const EVAL_DATASETS = Object.keys(TEMPLATES);

/** Deterministic: same (dataset data, seed, count) ⇒ same questions. Duplicate question texts are skipped. */
export function generateQuestions(dataset: string, data: J, count: number, seed: number): Question[] {
  const tpl = TEMPLATES[dataset];
  if (!tpl) throw new Error(`no question templates for ${dataset}`);
  const r = createRng(seed);
  const out: Question[] = [];
  const seen = new Set<string>();
  for (let attempts = 0; out.length < count && attempts < count * 20; attempts++) {
    const t = tpl[attempts % tpl.length]!;
    const qq = t(data as Record<string, J>, r, dataset);
    if (!qq || seen.has(qq.text)) continue;
    seen.add(qq.text);
    out.push({ ...qq, id: `${dataset}-${out.length + 1}` });
  }
  return out;
}
