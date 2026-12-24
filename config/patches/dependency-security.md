# Dependency security fixes

These temporary patches cover advisories without a published fixed release.
Replace each patch with an upstream fixed version when available. Raw registry
audits continue to flag the original package versions; the patches do not rewrite
versions or suppress advisories.

| Package                         | Advisory            | Mitigation                                                                                                                                                       |
| ------------------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| braces 3.0.3                    | GHSA-vfj7-8cjw-p6xm | Bound brace and parenthesis nesting and recursive AST walkers to 128 levels. Reject excessive nesting with a controlled SyntaxError before exhausting the stack. |
| sprintf-js 1.1.3                | GHSA-hp3w-g68c-fv3c | Clamp numeric precision to the ECMAScript range before formatting; protect both Node and browser entries.                                                        |
| minimatch 9.0.9, 10.2.5, 10.2.6 | GHSA-g3hv-75wg-m249 | Backport minimatch 11.0.1: stop `**/..` splitting at `braceExpandMax` patterns and skip pairwise dedupe above 1000 patterns.                                     |
| glob 13.0.6                     | GHSA-3g3m-2fjr-6pw4 | Backport glob 14.0.2: return after an abort instead of continuing the walk. Load the unbundled build so the patched walker and minimatch are used.               |
| picomatch 2.3.2, 4.0.4–4.0.7    | GHSA-fc5q-39xc-vjpf | Collapse redundant outer quantifiers on single-branch wildcard extglobs (`+(*)`, `+(*a)`) and bound repeated wildcard alternatives so nested stars cannot hang.  |

The braces patch applies to docs tooling and isolated audit tools.
The minimatch and glob patches apply to every workspace that installs an affected copy;
minimatch 3.1.5 and 5.1.9 predate the vulnerable optimizer and need no patch. Upstream fixes
ship only in minimatch 11 and glob 14, which change matching semantics and are not yet
accepted by eslint, electron-builder or Vercel.
Desktop no longer installs braces after removing the unused shadcn generator CLI.
The formatting patch applies to desktop.

`config/scripts/dependency-security-patches.test.mjs` exercises excessive numeric
precision in both installed desktop formatting entries. The minimatch pattern-count
and glob read-count examples were retired without replacement. The remaining test
uses packages installed from the workspace lockfile without installs or registry access. Normal patterns and formatting
retain their previous behavior. Excessive brace patterns now fail explicitly;
out-of-range numeric precision is clamped instead of throwing a RangeError.

Published fixes are used for node-forge, Hono, Markdown-it, Vite, Vitest, and path-to-regexp.
No development dependency is omitted from the audit.
