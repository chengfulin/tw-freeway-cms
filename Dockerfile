# syntax=docker/dockerfile:1
# 國道即時路況查詢 Web App：前端 production build ＋ FastAPI 單一映像（plan「部署」、quickstart §4、§8；T120）。
# 本機 `docker compose up --build` 與 Cloud Run `gcloud run deploy --source .` 使用同一份 Dockerfile。
# - 只用 production build（`npm run build` → frontend/dist）；E2E 用的 `--mode test` 產物（dist-test）不進映像。
# - 機密不進映像：.env 由 .dockerignore 排除，執行期由 compose env_file 或 Cloud Run Secret Manager 注入。

# ---- 1. 前端建置（Node 22） ----
FROM node:22-slim AS frontend
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# ---- 2. 後端依賴（依 backend/uv.lock 鎖定版本，不含 dev 群組） ----
FROM python:3.12-slim AS backend-deps
COPY --from=ghcr.io/astral-sh/uv:0.9 /uv /bin/uv
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    UV_PROJECT_ENVIRONMENT=/opt/venv
WORKDIR /app/backend
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

# ---- 3. 執行期 ----
FROM python:3.12-slim AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH=/opt/venv/bin:$PATH \
    STATIC_DIR=/app/frontend/dist \
    PORT=8080
# 非 root 執行
RUN groupadd --system app && useradd --system --gid app --no-create-home --home-dir /nonexistent app
COPY --from=backend-deps /opt/venv /opt/venv
# 目錄結構與 repo 相同（/app 即 repo 根）：config.REPO_ROOT、fake_tdx 的 fixtures 路徑都以此為基準。
# fixtures/prototype-v7 只供非 production 的 TDX_MODE=fixture（本機容器驗證）；production 由設定驗證拒絕 fixture 模式。
COPY backend/app /app/backend/app
COPY fixtures/prototype-v7 /app/fixtures/prototype-v7
COPY --from=frontend /src/frontend/dist /app/frontend/dist
WORKDIR /app/backend
USER app
EXPOSE 8080
# Cloud Run 以 PORT 環境變數指定埠（預設 8080）；exec 讓 uvicorn 成為 PID 1 以接收 SIGTERM。
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port \"${PORT:-8080}\""]
