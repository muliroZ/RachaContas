FROM python:3.12-slim

COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /bin/

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1
ENV UV_COMPILE_BYTECODE=1
ENV UV_LINK_MODE=copy
ENV UV_CACHE_DIR=/tmp/uv-cache

WORKDIR /app

COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-install-project --no-dev

COPY . .
RUN uv sync --frozen --no-dev

ENV PATH="/app/.venv/bin:$PATH"

RUN useradd -m appuser \
    && mkdir -p /app/instance /tmp/uv-cache \
    && chown -R appuser:appuser /app /tmp/uv-cache

USER appuser
WORKDIR /app/instance

EXPOSE 5000

CMD ["sh", "-c", "alembic -c /app/alembic.ini upgrade head && exec rachacontas"]
