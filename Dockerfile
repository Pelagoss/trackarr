# Production Dockerfile for Trackarr
FROM node:26-alpine AS base
RUN apk add --no-cache ffmpeg

ARG TRACKER_HTTP_URL

ENV TRACKER_HTTP_URL=${TRACKER_HTTP_URL}


# What the scripts below need at runtime: migrations, seeds and content index.
# The site itself carries its own modules in .output. A script importing
# another package needs it here. Versions stay those of package-lock.json.
FROM base AS tools
WORKDIR /app
COPY package.json package-lock.json ./
RUN node -e " \
    const fs = require('fs'); \
    const pkg = JSON.parse(fs.readFileSync('package.json')); \
    const all = { ...pkg.dependencies, ...pkg.devDependencies }; \
    pkg.dependencies = Object.fromEntries(process.argv.slice(1).map((name) => { \
      if (!all[name]) throw new Error('Not in package.json: ' + name); \
      return [name, all[name]]; \
    })); \
    delete pkg.devDependencies; \
    delete pkg.scripts; \
    fs.writeFileSync('package.json', JSON.stringify(pkg)); \
    " @noble/hashes bencode drizzle-kit drizzle-orm postgres tsx \
    && npm install --no-audit --no-fund

# Rebuild the source code only when needed
FROM base AS builder
WORKDIR /app
COPY . .

RUN npm ci
RUN npm run build

# Production image, copy all the files and run nuxt
FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nuxtjs

# Copy built application
COPY --from=builder --chown=nuxtjs:nodejs /app/.output ./.output

# Copy files needed for database migrations
COPY --from=builder --chown=nuxtjs:nodejs /app/package.json ./package.json
COPY --from=builder --chown=nuxtjs:nodejs /app/drizzle.config.ts ./drizzle.config.ts
COPY --from=builder --chown=nuxtjs:nodejs /app/server/db ./server/db
COPY --from=builder --chown=nuxtjs:nodejs /app/scripts/seed-categories.ts ./scripts/seed-categories.ts
COPY --from=builder --chown=nuxtjs:nodejs /app/scripts/index-seeds.ts ./scripts/
COPY --from=builder --chown=nuxtjs:nodejs /app/shared/utils/release/crossSeed.ts /app/shared/utils/release/torrent.ts /app/shared/utils/release/torrentFields.ts ./shared/utils/release/
COPY --from=builder --chown=nuxtjs:nodejs /app/shared/utils/federationLimits.ts ./shared/utils/
# Optional demo data, only loaded by npm run seed:demo
COPY --from=builder --chown=nuxtjs:nodejs /app/scripts/seed-demo.ts /app/scripts/demo-data.ts ./scripts/
COPY --from=builder --chown=nuxtjs:nodejs /app/scripts/demo-banners ./scripts/demo-banners
COPY --from=builder --chown=nuxtjs:nodejs /app/scripts/demo-posters ./scripts/demo-posters
COPY --from=builder --chown=nuxtjs:nodejs /app/server/utils/demo.ts /app/server/utils/panic.ts ./server/utils/
COPY --from=builder --chown=nuxtjs:nodejs /app/shared/utils/cosmetics.ts /app/shared/utils/profileScenes.ts ./shared/utils/
COPY --from=builder --chown=nuxtjs:nodejs /app/i18n/locales/fr/app.json ./i18n/locales/fr/
COPY --from=builder --chown=nuxtjs:nodejs /app/scripts/db-push.sh ./scripts/db-push.sh
COPY --from=builder --chown=nuxtjs:nodejs /app/scripts/with-migration-lock.mjs ./scripts/with-migration-lock.mjs
COPY --from=builder --chown=nuxtjs:nodejs /app/scripts/apply-sql-migrations.mjs ./scripts/apply-sql-migrations.mjs
COPY --from=builder --chown=nuxtjs:nodejs /app/scripts/entrypoint.sh ./scripts/entrypoint.sh
COPY --from=tools --chown=nuxtjs:nodejs /app/node_modules ./node_modules


RUN mkdir -p /app/public/uploads && \
    chown -R nuxtjs:nodejs /app/public/uploads

RUN chmod +x ./scripts/db-push.sh ./scripts/entrypoint.sh

USER nuxtjs

EXPOSE 3000

ENV NUXT_HOST=0.0.0.0
ENV NUXT_PORT=3000

ENTRYPOINT ["./scripts/entrypoint.sh"]
