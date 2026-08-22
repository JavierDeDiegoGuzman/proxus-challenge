FROM ghcr.io/astral-sh/uv:0.9.3 AS uv

FROM python:3.12-slim-bookworm

ENV DOCLING_ARTIFACTS_PATH=/opt/docling/models \
    HOST=0.0.0.0 \
    OMP_NUM_THREADS=4 \
    PATH=/app/.venv/bin:$PATH \
    PORT=8000 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy

RUN apt-get update \
    && apt-get install --no-install-recommends -y libgl1 libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system proxus \
    && useradd --system --gid proxus --home-dir /app proxus

COPY --from=uv /uv /uvx /bin/

WORKDIR /app

COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

COPY src ./src
RUN uv sync --frozen --no-dev \
    && docling-tools models download layout tableformer --output-dir "$DOCLING_ARTIFACTS_PATH"

USER proxus

EXPOSE 8000

CMD ["sh", "-c", "exec uvicorn proxus_document_processor.main:app --host \"$HOST\" --port \"$PORT\""]
