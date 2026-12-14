FROM node:22-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends python3 curl git ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/bila
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit
COPY tools/ tools/
RUN npm run setup && mkdir runtime && cp -r .runtime/$(cat .runtime/version)/site runtime/ && cp .runtime/$(cat .runtime/version)/package.json runtime/

FROM node:22-bookworm-slim
WORKDIR /opt/bila
COPY --from=build /opt/bila/node_modules ./node_modules
COPY --from=build /opt/bila/runtime ./engine
COPY package.json LICENSE ./
COPY src/ src/
ENV HOST=0.0.0.0 PORT=3000 BILAVOICE_ROOT=/opt/bila/engine
USER node
EXPOSE 3000
CMD ["node","src/server.js"]
