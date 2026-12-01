.PHONY: install dev build lint typecheck test coverage example clean app demo docker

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
