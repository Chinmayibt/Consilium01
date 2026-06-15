# ai-mind-works (Consilium)

Monorepo: `frontend/`, `backend/`, `desktop/`.

**Product documentation:** [docs/PRD.md](docs/PRD.md) — full PRD of implemented features, flows, APIs, and gaps.

## Documentation

- [Product Requirements (PRD)](docs/PRD.md)
- [Technical Implementation](docs/TECHNICAL_IMPLEMENTATION.md)

## Run locally

### 1. Infrastructure

```bash
cd backend
docker compose up -d mongodb redis
```

### 2. Backend API

```bash
cd backend
cp .env.example .env   # set GROQ_API_KEY and HINDSIGHT_API_KEY

# Infrastructure only (do not start the `api` service — it conflicts on port 8000):
docker compose up -d mongodb redis

# If Docker API is already running, stop it so local uvicorn uses your .env:
# docker compose stop api

PYTHONPATH=. uvicorn app.main:app --reload --port 8000
```

Verify: `curl http://127.0.0.1:8000/api/health` should show `"groq_configured": true`.

API: http://localhost:8000

### 3. Frontend

```bash
cd frontend
npm install
npm run dev
```

App: http://localhost:3000

### 4. Desktop agent (live audio transcription)

From the repo root:

```bash
python -m desktop.daemon
```

See [desktop/README.md](desktop/README.md) for macOS audio routing setup. When the daemon is running, starting a meeting in the UI auto-launches transcription.

### 5. Post-meeting processing

When a meeting ends, summary, action items, decisions, and tasks are generated **automatically in the API process**. A Celery worker is **optional** (only needed for scheduled background jobs such as weekly reflect).

Without `GROQ_API_KEY`, the backend still saves a basic summary and creates tasks from transcript content.

### 6. Verify end-to-end

1. Log in and open a workspace meeting page.
2. Start the meeting (desktop daemon should be running for live audio).
3. Speak or let transcription run for a few seconds.
4. Stop the meeting.
5. Within a few seconds: Summary tab shows text, Action items tab shows bullets and extracted tasks.
