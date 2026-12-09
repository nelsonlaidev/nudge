FROM node:24-bookworm-slim AS base
WORKDIR /app

FROM base AS tools
COPY package.json ./
RUN npm install --global "$(node -p 'require("./package.json").packageManager')"

FROM tools AS build
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=nudge-pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --store-dir=/pnpm/store
COPY . .
RUN pnpm env:generate && pnpm build

FROM base AS runtime
COPY --from=build /app/.output/ ./.output/
COPY --from=build /app/drizzle/ ./drizzle/
COPY --from=build /app/.env.schema ./
COPY --from=build /app/node_modules/varlock/ ./node_modules/varlock/
RUN ln -s /app/node_modules/varlock/bin/cli.js /usr/local/bin/varlock
RUN mkdir -p /app/data /app/src \
    && chown node:node /app/data /app/src

USER node
VOLUME ["/app/data"]
EXPOSE 3000
CMD ["node", "--import", "varlock/auto-load", ".output/server/index.mjs"]
