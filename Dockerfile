FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY server ./server
COPY client ./client
COPY public ./public
RUN npm run build && npm prune --omit=dev

FROM node:24-bookworm-slim
ENV NODE_ENV=production BIND_HOST=0.0.0.0
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/public ./public
COPY package.json ./
COPY server ./server
COPY docs/openapi.json ./docs/openapi.json
RUN mkdir data && chown node:node data
USER node
EXPOSE 3100
CMD ["node","server/start.js"]
