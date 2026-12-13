FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3000 DB_PATH=/app/data/invoice.db
COPY package*.json ./
RUN npm ci --omit=dev || npm install --omit=dev
COPY . .
VOLUME ["/app/data"]
EXPOSE 3000
CMD ["npm", "start"]
