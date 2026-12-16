FROM node:22-alpine

ENV NODE_ENV=production
WORKDIR /app

COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node server/package.json ./server/
COPY --chown=node:node packages/engine/package.json ./packages/engine/
COPY --chown=node:node packages/input/package.json ./packages/input/
RUN npm ci --omit=dev --workspace server && npm cache clean --force

COPY --chown=node:node packages/engine/src ./packages/engine/src
COPY --chown=node:node packages/input/src ./packages/input/src
COPY --chown=node:node server/src ./server/src
COPY --chown=node:node server/schema.sql ./server/

WORKDIR /app/server
USER node
EXPOSE 3000
CMD ["npm", "start"]
