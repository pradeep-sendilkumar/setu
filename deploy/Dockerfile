# One image with the API and the built website
FROM node:20-alpine AS web
WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

FROM node:20-alpine
WORKDIR /app/server
COPY server/package*.json ./
RUN npm ci --omit=dev
COPY server/ ./
COPY --from=web /app/client/dist /app/client/dist
ENV NODE_ENV=production CLIENT_DIST=/app/client/dist PORT=5000
EXPOSE 5000
HEALTHCHECK --interval=10s --timeout=3s CMD wget -qO- http://localhost:5000/api/v1/health || exit 1
CMD ["node", "src/server.js"]
