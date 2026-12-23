FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Self-contained builds from a clean clone: downloads the ignored CCKP archives if absent.
RUN node scripts/ensure-data.mjs && npm run build

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8787
ENV CACHE_DIR=/data/cache
RUN mkdir -p /data/cache
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY --from=build /app/server ./server
COPY --from=build /app/shared ./shared
COPY --from=build /app/scripts ./scripts
COPY --from=build /app/data/baked/cckp_0p5.bin ./data/baked/cckp_0p5.bin
COPY --from=build /app/data/baked/hd30_0p5.bin ./data/baked/hd30_0p5.bin
COPY --from=build /app/data/reference ./data/reference
EXPOSE 8787
CMD ["node", "--max-old-space-size=256", "server/index.js"]
