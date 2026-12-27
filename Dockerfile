# One container: the gateway answers on PORT and starts the website behind it on a private port.
FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --no-fund
COPY . .
RUN npm run build

FROM node:24-bookworm-slim AS run
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=7760 HOSTNAME=0.0.0.0 NODE_OPTIONS=--max-old-space-size=384
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/dist ./dist
USER node
EXPOSE 7760
HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# SIGTERM lets running answers end (25 s) and writes the totals. Give the container at least 30 s: docker stop -t 30
STOPSIGNAL SIGTERM
CMD ["node", "dist/gateway.mjs"]
