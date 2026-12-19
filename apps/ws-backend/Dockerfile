FROM node:20-alpine AS builder
WORKDIR /app

RUN apk add --no-cache openssl

COPY package.json package-lock.json turbo.json ./

COPY packages/typescript-config ./packages/typescript-config
COPY packages/backend-common ./packages/backend-common
COPY packages/db ./packages/db
COPY apps/ws-backend ./apps/ws-backend

RUN npm install --include=dev
RUN npm run generate -w @repo/db
RUN ./node_modules/.bin/turbo run build --filter=ws-backend...

FROM node:20-alpine AS runner
WORKDIR /app

RUN apk add --no-cache openssl

ENV NODE_ENV=production

COPY --from=builder /app ./

EXPOSE 8088
CMD ["node", "apps/ws-backend/dist/index.js"]
