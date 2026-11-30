# Contexte de construction : racine du monorepo (voir docker-compose.yml).
FROM node:22-alpine
WORKDIR /repo
ENV NODE_ENV=production
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/engine/package.json packages/engine/
COPY services/api/package.json services/api/
COPY apps/web/package.json apps/web/
COPY apps/firefox-extension/package.json apps/firefox-extension/
# Les dépendances de développement contiennent les dictionnaires Hunspell à compiler.
RUN npm ci --include=dev --no-audit --no-fund
COPY packages/engine packages/engine
COPY services/api services/api
RUN node packages/engine/scripts/build-dictionaries.mjs
EXPOSE 8010
USER node
CMD ["npx", "tsx", "services/api/src/server.ts"]
