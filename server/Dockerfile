FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm install --omit=dev
COPY index.js sites.json ./
USER node
CMD ["node", "index.js"]
