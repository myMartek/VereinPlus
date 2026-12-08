# Sync-Dienst als Container, mit 7-Zip und zstd zum Entpacken der Partiendateien (Partiendienst).
# Bauen im Ordner mit der gebündelten Datei:
#   npm run build:server && docker build -f server/Dockerfile -t mitglieder-sync server/dist
FROM node:22-alpine
RUN apk add --no-cache 7zip zstd
WORKDIR /app
COPY sync-server.mjs /app/sync-server.mjs
ENV HOST=0.0.0.0 PORT=8787 DATA_DIR=/data
# Nutzer 1000 (node); /data muss ihm gehören
USER 1000
EXPOSE 8787
CMD ["node", "/app/sync-server.mjs"]
