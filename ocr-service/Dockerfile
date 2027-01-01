FROM python:3.12-slim

WORKDIR /app

# Install system dependencies (needed for OpenCV and generic image processing)
RUN apt-get update && apt-get install -y --no-install-recommends \
    libgl1 \
    libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

# Install pinned, hash-verified production-only dependencies (Python 3.12 Linux x86_64)
COPY requirements-prod.lock ./
RUN pip install --no-cache-dir --require-hashes -r requirements-prod.lock

# Copy application code, keep a mount-safe manifest copy, and run as non-root user
COPY . .
RUN cp /app/models/manifest.json /app/models_manifest.json \
    && mkdir -p /app/.cache /app/models \
    && useradd --create-home --shell /usr/sbin/nologin appuser \
    && chown -R appuser:appuser /app

USER appuser

EXPOSE 8765

HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8765/v1/ready', timeout=2)"

CMD ["uvicorn", "app.api:app", "--host", "0.0.0.0", "--port", "8765"]
