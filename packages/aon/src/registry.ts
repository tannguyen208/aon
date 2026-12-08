import type { RegistrySnapshot, Scope } from "./types.ts";
import { sha256Hex } from "./shared/binary.ts";

/** Canonical serialization: sorted prefixes, scope fields in fixed order. */
function canonical(scope: Scope, namespaces: Record<string, readonly string[]>): string {
  const ns = Object.keys(namespaces)
    .sort()
    .map((k) => [k, namespaces[k]]);
  return JSON.stringify({ tenant: scope.tenant, session: scope.session ?? null, ns });
}

/**
 * Creates an immutable registry snapshot. The hash pins documents to this exact content and scope.
 * A registry is NOT an authorization mechanism: resolving an alias never grants access to the entity.
 */
export function createRegistry(namespaces: Record<string, readonly string[]>, scope: Scope, id?: string): RegistrySnapshot {
  if (!scope || typeof scope.tenant !== "string" || scope.tenant === "") throw new TypeError("createRegistry: scope.tenant is required");
  const frozenNs: Record<string, readonly string[]> = {};
  for (const [k, v] of Object.entries(namespaces)) frozenNs[k] = Object.freeze([...v]);
  const hash = sha256Hex(canonical(scope, frozenNs)).slice(0, 16);
  return Object.freeze({
    id: id ?? `r-${hash}`,
    scope: Object.freeze({ ...scope }),
    namespaces: Object.freeze(frozenNs),
    hash,
  });
}

/** Recomputes the hash; false means the snapshot was tampered with or built inconsistently. */
export function verifyRegistry(r: RegistrySnapshot): boolean {
  return sha256Hex(canonical(r.scope, r.namespaces)).slice(0, 16) === r.hash;
}
