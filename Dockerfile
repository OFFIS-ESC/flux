# FLUX als Container. Gebaut wird in zwei Schritten: Der erste übersetzt
# Oberfläche und Server, der zweite enthält nur noch, was zum Betrieb nötig ist.
FROM --platform=$BUILDPLATFORM node:24-slim AS bau
WORKDIR /flux
COPY web/package.json web/package-lock.json web/
RUN cd web && npm ci --no-audit --no-fund
COPY server/package.json server/package-lock.json server/
RUN cd server && npm ci --no-audit --no-fund
COPY web web
COPY server server
RUN cd web && npm run build
RUN cd server && npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:24-slim
WORKDIR /flux
ENV NODE_ENV=production FLUX_CONTAINER=1 FLUX_DATEN=/daten TZ=Europe/Berlin
COPY --from=bau /flux/web/dist web/dist
COPY --from=bau /flux/server/package.json server/
COPY --from=bau /flux/server/node_modules server/node_modules
COPY --from=bau /flux/server/dist server/dist
COPY LICENSE NOTICE.md THIRD-PARTY-LICENSES.md ./
VOLUME /daten
EXPOSE 3000 1883
HEALTHCHECK --interval=60s --timeout=10s --start-period=60s CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.FLUX_PORT || (process.env.FLUX_DEMO === '1' ? 3100 : 3000)) + '/api/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
WORKDIR /flux/server
CMD ["node", "--disable-warning=ExperimentalWarning", "dist/index.js"]
