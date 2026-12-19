# Base builder stage
FROM node:20-alpine AS builder

# Set working directory
WORKDIR /app

# Prisma requires OpenSSL on Alpine
RUN apk add --no-cache openssl

# Copy workspace config and package files
COPY package.json package-lock.json turbo.json ./

# Copy only the workspace packages and app needed for ws-backend
COPY packages/typescript-config ./packages/typescript-config
COPY packages/backend-common ./packages/backend-common
COPY packages/db ./packages/db
COPY apps/ws-backend ./apps/ws-backend

# Ensure devDependencies (typescript, turbo) are installed even if NODE_ENV=production
RUN npm install --include=dev

# Generate Prisma client
RUN npm run generate -w @repo/db

# Build the ws-backend package and its dependencies
RUN ./node_modules/.bin/turbo run build --filter=ws-backend...

# Runner stage
FROM node:20-alpine AS runner

WORKDIR /app

# Prisma runtime requires OpenSSL on Alpine
RUN apk add --no-cache openssl

ENV NODE_ENV=production

# Copy built files and dependencies from builder
COPY --from=builder /app ./

# Expose default WebSocket port (Render injects PORT at runtime)
EXPOSE 8088

CMD ["node", "apps/ws-backend/dist/index.js"]
