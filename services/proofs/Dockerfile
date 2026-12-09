FROM node:24-bookworm-slim AS build

RUN npm install --global pnpm@10.13.1
WORKDIR /app

COPY . .
RUN pnpm --filter @univo/proofs... install --frozen-lockfile
RUN pnpm --filter @univo/proofs build
RUN pnpm --filter @univo/proofs deploy --legacy --prod /out

FROM node:24-bookworm-slim AS runtime

ENV NODE_ENV=production
WORKDIR /app/services/proofs

COPY --from=build /out ./

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s \
	CMD node -e 'fetch("http://127.0.0.1:3000/health").then(response => process.exit(response.ok ? 0 : 1)).catch(() => process.exit(1))'

CMD ["node", "dist/main.js"]
