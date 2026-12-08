// Conventional Commits (feat:, fix:, docs:, refactor:, test:, chore:, perf:, ci:, build:).
// The release workflow derives the changelog from these messages.
export default {
  extends: ["@commitlint/config-conventional"],
  rules: {
    "scope-enum": [1, "always", ["aon", "spec", "bench", "research", "docs", "ci", "deps", "release"]],
  },
};
