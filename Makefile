.PHONY: install dev build lint typecheck test test-live coverage example clean app demo docker stats stats-check bench check-package demo-assets site playground

install:
	pnpm install --frozen-lockfile

dev:
	pnpm test:watch

build:
	pnpm build

lint: build
	pnpm lint

typecheck: build
	pnpm typecheck

test:
	pnpm test

# Real provider calls; each provider is skipped unless its API key is set.
test-live:
	pnpm test:live

coverage:
	pnpm coverage

example:
	pnpm example

clean:
	pnpm clean

app:
	pnpm example:app

demo:
	pnpm demo

docker:
	docker compose up --build

stats:
	pnpm build
	node scripts/stats.ts

stats-check:
	pnpm build
	node scripts/stats.ts --check

bench:
	pnpm build
	node bench/bench.ts

# Packs the package and runs publint and attw on the tarball, as CI does.
check-package:
	pnpm check:package

demo-assets:
	pnpm example:app
	node demo/record-demo.ts
	node demo/record-walkthrough.ts
	node demo/render-social.ts

site:
	node scripts/build-site.ts

# Builds the site and drives the browser playground in Chromium.
playground:
	pnpm test:playground
