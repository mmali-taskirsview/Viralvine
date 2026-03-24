# Build stage - compile Go operator
FROM golang:1.21-alpine AS builder

WORKDIR /app

# Install build dependencies
RUN apk add --no-cache git make gcc musl-dev

# Copy go mod files
COPY go.mod go.sum ./

# Download dependencies
RUN go mod download

# Copy source code
COPY . .

# Build the operator binary
RUN CGO_ENABLED=1 GOOS=linux go build \
    -a -installsuffix cgo \
    -ldflags="-w -s" \
    -o bin/operator-controller main.go

# Runtime stage - minimal image
FROM alpine:3.18

# Install runtime dependencies
RUN apk add --no-cache ca-certificates tzdata curl

# Create non-root user
RUN addgroup -g 1000 viralvine && \
    adduser -u 1000 -G viralvine -D viralvine

WORKDIR /app

# Copy binary from builder
COPY --from=builder /app/bin/operator-controller .

# Copy startup script
COPY --chown=viralvine:viralvine entrypoint.sh .
RUN chmod +x entrypoint.sh

# Switch to non-root user
USER viralvine

# Health check
HEALTHCHECK --interval=10s --timeout=5s --start-period=5s --retries=3 \
    CMD curl -f http://localhost:8081/health/ready || exit 1

# Expose ports
# 9443 = webhook server
# 8080 = metrics
# 8081 = health checks
EXPOSE 9443 8080 8081

# Run operator
ENTRYPOINT ["./entrypoint.sh"]
CMD ["./operator-controller"]
