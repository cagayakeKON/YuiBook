FROM node:24-bookworm-slim AS workspace
WORKDIR /app
COPY package.json ./
RUN npm install --global --ignore-scripts "$(node -p 'require("./package.json").packageManager')"
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/
COPY packages/languages/package.json packages/languages/

FROM workspace AS server-deps
COPY apps/server/package.json apps/server/
RUN --mount=type=cache,target=/pnpm/store \
    pnpm --filter @yuibook/server... install --prod --frozen-lockfile --store-dir=/pnpm/store

FROM node:24-bookworm-slim AS server
ENV NODE_ENV=production YUIBOOK_DATA=/data
RUN mkdir /data && chown node:node /data
# 保留工作区的相对链接，让 Node 能直接加载共用包里的 TypeScript。
COPY --from=server-deps /app /app
COPY packages/shared/src /app/packages/shared/src
COPY packages/languages/src /app/packages/languages/src
COPY apps/server/src /app/apps/server/src
WORKDIR /app/apps/server
USER node
EXPOSE 5182
CMD ["node", "src/main.ts"]

FROM workspace AS web-build
COPY packages/importer/package.json packages/importer/
COPY packages/locales/package.json packages/locales/
COPY apps/web/package.json apps/web/
RUN --mount=type=cache,target=/pnpm/store \
    pnpm --filter @yuibook/web... install --frozen-lockfile --store-dir=/pnpm/store
COPY scripts/dict.mjs scripts/
RUN node scripts/dict.mjs
COPY tsconfig.base.json ./
COPY packages packages/
COPY apps/web apps/web/
# 能选哪几台别处的同步服务器。写进页面和下面的响应头，改了要重新打包。
ARG YUIBOOK_SYNC_SERVERS=
ENV YUIBOOK_SYNC_SERVERS=$YUIBOOK_SYNC_SERVERS
RUN pnpm build
# 和页面共用正式版策略。响应头还管到 Worker，且能禁止其他网站嵌入。
RUN node --input-type=module <<'JS'
import { writeFileSync } from 'node:fs'
import { contentSecurityPolicy } from './apps/web/vite.config.ts'
writeFileSync('/app/policy.caddy', `header Content-Security-Policy "${contentSecurityPolicy(false)}; frame-ancestors 'none'"\n`)
JS

FROM caddy:2-alpine AS caddy
COPY --from=web-build /app/apps/web/dist /srv
COPY --from=web-build /app/policy.caddy /etc/caddy/policy.caddy
COPY deploy/Caddyfile /etc/caddy/Caddyfile
