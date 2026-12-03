# Example app (Next.js standalone). Build from the repository root:
#   docker build -f examples/app/Dockerfile -t tool-once-example .
FROM node:22-slim AS build
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json tsconfig.build.json ./
COPY examples/app/package.json examples/app/
RUN pnpm install --frozen-lockfile
COPY src src
COPY examples/app examples/app
# The page imports the shared stylesheet and fonts from the static site.
COPY site/ink.css site/ink.css
COPY site/fonts site/fonts
RUN pnpm build && pnpm --filter tool-once-example-app build

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build /repo/examples/app/.next/standalone ./
COPY --from=build /repo/examples/app/.next/static ./examples/app/.next/static
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --retries=5 \
  CMD node -e "fetch('http://localhost:3000/').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "examples/app/server.js"]
