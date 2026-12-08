# Security Policy

## Supported versions
Only the latest published `0.x` release receives fixes while AON is in alpha.

## Reporting a vulnerability
Please **do not open a public issue**. Use GitHub's private vulnerability reporting: **Security → Report a vulnerability** on this repository. Include a minimal AON document or input value that reproduces the problem and the error or behaviour you observed.

We aim to acknowledge reports within 5 working days and to publish a fix or mitigation before public disclosure.

## Scope
In scope:
- crashes, hangs or memory growth from untrusted AON input that bypass the documented limits;
- prototype pollution;
- cross-tenant or wrong-registry reference resolution;
- silent data corruption (a round-trip that is not exact).

The threat model is in [`docs/planning/14_SECURITY_THREAT_MODEL.md`](docs/planning/14_SECURITY_THREAT_MODEL.md).

## What AON does not protect against
- **Prompt injection.** Serialized values are data. AON keeps them from breaking the document structure, but it cannot stop a model from following instructions written inside them.
- **Authorization.** Reference aliases and registries are not credentials. Applications must authorize access to the entities they resolve.
