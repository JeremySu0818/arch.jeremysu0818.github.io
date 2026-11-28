FROM node:24-bookworm-slim
WORKDIR /relay
COPY proxy/package*.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY proxy/server.mjs ./
USER node
EXPOSE 8080
CMD ["node","server.mjs"]
