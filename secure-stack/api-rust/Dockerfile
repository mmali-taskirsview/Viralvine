# Multi-stage build for Rust API
FROM rust:1.70-alpine AS builder

WORKDIR /app

# Install build dependencies
RUN apk add --no-cache musl-dev pkg-config openssl-dev

# Copy only dependency files first (for layer caching)
COPY Cargo.toml Cargo.lock ./

# Copy source code
COPY src ./src
COPY migrations ./migrations

# Build release binary
RUN cargo build --release

# Runtime stage - use distroless for minimal image
FROM alpine:3.18

WORKDIR /app

# Install runtime dependencies
RUN apk add --no-cache ca-certificates

# Create non-root user
RUN addgroup -g 1001 -S api && \
    adduser -S api -u 1001

# Copy binary from builder
COPY --from=builder /app/target/release/api /app/api

# Copy migrations for runtime reference
COPY --from=builder /app/migrations ./migrations

# Make API executable
RUN chmod +x /app/api && \
    chown -R api:api /app

# Switch to non-root user
USER api

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
    CMD wget --no-verbose --tries=1 --spider http://localhost:8000/health || exit 1

# Expose port
EXPOSE 8000

# Environment
ENV RUST_LOG=info

# Start application
CMD ["/app/api"]
