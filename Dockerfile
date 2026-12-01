FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PM_HOST=0.0.0.0 \
    PM_PORT=8050 \
    PM_DB_PATH=/app/data/pm.db

WORKDIR /app

COPY pyproject.toml README.md ./
RUN pip install --no-cache-dir "fastapi>=0.110" "uvicorn>=0.27" "python-multipart>=0.0.9"

COPY app ./app
COPY start.sh ./

RUN useradd --create-home --uid 10001 pm \
    && mkdir -p /app/data/uploads \
    && chown -R pm:pm /app
USER pm

VOLUME ["/app/data"]
EXPOSE 8050

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8050/api/health', timeout=3).status==200 else 1)"

CMD ["python", "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8050"]
