.PHONY: install dev build lint typecheck test coverage example clean

install:
	pnpm install --frozen-lockfile

dev:
	pnpm test:watch

build:
	pnpm build

lint:
	pnpm lint

typecheck:
	pnpm typecheck

test:
	pnpm test

coverage:
	pnpm coverage

example:
	pnpm example

clean:
	pnpm clean
