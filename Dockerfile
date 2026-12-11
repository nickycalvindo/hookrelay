# One image, two commands: the Next.js app (default) and the worker.
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
# postinstall runs `prisma generate` into src/generated.
RUN npm ci

FROM node:24-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate \
 && npx next build \
 && npx esbuild src/worker/index.ts --bundle --platform=node --format=esm \
      --packages=external --outfile=dist/worker.mjs

FROM node:24-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
# shortcut: keeps devDependencies so `prisma migrate deploy` works in the image; prune once migrations run from a separate job.
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json /app/prisma.config.ts ./
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/public ./public
COPY --from=build /app/.next ./.next
COPY --from=build /app/dist ./dist
COPY --from=build /app/next.config.ts ./
USER node
EXPOSE 3000
CMD ["sh", "-c", "npx prisma migrate deploy && npx next start -H 0.0.0.0 -p 3000"]
