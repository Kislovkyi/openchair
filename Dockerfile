FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM deps AS source
COPY . .

# Runs migrations, the demo seed and the background worker straight from the TypeScript source.
FROM source AS jobs
ENV NODE_ENV=production
USER node
CMD ["npm", "run", "worker"]

FROM source AS build
ENV NEXT_TELEMETRY_DISABLED=1
# The build only checks that a secret exists. The real one comes from the environment at run time.
RUN BETTER_AUTH_SECRET=only-used-while-building-the-image BETTER_AUTH_URL=http://localhost:3000 npm run build

FROM node:24-alpine AS web
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000 UPLOAD_DIR=/data/uploads
RUN mkdir -p /data/uploads && chown node:node /data/uploads
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
USER node
VOLUME /data/uploads
EXPOSE 3000
CMD ["node", "server.js"]
