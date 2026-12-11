# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS build

RUN npm install --global pnpm@10.13.1
RUN pnpm config set store-dir /pnpm/store
WORKDIR /app

# Preserve the workspace dependency graph without copying unrelated source files.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/univo/package.json ./packages/univo/
COPY examples/realtime/package.json ./examples/realtime/
COPY services/proofs/package.json ./services/proofs/
RUN --mount=type=cache,id=proofs-pnpm,target=/pnpm/store \
	pnpm --filter @univo/proofs... install --frozen-lockfile

# Source edits leave the dependency installation layer cached.
COPY services/proofs/tsconfig.json ./services/proofs/
COPY services/proofs/src ./services/proofs/src
RUN pnpm --filter @univo/proofs build
RUN --mount=type=cache,id=proofs-pnpm,target=/pnpm/store \
	pnpm --filter @univo/proofs deploy --legacy --prod /out

FROM node:24-bookworm-slim AS runtime

ENV NODE_ENV=production
WORKDIR /app/services/proofs

# Keep runtime dependencies in a separate layer from frequently changing code.
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /out/package.json ./
COPY --from=build /out/dist ./dist

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s \
	CMD node -e 'fetch("http://127.0.0.1:3000/health").then(response => process.exit(response.ok ? 0 : 1)).catch(() => process.exit(1))'

CMD ["node", "dist/main.js"]
