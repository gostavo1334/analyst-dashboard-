# Stage 1: Build TypeScript Backend & Live Dashboard HTML
FROM node:22-alpine AS backend-build
WORKDIR /app
COPY package*.json tsconfig.json ./
RUN npm ci
COPY src/ ./src/
COPY scripts/ ./scripts/
COPY public/ ./public/
COPY *.html ./
RUN npm run build

# Stage 2: Production Runtime
FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV DATA_DIR=/app/data

COPY package*.json ./
RUN npm ci --omit=dev

COPY --from=backend-build /app/dist ./dist
COPY --from=backend-build /app/public ./public
COPY --from=backend-build /app/*.html ./

RUN mkdir -p /app/data/auth /app/data/snapshots /app/data/exports

EXPOSE 3000
CMD ["node", "dist/server.js"]
