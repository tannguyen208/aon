# 10 — Reference Registry

## 1. Concepts
- **Alias namespace** `P` (1–3 uppercase letters) maps a dense index `1..m` to an identifier (any string; UUID-optimized).
- **Registry snapshot**: an immutable set of namespaces with `id` (caller-chosen or random) and `hash = SHA-256(canonical serialization)`. The document header carries `registry=` and `rhash=` (first 16 hex chars = 64 bits; collision risk is negligible for integrity, and it is **not** a security token).
- **Scope**: `{tenant, session?, request?}`. It is stored inside the snapshot and checked at resolve time.

## 2. Scopes evaluated
| Strategy | Default? | Lifetime | Consistency | Notes |
|---|---|---|---|---|
| request-local | **yes** | one encode/decode pair | trivially consistent | zero I/O; GC'd with the request |
| session-local | opt-in | multi-turn conversation | append-only snapshots; new snapshot per turn when ids are added; older aliases stay stable | needed for multi-turn reference consistency |
| snapshot-local | opt-in | pinned by hash | immutable | for prompt caching: same snapshot ⇒ same prefix |
| process-local | opt-in | process | LRU + TTL | large catalogues; binary store |
| distributed (Redis etc.) | **not in core** | external | versioned snapshots, write-once keys `aon:reg:{tenant}:{id}` | adapter package, Phase 7 |
| persistent | not in core | durable | same as distributed | adapter |

## 3. Implementations (TypeScript)
| Structure | id→alias | alias→id | Memory per entry [T, to be measured in AON-033] | Use |
|---|---|---|---|---|
| `Map<string, number>` + `string[]` | O(1) avg | O(1) | Map entry ~40–80 B + string (~16 B header + 1–2 B/char; a 36-char UUID ≈ 56–90 B) + array slot 8 B ⇒ ~110–180 B | request/session default |
| Binary UUID store: `Uint8Array(16·m)` + open-addressing `Uint32Array` index (load 0.5) | O(1) avg (hash of 16 bytes) | O(1) + format on read | 16 B + 8 B ≈ 24 B (+ no per-entry GC objects) | process-local, ≥100k ids |
| `Buffer` | as Uint8Array (Node-only) | | | not used in core (browser compatibility) |
| `Uint32Array` alone | n/a (no hash) | integer ids only | 4 B | **rejected**: assumes integer ids |

Rule: arbitrary-string ids always use the Map implementation. The binary store is only for namespaces declared `uuid` where every value passes canonical validation.

## 4. Resolution and validation
```ts
resolve(alias: string, ctx: {registry: RegistrySnapshot; scope: Scope}): string
```
1. Parse `P<k>`, check namespace exists, 1 ≤ k ≤ m, else `AON_E_ALIAS_UNDEFINED`.
2. Check `registry.hash` prefix == document `rhash`, else `AON_E_REGISTRY_MISMATCH`.
3. Check `registry.scope` == ctx scope (tenant **must** match; session/request if set), else `AON_E_REGISTRY_MISMATCH`. **Never** fall back to another registry.
4. Return the identifier. Resolution is **not authorization**: callers must still authorize access to the referenced entity (AGENTS.md rule S4).

## 5. Lifecycle
- Request-local: created by `encode`, returned in `EncodeResult.registry`, discarded by the caller.
- Session: `createSessionRegistry({tenant, session, ttlMs, maxEntries})`. `extend(ids)` returns a **new** snapshot with the existing aliases unchanged (append-only), so aliases stay stable across turns. Expiry ⇒ decode gives `AON_E_REGISTRY_REQUIRED` with diagnostic `expired`. The LLM may still hold old aliases in context. Agents should re-send the legend, or the server should map stale aliases through the session's snapshot history (bounded to `maxSnapshots`).
- Inconsistency (hash mismatch): hard error. No partial decode.

## 6. Distributed design notes (Phase 7, informative)
Write-once, content-addressed snapshots (key = hash) avoid concurrent-update races: a new id means a new snapshot. A local LRU cache is in front, with batch `MGET` on miss and no per-alias round trips. Replication is eventual, which is safe because snapshots are immutable. Eviction affects only expired sessions. Failure means a hard error (no silent re-aliasing). Poisoning is prevented by tenant-prefixed keys and verifying the hash on load.

## 7. Cost accounting in benchmarks
The registry size in bytes, its serialized size, and **any tokens needed to show the model a legend** count against AON Context in every comparison (doc 15 §3).
