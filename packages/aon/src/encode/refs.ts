// Reference planning: which top-level tables own a unique uuid `id` column, and which columns elsewhere are
// foreign keys into them. Text profile: an owner gets aliases only when something references it.
import type { AONObject, AONValue } from "../types.ts";
import { UUID_RE, isPlainObject, own } from "../shared/text.ts";

export interface Owner {
  prefix: string;
  idKey: string;
  /** id → 1-based alias index */
  index: Map<string, number>;
}
export interface RefPlan {
  owners: Map<string, Owner>; // table key → owner
  fk: Map<string, Map<string, Owner>>; // table key → (column → owner)
}

export const emptyPlan = (): RefPlan => ({ owners: new Map(), fk: new Map() });

export function planRefs(root: AONValue, profile: "text" | "context"): RefPlan {
  const plan = emptyPlan();
  if (!isPlainObject(root)) return plan;
  const tables = Object.entries(root).filter(
    (e): e is [string, AONObject[]] => Array.isArray(e[1]) && e[1].length > 0 && e[1].every((r) => isPlainObject(r)),
  );
  const candidates = new Map<string, string[]>();
  for (const [name, rows] of tables) {
    const ids = rows.map((r) => own(r, "id"));
    if (ids.every((x) => typeof x === "string" && UUID_RE.test(x)) && new Set(ids).size === ids.length)
      candidates.set(name, ids as string[]);
  }
  // No table owns a unique uuid id column → nothing can be referenced; skip the foreign-key scan.
  if (candidates.size === 0) return plan;
  const idOwner = new Map<string, string>();
  for (const [name, ids] of candidates) for (const id of ids) idOwner.set(id, name);

  const fkByName = new Map<string, Map<string, string>>();
  const referenced = new Set<string>();
  for (const [name, rows] of tables) {
    const cols = new Set<string>();
    for (const r of rows) for (const k of Object.keys(r)) cols.add(k);
    for (const col of cols) {
      if (candidates.has(name) && col === "id") continue;
      // One pass, stopping at the first value that is not an id of the same single owner table.
      let owner: string | undefined;
      let ok = true;
      for (const r of rows) {
        const v = own(r, col);
        if (v === undefined || v === null) continue;
        const o = typeof v === "string" ? idOwner.get(v) : undefined;
        if (o === undefined || (owner !== undefined && o !== owner)) {
          ok = false;
          break;
        }
        owner = o;
      }
      if (!ok || owner === undefined) continue;
      referenced.add(owner);
      if (!fkByName.has(name)) fkByName.set(name, new Map());
      fkByName.get(name)!.set(col, owner);
    }
  }
  const used = new Set<string>();
  for (const [name, ids] of candidates) {
    if (profile === "text" && !referenced.has(name)) continue;
    const letters = name.replace(/[^A-Za-z]/g, "").toUpperCase();
    if (!letters) continue;
    let prefix = letters[0]!;
    for (let i = 1; used.has(prefix) && i < letters.length; i++) prefix = letters[0]! + letters[i]!;
    if (used.has(prefix)) continue;
    used.add(prefix);
    plan.owners.set(name, { prefix, idKey: "id", index: new Map(ids.map((id, i) => [id, i + 1])) });
  }
  for (const [name, cols] of fkByName) {
    const resolved = new Map<string, Owner>();
    for (const [col, ownerName] of cols) {
      const o = plan.owners.get(ownerName);
      if (o) resolved.set(col, o);
    }
    if (resolved.size) plan.fk.set(name, resolved);
  }
  return plan;
}
