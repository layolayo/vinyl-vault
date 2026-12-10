# Stage 1: Build React PWA frontend
FROM node:22-alpine AS frontend-builder
WORKDIR /src/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# Stage 2: Build Go backend binary
FROM golang:1.26-alpine AS backend-builder
WORKDIR /src/backend
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/ ./
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /vinyl-vault-server .

# Stage 3: Minimal runtime image
FROM alpine:3.21
RUN apk add --no-cache ca-certificates tzdata \
    && adduser -D -h /app vinylvault
WORKDIR /app
COPY --from=backend-builder /vinyl-vault-server /app/vinyl-vault-server
COPY --from=frontend-builder /src/frontend/dist /app/static
RUN mkdir -p /data/uploads && chown -R vinylvault:vinylvault /app /data

USER vinylvault
ENV PORT=8092
ENV STATIC_DIR=/app/static
ENV UPLOADS_DIR=/data/uploads
EXPOSE 8092

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/api/health || exit 1

ENTRYPOINT ["/app/vinyl-vault-server"]
