FROM node:24-bookworm-slim AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
# The Windows-generated lockfile is missing platform-specific optional packages.
RUN npm install --package-lock-only --ignore-scripts --include=optional --no-fund --no-audit \
    && npm ci --include=optional --no-fund --no-audit

FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 RETLEX_MODE=demo
COPY . .
COPY --from=dependencies /app/package-lock.json ./package-lock.json
COPY --from=dependencies /app/node_modules ./node_modules
RUN npm run build

FROM node:24-bookworm-slim AS run
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 RETLEX_MODE=demo PORT=3000
COPY --from=build --chown=node:node /app/package.json /app/next.config.ts /app/tsconfig.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/.next-retlex ./.next-retlex
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
CMD ["npm", "start", "--", "--hostname", "0.0.0.0", "--port", "3000"]
