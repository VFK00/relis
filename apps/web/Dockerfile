# Contexte de construction : racine du monorepo (voir docker-compose.yml).
FROM node:22-alpine AS build
WORKDIR /repo
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/engine/package.json packages/engine/
COPY services/api/package.json services/api/
COPY apps/web/package.json apps/web/
COPY apps/firefox-extension/package.json apps/firefox-extension/
RUN npm ci --no-audit --no-fund
COPY packages/engine packages/engine
COPY apps/web apps/web
RUN npm run build

FROM nginx:1.27-alpine
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/dist /usr/share/nginx/html
EXPOSE 80
