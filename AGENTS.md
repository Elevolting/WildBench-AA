<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## WildBench-AA Design & Guardrails

Before modifying UI, styling, motion, catalogs, or builder workflows in `src/app/builder/`, read [docs/design-handoff.md](docs/design-handoff.md) first and follow all design tokens, dark-mode rules (`月之暗面` / `阳之亮面`), dual-library sync invariants, and anti-regression guardrails.

