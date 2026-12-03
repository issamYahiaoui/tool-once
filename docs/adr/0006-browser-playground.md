# 6. A browser playground built from the library itself

Status: accepted

## Context

Trying tool-once used to mean cloning the repository. A page where a visitor edits a tool
definition and sees every export and every reply answers "what does this do?" in seconds, but
only if it shows what the library really produces, not a separate imitation of it.

## Decision

- **The real code, bundled for the browser.** `site/playground/main.ts` imports `defineTool`,
  `dispatch`, the five exporters and the six call formats from `src/` and esbuild bundles them
  with Zod and `@langchain/core` into `site/dist/playground/app.js` during `make site`. The page
  is static and served by the same Workers static-assets site as the rest of the docs, so there
  is no endpoint to validate, rate limit or keep alive.
- **No model is called.** The "call from the model" is built from the arguments the visitor
  types, in each provider's shape. The page says so. No provider key is ever asked for.
- **The definition is evaluated in the visitor's own tab** with only `z` and `defineTool` in
  scope. Nothing typed is sent, stored or logged; the browser test asserts that typing makes
  no network request. Each call stops waiting after 3 s so a tool that never resolves cannot
  leave the page stuck.
- **Logic apart from the DOM.** `engine.ts` holds everything that is not rendering and is
  covered by Vitest in Node; `e2e.ts` drives the built page in Chromium in CI and, after each
  deploy, against the live URL.

## Consequences

- The bundle is about 1 MB (240 kB gzip), mostly `@langchain/core`. It loads once and is cached;
  the library's own bundle size, reported in the README, is unaffected.
- esbuild is a dev dependency, used only to build the site.
