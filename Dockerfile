FROM node:26-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/* \
 && npm install -g @anthropic-ai/claude-code@2.1.354 && npm cache clean --force \
 && mkdir /data && chown node:node /data
WORKDIR /app
COPY server.mjs show.mjs ./
COPY public ./public
COPY context/context.md ./context.md
USER node
CMD ["node", "server.mjs"]
