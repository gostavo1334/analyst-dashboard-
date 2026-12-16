# Stage 1: Build React Dashboard
FROM node:22-alpine AS frontend-build
WORKDIR /app/dashboard-react
COPY dashboard-react/package*.json ./
RUN npm ci
COPY dashboard-react/ ./
RUN npm run build

# Stage 2: Build TypeScript Backend
FROM node:22-alpine AS backend-build
WORKDIR /app
COPY package*.json tsconfig.json ./
RUN npm ci
COPY src/ ./src/
RUN npx tsc

# Stage 3: Production Runtime
FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV DATA_DIR=/app/data

COPY package*.json ./
RUN npm ci --omit=dev

COPY --from=backend-build /app/dist ./dist
COPY --from=frontend-build /app/dashboard-react/dist ./dashboard-react/dist

RUN mkdir -p /app/data/auth /app/data/snapshots /app/data/exports

EXPOSE 3000
CMD ["node", "dist/server.js"]
