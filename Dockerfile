# Lastdrop: the built web game and its room server in one image, on one port.
#   docker build -t lastdrop .
#   docker run -p 3210:3210 -v lastdrop-data:/data lastdrop    -> http://localhost:3210
# ---------------------------------------------------------------- build
# the output (dist/ and the bundled server.mjs) is plain JS, so it builds natively for every target platform
FROM --platform=$BUILDPLATFORM node:22-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# .git is not in the build context: CI passes the commit (build-arg GIT_COMMIT) so logs can record it
ARG GIT_COMMIT=
ENV GIT_COMMIT=$GIT_COMMIT
RUN npm run build && npm run build:server

# ---------------------------------------------------------------- runtime: plain Node, no node_modules (the server is one bundled file)
FROM node:22-slim
LABEL org.opencontainers.image.source="https://github.com/madtsuki/lastdrop" \
      org.opencontainers.image.description="Lastdrop: the built web game and its room server on one port"
ENV NODE_ENV=production PORT=3210 LOG_DIR=/data STATIC_DIR=/app/dist
WORKDIR /app
COPY --from=build /src/build/server.mjs ./server.mjs
COPY --from=build /src/dist ./dist
COPY apps/server/docker-entrypoint.sh /usr/local/bin/lastdrop
# starts as root only to give a mounted /data volume to `node` (volumes often mount root-owned), then runs as `node`
RUN chmod 755 /usr/local/bin/lastdrop && mkdir -p /data && chown node:node /data
VOLUME /data
EXPOSE 3210
HEALTHCHECK --interval=30s --timeout=3s CMD node -e "fetch('http://localhost:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
ENTRYPOINT ["/usr/local/bin/lastdrop"]
