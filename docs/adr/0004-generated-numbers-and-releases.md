# 4. Generated numbers, releases and demos

Status: accepted (M5)

## Context

STANDARDS 4.13 to 4.15 require README numbers that come from scripts and are checked in CI,
releases cut by semantic-release with versions below 1.0.0, and a demo and walkthrough
regenerated from committed scripts.

## Decision

- **Line counts use `cloc`**, installed as a dev dependency, instead of `scc` or `tokei`: neither
  is distributed through npm, and `cloc` gives the same split (code lines without blanks or
  comments) from `pnpm install` alone, locally and in CI.
- **Two kinds of numbers.** Deterministic numbers (lines, test count, coverage, dependencies,
  bundle sizes) are re-measured by `node scripts/stats.ts --check` in CI, which fails when they
  differ from `stats.json` or the README. Timings (test wall time, `make bench`) depend on the
  machine, so they are measured by `make stats` / `make bench`, committed as JSON
  (`stats.json`, `bench/results.json`) with the machine, Node version, commit and date, and only
  rendered in CI.
- **Benchmark method.** 5 warm-up runs, then 50 measured runs of 1000 calls each with
  `performance.now`; p50 and p95 of the per-call time. The tool's `execute` returns
  synchronously (a fake with a known fixed delay of zero), so the numbers are this library's
  own overhead, and a direct `execute` call is measured as the baseline.
- **Releases.** semantic-release with the `conventionalcommits` preset runs on `main` after CI
  passes. A `v0.0.0` tag is seeded on the first run and breaking changes bump the minor, so
  versions stay below 1.0.0. `@semantic-release/npm` runs with `npmPublish: false` (it only bumps
  `package.json`) until the repository is public.
- **Demos.** The short demo is a Playwright recording of the example page
  (`demo/record-demo.ts`, converted to GIF with ffmpeg); the library has a UI through its
  example, so a UI recording shows more than a terminal tape. The walkthrough
  (`demo/record-walkthrough.ts`) renders slides from the real source files and from outputs
  computed when it runs, then records the live page, with captions. CI regenerates both on
  release and attaches them to the deployed site.

## Consequences

- A change that adds code or tests must be followed by `make stats` or CI fails.
- Benchmark numbers in the README are from one machine and say which; re-running `make bench`
  elsewhere gives different absolute values.
