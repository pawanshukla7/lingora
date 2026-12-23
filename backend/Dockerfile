FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

COPY requirements.txt ./
RUN pip install -r requirements.txt "psycopg[binary]>=3.1"

COPY app ./app
COPY schema.sql ./schema.sql

# For local container use only; mount/provide real data directories or switch
# DATABASE_URL to PostgreSQL (see docker-compose.yml).
RUN useradd --create-home --uid 10001 lingora && mkdir -p /data && chown lingora:lingora /data
USER lingora
ENV DATABASE_URL=sqlite:////data/lingora.db

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD python -c "import urllib.request,os; urllib.request.urlopen('http://127.0.0.1:'+os.environ.get('PORT','8000')+'/health', timeout=3)" || exit 1

CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
