# Consilium (ai-mind-works) — Technical Implementation

**Version:** 1.0 (as implemented)  
**Last updated:** June 2025  
**Repository:** Monorepo — `frontend/`, `backend/`, `desktop/`, `docs/`

This document is an engineer-facing reference for **how the system is built**: architecture, code layout, APIs, data models, integrations, realtime flows, configuration, and failure modes. For product requirements and user flows, see [PRD.md](PRD.md).

---

## Table of Contents

1. [Overview](#1-overview)
2. [Technology Stack](#2-technology-stack)
3. [Backend Implementation](#3-backend-implementation)
4. [Integrations](#4-integrations)
5. [Frontend Implementation](#5-frontend-implementation)
6. [Desktop Agent](#6-desktop-agent)
7. [Configuration Reference](#7-configuration-reference)
8. [Local Development & Deployment](#8-local-development--deployment)
9. [Testing](#9-testing)
10. [Error Handling & Degradation](#10-error-handling--degradation)
11. [Known Gaps & Technical Debt](#11-known-gaps--technical-debt)
12. [File Index](#12-file-index)

---

## 1. Overview

**Consilium** is an AI-powered project intelligence platform. The core technical loop:

> Desktop/browser captures meeting audio → real-time transcription via WebSocket → MongoDB persistence → post-meeting Groq LLM artifacts (summary, tasks) → Kanban execution → optional GitHub validation and Hindsight long-term memory.

### Monorepo layout

```
ai-mind-works/
├── backend/          # FastAPI API, Celery workers, Beanie/MongoDB models
├── frontend/         # TanStack Start + React SPA
├── desktop/          # Local audio capture + Whisper transcription daemon
├── docs/             # PRD + this document
└── README.md         # Quick-start runbook
```

### System architecture

```mermaid
flowchart TB
  subgraph client [Clients]
    Browser[TanStack Start Frontend :3000]
    DesktopAgent[Desktop Daemon :9477]
  end
  subgraph api [Backend :8000]
    FastAPI[FastAPI + WebSocket]
    Services[Services Layer]
    Workers[Celery Worker optional]
  end
  subgraph data [Data]
    Mongo[(MongoDB :27017)]
    Redis[(Redis :6379)]
  end
  subgraph external [External APIs]
    Groq[Groq LLM]
    Hindsight[Hindsight Memory]
    GitHub[GitHub Webhooks]
  end
  Browser -->|REST JWT| FastAPI
  Browser -->|WS subscriber| FastAPI
  DesktopAgent -->|WS agent| FastAPI
  Browser -->|POST /start| DesktopAgent
  FastAPI --> Services --> Mongo
  Services --> Redis
  Workers --> Groq
  Workers --> Hindsight
  FastAPI --> Groq
  FastAPI --> Hindsight
  GitHub -->|webhook| FastAPI
```

### Key ports

| Service | Port | Notes |
|---------|------|-------|
| Frontend dev server | 3000 | TanStack Start / Vite |
| Backend API | 8000 | Uvicorn |
| Desktop daemon | 9477 | Local HTTP control plane |
| MongoDB | 27017 | Docker Compose |
| Redis | 6379 | Docker Compose (app DB 0, Celery broker 1, results 2) |

---

## 2. Technology Stack

| Layer | Technologies | Entry points |
|-------|--------------|--------------|
| **Frontend** | React 19, TanStack Start/Router, React Query 5, Tailwind CSS 4, shadcn/ui, Vite 7, Nitro 3 | `frontend/package.json`, `frontend/vite.config.ts` |
| **Backend** | FastAPI, Beanie/Motor, Pydantic v2, Redis, Celery, httpx | `backend/app/main.py` |
| **Desktop** | Python 3.11+, faster-whisper, sounddevice, websocket-client | `desktop/daemon.py` |
| **Data** | MongoDB 7, Redis 7 | `backend/docker-compose.yml` |
| **LLM** | Groq OpenAI-compatible API | `backend/app/integrations/groq.py` |
| **Memory** | Hindsight (Vectorize) REST API | `backend/app/hindsight/service.py` |

---

## 3. Backend Implementation

### 3.1 Application bootstrap

**Entry:** `backend/app/main.py`

| Concern | Implementation |
|---------|----------------|
| Factory | `create_app()` → module-level `app = create_app()` |
| Lifespan | `setup_logging` → `init_models()` (Beanie) → `connect_redis()` (best-effort) → shutdown closes Redis + Mongo |
| Middleware | `CORSMiddleware` only — origins from `settings.cors_origin_list` |
| Routers | 10 HTTP routers + inline WebSocket handler |
| WebSocket | `WS /ws/meetings/{meeting_id}` registered on app, not a separate router |

**Database init:** `backend/app/core/database.py` — Motor async client + `init_beanie(document_models=ALL_MODELS)`.

**Configuration:** `backend/app/core/config.py` — Pydantic `Settings` loaded from `backend/.env` via absolute path (`_BACKEND_DIR / ".env"`), so env works regardless of process cwd.

### 3.2 Layering pattern

```
HTTP Router (app/api/*/router.py)
    → Service (app/services/*.py)
        → Beanie Document (app/models/*.py)
        → External integration (app/integrations/, app/hindsight/)
```

- **Schemas:** `backend/app/schemas/` — Pydantic request/response DTOs, re-exported from `schemas/__init__.py`
- **Repositories:** `backend/app/repositories/` is a stub; services query Beanie directly
- **Permissions:** `backend/app/services/permissions.py` — workspace membership and lead checks

### 3.3 REST API catalog

All authenticated endpoints require `Authorization: Bearer <access_token>` unless noted.

#### Health

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/health` | No | Basic liveness |
| GET | `/api/health` | No | Extended: `groq_configured`, `hindsight_configured` |

#### Auth — prefix `/api/auth`

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/api/auth/register` | No | Email/password registration → tokens |
| POST | `/api/auth/login` | No | Login → access + refresh tokens |
| POST | `/api/auth/logout` | No | Revoke refresh token (body: `refresh_token`) |
| POST | `/api/auth/refresh` | No | Token rotation |
| GET | `/api/auth/me` | Yes | Current user profile |

#### Workspaces — prefix `/api/workspaces`

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/api/workspaces` | Yes | Create workspace (creator = lead) |
| GET | `/api/workspaces` | Yes | List user's workspaces |
| GET | `/api/workspaces/{workspace_id}` | Yes | Detail + members |
| PUT | `/api/workspaces/{workspace_id}` | Yes | Update name, GitHub, settings |
| DELETE | `/api/workspaces/{workspace_id}` | Yes | Soft delete |
| POST | `/api/workspaces/join` | Yes | Join via invite code |
| POST | `/api/workspaces/{workspace_id}/invite` | Yes | Return invite code (no email delivery) |
| POST | `/api/workspaces/{workspace_id}/regenerate-code` | Yes | Rotate invite code |

#### Meetings

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/api/workspaces/{workspace_id}/meetings` | Yes | Create meeting |
| GET | `/api/workspaces/{workspace_id}/meetings` | Yes | List meetings |
| GET | `/api/meetings/{meeting_id}` | Yes | Get meeting |
| PUT | `/api/meetings/{meeting_id}` | Yes | Update meeting |
| DELETE | `/api/meetings/{meeting_id}` | Yes | Soft delete |
| POST | `/api/meetings/{meeting_id}/start` | Yes | `scheduled` → `ready` |
| POST | `/api/meetings/{meeting_id}/stop` | Yes | → `ended` + artifact processing |
| POST | `/api/meetings/{meeting_id}/cancel` | Yes | → `cancelled` |
| POST | `/api/meetings/{meeting_id}/attendance/join` | Yes | Track attendance |
| POST | `/api/meetings/{meeting_id}/attendance/leave` | Yes | Leave attendance |
| POST | `/api/meetings/{meeting_id}/upload` | Yes | Upload text file → ended + processing |
| GET | `/api/meetings/{meeting_id}/transcript` | Yes | Paginated chunks (`page_size` ≤ 200) |
| GET | `/api/meetings/{meeting_id}/summary` | Yes | Summary, action items, key decisions |
| POST | `/api/meetings/{meeting_id}/reprocess` | Yes (lead) | Regenerate summary only (`include_tasks=False`) |

#### Tasks

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/api/workspaces/{workspace_id}/tasks` | Yes | List (members: assigned only) |
| POST | `/api/workspaces/{workspace_id}/tasks` | Yes | Manual create |
| GET | `/api/tasks/{task_id}` | Yes | Get task |
| PUT | `/api/tasks/{task_id}` | Yes | Update task |
| DELETE | `/api/tasks/{task_id}` | Yes | Soft delete |
| POST | `/api/tasks/{task_id}/move` | Yes | Kanban status change + history |
| POST | `/api/tasks/{task_id}/comments` | Yes | Add comment |
| POST | `/api/workspaces/{workspace_id}/tasks/extract` | Yes (lead) | Celery: extract from ended meetings |
| POST | `/api/workspaces/{workspace_id}/tasks/rebuild` | Yes (lead) | Delete auto tasks + re-extract |

#### GitHub

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/api/workspaces/{workspace_id}/github/connect` | Yes | Connect repo + installation |
| DELETE | `/api/workspaces/{workspace_id}/github/disconnect` | Yes | Disconnect |
| GET | `/api/workspaces/{workspace_id}/github/status` | Yes | Connection status |
| GET | `/api/workspaces/{workspace_id}/github/validate/{task_id}` | Yes | Validate task against PR/CI |
| POST | `/github/webhook` | HMAC | GitHub App webhook (no JWT) |

#### Copilot

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/api/workspaces/{workspace_id}/copilot/chat` | Yes | Chat with Hindsight recall + Groq |
| POST | `/api/copilot/feedback` | Yes | Thumbs up/down on message |
| GET | `/api/workspaces/{workspace_id}/copilot/history` | Yes | Conversation history |

#### Documents

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/api/workspaces/{workspace_id}/documents` | Yes | Multipart upload |
| GET | `/api/workspaces/{workspace_id}/documents` | Yes | List documents |
| GET | `/api/documents/{document_id}` | Yes | Raw file bytes |
| DELETE | `/api/documents/{document_id}` | Yes | Soft delete |

#### Analytics

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/api/workspaces/{workspace_id}/dashboard` | Yes | Manager dashboard metrics |
| GET | `/api/workspaces/{workspace_id}/analytics` | Yes | Burndown / velocity |
| GET | `/api/workspaces/{workspace_id}/roadmap` | Yes | Roadmap view data |
| GET | `/api/workspaces/{workspace_id}/risks` | Yes | Risk indicators |

#### Hindsight (lead only)

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/api/workspaces/{workspace_id}/hindsight/staging` | Lead | List staged memory candidates |
| POST | `.../hindsight/staging/{staging_id}/approve` | Lead | Approve → retain to Hindsight bank |
| POST | `.../hindsight/staging/{staging_id}/reject` | Lead | Reject staging item |
| POST | `/api/workspaces/{workspace_id}/hindsight/reflect` | Lead | Manual weekly-style reflect |

### 3.4 Authentication & authorization

**JWT** (`backend/app/core/security.py`):

| Token | Secret | TTL | Claims |
|-------|--------|-----|--------|
| Access | `JWT_SECRET` | 30 min (configurable) | `sub`, `email`, `type=access`, `exp` |
| Refresh | `JWT_REFRESH_SECRET` | 7 days | `sub`, `type=refresh`, `jti`, `exp` |

Refresh token JTIs are stored in Redis (`refresh:{jti}`) for revocation on logout.

**Dependencies** (`backend/app/api/deps.py`):

- `get_current_user` — `HTTPBearer` → decode access token → load `User`
- `get_optional_user` — same but returns `None` if missing/invalid

**Workspace roles** (`backend/app/services/permissions.py`):

| Role | Backend value | Capabilities |
|------|---------------|--------------|
| Lead | `lead` | Stop/reprocess meetings, task extract/rebuild, Hindsight staging/reflect, GitHub connect |
| Member | `member` | Read meetings, work assigned tasks, join attendance |

### 3.5 Data models

All documents inherit `AuditMixin` (`backend/app/models/base.py`): `created_at`, `updated_at`, `created_by`, `deleted_at` (soft delete).

#### User — collection `users`

| Field | Type | Notes |
|-------|------|-------|
| `email` | Indexed, unique | |
| `name` | string | |
| `password_hash` | optional | bcrypt |
| `auth_provider` | enum | `credentials` \| `github` |
| `github_id` | optional | Field exists; OAuth not implemented |
| `avatar`, `skills` | optional | |

#### Workspace — collection `workspaces`

| Field | Type | Notes |
|-------|------|-------|
| `name`, `slug` | string | slug unique |
| `invite_code`, `invite_code_raw` | string | join code |
| `members` | array | `{user_id, role, joined_at, invited_by}` |
| `github_repo`, `github_app_installation_id`, `github_webhook_secret` | optional | Per-workspace GitHub |
| `settings` | object | `require_pr_merge`, `require_ci_pass`, `push_mode_enabled` |

#### Meeting — collection `meetings`

| Field | Type | Notes |
|-------|------|-------|
| `workspace_id` | ObjectId | |
| `title`, `description` | string | |
| `platform` | enum | `google_meet`, `zoom`, `teams`, `jitsi`, `custom` |
| `status` | enum | `scheduled` → `ready` → `live` → `ended` \| `cancelled` |
| `video_link`, `scheduled_at`, `started_at`, `ended_at` | optional | |
| `duration` | int | seconds |
| `transcript_chunks` | array | `{chunk_id, speaker?, text, confidence, timestamp, audio_offset_ms, source}` |
| `summary`, `action_items`, `key_decisions` | post-processing | Groq-generated |
| `attendees` | array | `{user_id?, speaker_label, join_time, leave_time?}` |
| `is_upload`, `original_file_name` | optional | Upload path |

`Meeting.full_transcript()` joins chunk text with newlines.

#### Task — collection `tasks`

| Field | Type | Notes |
|-------|------|-------|
| `workspace_id`, `meeting_id` | ObjectId | |
| `title`, `description` | string | |
| `assignee` | ObjectId? | |
| `status` | enum | `To Do`, `In Progress`, `In Review`, `Done`, `Blockers` |
| `priority` | enum | `low`, `medium`, `high`, `urgent` |
| `task_key` | Indexed, unique | Format `MM-XXXXXXXX` |
| `is_auto_generated` | bool | From meeting extraction |
| `confidence`, `evidence`, `evidence_chunk_id` | AI extraction metadata | |
| `staging_id`, `memory_status` | Hindsight | `pending` \| `retained` \| `rejected` |
| `git_evidence` | object | PR/CI linkage |
| `comments`, `history` | arrays | Audit trail |

**Task key pattern** (`backend/app/utils/helpers.py`):

```python
TASK_KEY_PATTERN = re.compile(r"MM-[A-Z0-9]{8}")
```

#### Other collections

| Model | Collection | Purpose |
|-------|------------|---------|
| `ProjectDocument` | `documents` | Uploaded files + extracted text |
| `CopilotConversation` | `copilotConversations` | Per-user/workspace chat history |
| `GitHubWebhookEvent` | `githubWebhookEvents` | Webhook delivery audit |
| `HindsightStagingAudit` | `hindsight_staging_audit` | Approve/reject audit trail |
| `ReflectLog` | `reflect_logs` | Weekly/manual reflect results |

### 3.6 Meeting lifecycle & artifact pipeline

#### Status transitions

```mermaid
stateDiagram-v2
  [*] --> scheduled: create
  scheduled --> ready: start
  ready --> live: agent connects or first chunk
  live --> ended: stop
  scheduled --> cancelled: cancel
  ready --> cancelled: cancel
```

#### Stop → artifact processing

`MeetingService.stop()` sets status to `ended`, then calls `_schedule_artifact_processing(meeting_id)` which runs `_process_artifacts_sync` in an `asyncio.create_task` (in-process, **not** Celery).

**Concurrency control:** Per-meeting `asyncio.Lock` in `MeetingService._artifact_locks` prevents overlapping runs (e.g. stop + reprocess).

**Pipeline** (`backend/app/workers/tasks/extraction.py` → `_process_meeting_artifacts`):

```mermaid
sequenceDiagram
  participant UI as Frontend
  participant API as MeetingService
  participant Ext as extraction.py
  participant Groq as Groq API
  participant HS as Hindsight
  UI->>API: POST /meetings/id/stop
  API->>API: status=ended
  API->>Ext: asyncio task process artifacts
  Ext->>Groq: summarize_meeting
  Groq-->>Ext: summary JSON
  Ext->>API: save meeting summary fields
  Ext->>HS: retain meeting experiences
  alt include_tasks=True
    Ext->>Groq: extract_tasks
    Ext->>Groq: suggest_status_moves
  end
```

| Step | Function | Groq call | Notes |
|------|----------|-----------|-------|
| 1 | `summarize_meeting` | Yes (`GROQ_SUMMARY_MODEL`) | Saves `summary`, `action_items`, `key_decisions` |
| 2 | `_retain_meeting_experiences` | No | Hindsight retain (errors logged, non-fatal) |
| 3 | `_extract_tasks_for_meeting` | Yes | Epistemic recall context + task extraction |
| 4 | `_move_tasks_for_meeting` | Yes | Suggest Kanban status moves from transcript |

**Reprocess** (`POST /reprocess`): calls `_process_meeting_artifacts(meeting_id, include_tasks=False)` — summary-only, one Groq call, avoids rate limits from duplicate task extraction.

### 3.7 WebSocket protocol

**Endpoint:** `WS /ws/meetings/{meeting_id}?token=<JWT>&role=<subscriber|agent>`

**Auth close codes:**

| Code | Reason |
|------|--------|
| 4001 | Invalid/expired token or user |
| 4003 | Not a workspace member |
| 4004 | Invalid or missing meeting |

**Roles:**

| Role | Client | Behavior on connect |
|------|--------|----------------------|
| `subscriber` | Browser UI | Passive listener |
| `agent` | Desktop daemon | May transition meeting `ready` → `live` |

**Inbound messages (JSON):**

| `type` | Payload | Action |
|--------|---------|--------|
| `agent_connected` | — | Transition to live if ready |
| `transcript_chunk` | `{chunk: {...}}` | Append to MongoDB, broadcast |
| `ping` | — | Reply `pong` |

**Outbound messages:**

| `type` | Payload |
|--------|---------|
| `meeting_status` | `{status: "live"}` |
| `transcript_chunk` | Chunk object (via `chunk_broadcast_payloads`) |
| `transcript` | Legacy text-only format |
| `attendance_update` | Attendee changes |
| `pong` | Keepalive response |

**Manager:** `backend/app/core/websocket_manager.py` — room-based broadcast per `meeting_id`, dead connection cleanup.

### 3.8 Background workers

**Celery app:** `backend/app/workers/celery_app.py`

| Setting | Value |
|---------|-------|
| Broker | `redis://localhost:6379/1` |
| Result backend | `redis://localhost:6379/2` |
| Beat schedule | `weekly-reflect` — Sundays 02:00 UTC |

**Tasks** (`backend/app/workers/tasks/extraction.py`):

| Task name | Trigger | Description |
|-----------|---------|-------------|
| `process_meeting_artifacts` | Celery wrapper | Delegates to `_process_meeting_artifacts` |
| `extract_tasks_pass1` | `POST .../tasks/extract` | Bulk extract from ended meetings |
| `move_tasks_pass2` | Defined | Status moves from latest transcript |
| `weekly_reflect` | Celery beat | Hindsight reflect + Groq belief synthesis |

**Important:** Meeting stop artifact processing runs **in the API process** via `asyncio.create_task`, not Celery `.delay()`. Celery is optional for core meeting flow.

---

## 4. Integrations

### 4.1 Groq LLM

**Client:** `backend/app/integrations/groq.py` — `GroqLLMService`

**Endpoint:** `POST https://api.groq.com/openai/v1/chat/completions`

| Method | Purpose | Model |
|--------|---------|-------|
| `chat_completion` | Low-level API | `GROQ_MODEL` default |
| `summarize_meeting` | Post-meeting summary JSON | `GROQ_SUMMARY_MODEL` |
| `extract_tasks` | Task extraction from transcript | `GROQ_MODEL` |
| `suggest_status_moves` | Kanban status suggestions | `GROQ_MODEL` |
| `copilot_reply` | Workspace copilot chat | `GROQ_MODEL` |
| `synthesize_beliefs` | Weekly reflect belief extraction | `GROQ_MODEL` |

**Error handling:**

- `GroqUnavailableError` — missing API key, HTTP 429 (rate limit), HTTP 503
- Task extraction and status moves catch errors and use fallbacks
- Reprocess returns 200 even if downstream steps fail gracefully

### 4.2 Hindsight memory (L2–L4)

**Package:** `backend/app/hindsight/`

#### Bank identity

```
bank_id = {HINDSIGHT_BANK_PREFIX}-{workspace_id}
# Example: consilium-6a2f831394fb34345c4f39e0
```

API base: `{HINDSIGHT_BASE_URL}/v1/banks/{bank_id}/...`

#### Memory networks

| Network | Purpose |
|---------|---------|
| `world` | External facts, documents |
| `experience` | Meeting-derived experiences |
| `opinion` | Team beliefs (from reflect) |
| `observation` | Reflect observations |

#### Core components

| Module | Responsibility |
|--------|----------------|
| `service.py` | HTTP client: retain, recall, reflect, stage/approve/reject |
| `staging.py` | Redis queue with TTL (`HINDSIGHT_STAGING_TTL`, default 300s) |
| `types.py` | Epistemic weights, provenance, confidence levels |
| `budget.py` | Per-workspace rate limiting |

#### Staging flow (L4 human review)

1. Task extraction stages low-confidence experiences via `stage_experience`
2. High confidence (≥ `HINDSIGHT_AUTO_RETAIN_THRESHOLD`, default 0.9) auto-approved
3. Lead reviews queue on Kanban via `TaskReviewQueue` component
4. Approve → `approve_staged` → Hindsight retain + `task.memory_status = retained`
5. Reject → pop from Redis + `task.memory_status = rejected`
6. Tasks appear on Kanban immediately; staging only gates Hindsight retain

#### Retrieval and ranking

Hindsight `/recall` performs multi-modal retrieval (semantic, lexical, graph, temporal) server-side. Client-side `recall_with_epistemics` applies **epistemic re-ranking** (`confidence × network weight`), not reciprocal rank fusion (RRF). This is intentional layering: fusion happens in Hindsight; Consilium adds trust-aware weighting for context injection.

#### Reflect provenance and dedup

`_run_reflect_for_workspace` (weekly + manual reflect) synthesizes opinions via Groq and retains them with:

- `derived_from` — experience keys (`id`, `memory_id`, or content hash) used as synthesis input
- `reflected_experience_keys` on `ReflectLog` — local dedup so repeat reflect runs skip already-processed experiences

#### Epistemic recall

`recall_with_epistemics` returns weighted context used in:
- Task extraction (`_extract_tasks_for_meeting`)
- Copilot chat (`copilot_service.py`)

### 4.3 GitHub App

**Files:**

- `backend/app/integrations/github_app.py` — HMAC-SHA256 webhook verification
- `backend/app/services/github_service.py` — Connect/disconnect, webhook processing, validation

**Flow:**

1. Lead connects repo via `POST .../github/connect`
2. GitHub sends webhooks to `POST /github/webhook`
3. PR titles/commits scanned for `MM-XXXXXXXX` task keys
4. PR merge + CI status update `task.git_evidence`
5. Workspace settings (`require_pr_merge`, `require_ci_pass`) gate auto-completion

---

## 5. Frontend Implementation

### 5.1 Architecture

| Concern | Implementation |
|---------|----------------|
| Framework | React 19 + TanStack Start 1.x |
| Routing | File-based routes in `frontend/src/routes/` → auto `routeTree.gen.ts` |
| Server state | TanStack React Query 5 |
| Client state | `auth-context.tsx`, `workspace-context.tsx` |
| UI | Tailwind 4 + shadcn/ui (new-york style) |
| DnD | @dnd-kit on Kanban board |

**Providers** (`frontend/src/routes/__root.tsx`): `QueryClientProvider`, auth/workspace contexts, sonner toasts.

### 5.2 API layer

**Client** (`frontend/src/lib/api/client.ts`):

- `API_BASE`: `VITE_API_URL` or dev default `http://127.0.0.1:8000/api`
- JWT in `localStorage`: `consilium.auth.token`, `consilium.auth.refresh`
- `apiFetch()`: Bearer auth, automatic refresh on 401, `ApiError` + `formatApiError()`
- `getWsUrl(meetingId)`: WebSocket URL builder

**Services** (`frontend/src/lib/api/services/`):

| File | Backend domain |
|------|----------------|
| `auth.ts` | `/api/auth/*` |
| `workspaces.ts` | `/api/workspaces/*` |
| `meetings.ts` | Meetings + transcript + reprocess |
| `tasks.ts` | Tasks + extract/rebuild |
| `copilot.ts` | Copilot chat/history/feedback |
| `hindsight.ts` | Staging queue, approve/reject, reflect |
| `analytics.ts`, `github.ts` | Analytics + GitHub |

**Hooks** (`frontend/src/lib/api/hooks/`):

| Hook | Purpose |
|------|---------|
| `useMeetings`, `useMeeting`, `useTranscript` | Meeting queries |
| `useMeetingMutations` | create/start/stop/cancel/reprocess |
| `useMeetingSocket` | Live transcript WebSocket |
| `useMeetingAttendance` | join/leave attendance |
| `useTasks`, `useMoveTask`, `useExtractTasks` | Kanban + tasks |
| `useHindsight` | Staging queue mutations |
| `useAnalytics` | Dashboard/analytics queries |

**Mappers** (`frontend/src/lib/api/mappers.ts`):

- snake_case API ↔ frontend types (`frontend/src/lib/types.ts`)
- Status: `"To Do"` ↔ `todo`
- Role: `lead` ↔ `manager`
- Hindsight: `memory_status`, `staging_id`, `confidence`

### 5.3 Routes

#### Public

| Route file | URL |
|------------|-----|
| `routes/index.tsx` | `/` |
| `routes/auth.tsx` | `/auth` |
| `routes/forgot-password.tsx` | `/forgot-password` |
| `routes/reset-password.tsx` | `/reset-password` |
| `routes/join.workspace.$code.tsx` | `/join/workspace/:code` |
| `routes/profile.tsx` | `/profile` |

#### Authenticated (`routes/business.tsx` guard)

| Route file | URL |
|------------|-----|
| `business.index.tsx` | `/business` — role picker |
| `business.manager.workspaces.index.tsx` | `/business/manager/workspaces` |
| `business.member.workspaces.index.tsx` | `/business/member/workspaces` |

#### Manager workspace (`$workspaceId`)

`dashboard`, `meetings`, `meeting/$meetingId`, `tasks`, `kanban`, `team`, `analytics`, `integrations`, `roadmap`, `risks`, `settings`

#### Member workspace

`dashboard`, `meetings`, `meeting/$meetingId`, `tasks`, `kanban`, `documents`

### 5.4 Key UI flows

#### Authentication

```
/auth → login/register → /business → manager|member picker → /business/{role}/workspaces → workspace pages
```

- Role (`manager`/`member`) stored client-side in `consilium.auth.user` for routing
- Backend uses `lead`/`member` for workspace permissions

#### Live meeting

1. Manager clicks Start → `POST /meetings/{id}/start`
2. Frontend calls `startDesktopAgent()` → daemon `POST /start` with meeting ID + JWT + WS URL
3. `useMeetingSocket` connects as `subscriber`; daemon connects as `agent`
4. Transcript chunks stream via WebSocket; HTTP polling (3s) as fallback
5. Stop → `POST /stop` + `stopDesktopAgent()`; polls summary until populated

#### Kanban + Hindsight

- `KanbanBoard.tsx` — drag-and-drop via @dnd-kit
- `TaskReviewQueue.tsx` on manager Kanban — approve/reject staged memories
- `TaskCard.tsx` — confidence badge, memory review status, GitHub PR/CI

#### Copilot

- `Copilot.tsx` — floating widget on all dashboard pages
- REST-only; shows `hindsight_recalled` badge when memory used
- Meeting detail page also uses copilot for Q&A

### 5.5 WebSocket (frontend)

**Hook:** `frontend/src/lib/api/hooks/useMeetingSocket.ts`

| Message type | Action |
|--------------|--------|
| `transcript_chunk` | Append line, invalidate transcript + meeting queries |
| `transcript` | Legacy text append |
| `meeting_status` | Invalidate meeting query |
| `attendance_update` | Invalidate meeting query |

**Behavior:** Exponential backoff reconnect (max 5 attempts); enabled when meeting is `live` or `ready`.

---

## 6. Desktop Agent

**Purpose:** Capture system audio + microphone locally, transcribe with Whisper, publish chunks to backend WebSocket.

### Module pipeline

```
audio_capture.py → mixer.py → transcriber.py → ws_client.py
                      ↑
                 session.py (orchestrator)
```

| Module | Responsibility |
|--------|----------------|
| `audio_capture.py` | sounddevice loopback + mic; 16 kHz mono, 2s chunks |
| `mixer.py` | Mix/resample streams |
| `transcriber.py` | faster-whisper (CPU, `tiny` default), VAD filter |
| `ws_client.py` | WebSocket to `/ws/meetings/{id}?token=...&role=agent` |
| `session.py` | Orchestrates capture → transcribe → publish |
| `daemon.py` | HTTP control plane on `127.0.0.1:9477` |
| `agent.py` | CLI entry: `python -m desktop` |

### Daemon HTTP API

| Method | Path | Body | Response |
|--------|------|------|----------|
| GET | `/health` | — | `{ok, active, meetingId}` |
| POST | `/start` | `{meetingId, token, wsUrl, whisperModel?}` | `{ok, meetingId, message}` |
| POST | `/stop` | — | `{ok, message}` |

CORS allowed for `localhost:3000` and `localhost:5173`.

### Frontend integration

`frontend/src/lib/desktopAgent.ts`:

- `checkDaemonHealth()` — `GET /health`
- `startDesktopAgent(meetingId, token, wsUrl)` — `POST /start`
- `stopDesktopAgent()` — `POST /stop`

Called from manager meeting page on start/stop.

### Platform audio setup

See `desktop/README.md` for macOS (BlackHole), Windows (VB-CABLE), Linux (PulseAudio monitor) routing.

---

## 7. Configuration Reference

### Backend (`backend/.env`)

| Variable | Default | Purpose |
|----------|---------|---------|
| `APP_NAME` | Consilium API | API title |
| `APP_ENV` | development | Environment label |
| `LOG_LEVEL` | INFO | Logging level |
| `CORS_ORIGINS` | localhost:3000,5173 | Comma-separated origins |
| `MONGODB_URI` | mongodb://localhost:27017/consilium | Mongo connection |
| `MONGODB_DB_NAME` | consilium | Database name |
| `REDIS_URL` | redis://localhost:6379/0 | App Redis (tokens, staging) |
| `JWT_SECRET` | change-me | Access token signing |
| `JWT_REFRESH_SECRET` | change-me-refresh-secret | Refresh token signing |
| `JWT_ACCESS_EXPIRE_MINUTES` | 30 | Access TTL |
| `JWT_REFRESH_EXPIRE_DAYS` | 7 | Refresh TTL |
| `JWT_ALGORITHM` | HS256 | JWT algorithm |
| `GROQ_API_KEY` | (empty) | LLM — optional, graceful degradation |
| `GROQ_MODEL` | qwen/qwen3-32b | Default chat model |
| `GROQ_SUMMARY_MODEL` | openai/gpt-oss-120b | Meeting summaries |
| `HINDSIGHT_API_KEY` | (empty) | Memory API — optional |
| `HINDSIGHT_BASE_URL` | https://api.hindsight.vectorize.io | API base |
| `HINDSIGHT_BANK_PREFIX` | consilium | Bank ID prefix |
| `HINDSIGHT_STAGING_TTL` | 300 | Redis staging TTL (seconds) |
| `HINDSIGHT_AUTO_RETAIN_THRESHOLD` | 0.9 | Auto-promote confidence threshold |
| `GITHUB_APP_ID` | (empty) | GitHub App — optional |
| `GITHUB_APP_PRIVATE_KEY` | (empty) | PEM key |
| `GITHUB_WEBHOOK_SECRET` | (empty) | Webhook HMAC secret |
| `CELERY_BROKER_URL` | redis://localhost:6379/1 | Celery broker |
| `CELERY_RESULT_BACKEND` | redis://localhost:6379/2 | Celery results |

Template: `backend/.env.example`

### Frontend (`frontend/.env`)

| Variable | Default | Purpose |
|----------|---------|---------|
| `VITE_API_URL` | `http://localhost:8000/api` | REST API base |
| `VITE_WS_URL` | `ws://localhost:8000` | WebSocket base |
| `VITE_DAEMON_URL` | `http://127.0.0.1:9477` | Desktop daemon |

Template: `frontend/.env.example`

### Local dev gotcha

Run **only** MongoDB + Redis via Docker Compose. Run the API with local `uvicorn` so `backend/.env` keys are loaded. Do **not** run `docker compose up api` alongside local uvicorn — both bind port 8000 and the container may lack your Groq/Hindsight keys.

Verify: `curl http://127.0.0.1:8000/api/health` → `"groq_configured": true`

---

## 8. Local Development & Deployment

### Prerequisites

- Python 3.11+
- Node.js 20+
- Docker (MongoDB + Redis)
- macOS audio routing (for desktop agent)

### Startup order

```bash
# 1. Infrastructure
cd backend && docker compose up -d mongodb redis

# 2. Backend API
cd backend && source .venv/bin/activate
cp .env.example .env   # set GROQ_API_KEY, HINDSIGHT_API_KEY
PYTHONPATH=. uvicorn app.main:app --reload --port 8000

# 3. Frontend
cd frontend && npm install && npm run dev

# 4. Desktop daemon (optional, for live audio)
python -m desktop.daemon
```

### Docker Compose services

| Service | Image | Port | Command |
|---------|-------|------|---------|
| `mongodb` | mongo:7 | 27017 | — |
| `redis` | redis:7-alpine | 6379 | — |
| `api` | build `.` | 8000 | uvicorn (avoid in local dev) |
| `worker` | build `.` | — | celery worker |
| `beat` | build `.` | — | celery beat |

### Production deployment

No CI/CD or production deploy manifests in the repository today. Tests are run manually.

---

## 9. Testing

### Backend (pytest)

**Location:** `backend/tests/`

| File | Coverage |
|------|----------|
| `conftest.py` | mongomock_motor, fakeredis, httpx AsyncClient fixtures |
| `unit/test_auth.py` | Register, login |
| `unit/test_workspaces.py` | Create, join, invite |
| `unit/test_meetings.py` | Lifecycle, transcript, artifacts |
| `unit/test_tasks.py` | Create, move, comments |
| `unit/test_analytics_copilot.py` | Dashboard, copilot |
| `unit/test_github.py` | Webhook handling |
| `unit/test_hindsight.py` | Staging, epistemics, approve flow |
| `integration/test_integration_flows.py` | Register → workspace → meeting → copilot |

**Run:**

```bash
cd backend && source .venv/bin/activate
PYTHONPATH=. pytest tests/unit/ -v
```

**Config:** `backend/pyproject.toml` — `asyncio_mode = "auto"`, `testpaths = ["tests"]`

### Frontend (vitest)

| File | Coverage |
|------|----------|
| `frontend/src/lib/api/mappers.test.ts` | API ↔ UI type mapping |

**Run:** `cd frontend && npm test`

### Desktop

No automated tests in `desktop/`.

---

## 10. Error Handling & Degradation

| Failure | Behavior |
|---------|----------|
| **Groq key missing** | Fallback summary text; heuristic task extraction from transcript |
| **Groq 429/503** | `GroqUnavailableError`; task moves skipped; reprocess summary-only avoids duplicate calls |
| **Hindsight 404/unavailable** | Logged; pipeline continues without memory context |
| **Desktop daemon offline** | UI warning toast; meeting still works via manual upload or no live transcript |
| **WebSocket disconnect** | Client reconnect with backoff; server does not mark attendance left on WS drop |
| **Redis unavailable** | Refresh token revocation may fail; staging may be unavailable |
| **Celery not running** | Meeting summaries still work (in-process); bulk extract and weekly reflect require worker |

---

## 11. Known Gaps & Technical Debt

| Item | Status |
|------|--------|
| Speaker diarization (Pyannote) | Deferred — unified transcript, no speaker labels |
| GitHub OAuth login | `github_id` field exists; no auth routes |
| Email invite delivery | API returns code only |
| Audio file STT on upload | Upload decodes as UTF-8 text lines |
| Password reset API | UI stub only |
| Slack integration | UI stub only |
| Hindsight bank auto-creation | Bank may 404 until created on Vectorize side |
| Frontend role routing | `manager`/`member` partially client-side vs backend `lead`/`member` |
| CI/CD | No GitHub Actions or deploy config |
| Repository layer | Services use Beanie directly |

---

## 12. File Index

### Backend — core

| Subsystem | Primary files |
|-----------|---------------|
| App entry | `backend/app/main.py` |
| Config | `backend/app/core/config.py` |
| Database | `backend/app/core/database.py` |
| Security | `backend/app/core/security.py` |
| Redis | `backend/app/core/redis.py` |
| WebSocket manager | `backend/app/core/websocket_manager.py` |
| Auth deps | `backend/app/api/deps.py` |

### Backend — API routers

| Domain | File |
|--------|------|
| Health | `backend/app/api/health/router.py` |
| Auth | `backend/app/api/auth/router.py` |
| Workspaces | `backend/app/api/workspaces/router.py` |
| Meetings | `backend/app/api/meetings/router.py` |
| Tasks | `backend/app/api/tasks/router.py` |
| GitHub | `backend/app/api/github/router.py` |
| Copilot | `backend/app/api/copilot/router.py` |
| Documents | `backend/app/api/documents/router.py` |
| Analytics | `backend/app/api/analytics/router.py` |
| Hindsight | `backend/app/api/hindsight/router.py` |

### Backend — services

| Service | File |
|---------|------|
| Auth | `backend/app/services/auth_service.py` |
| Workspace | `backend/app/services/workspace_service.py` |
| Meeting | `backend/app/services/meeting_service.py` |
| Task | `backend/app/services/task_service.py` |
| GitHub | `backend/app/services/github_service.py` |
| Copilot | `backend/app/services/copilot_service.py` |
| Document | `backend/app/services/document_service.py` |
| Analytics | `backend/app/services/analytics_service.py` |
| Permissions | `backend/app/services/permissions.py` |

### Backend — models

| Model | File |
|-------|------|
| Base mixin | `backend/app/models/base.py` |
| User | `backend/app/models/user.py` |
| Workspace | `backend/app/models/workspace.py` |
| Meeting | `backend/app/models/meeting.py` |
| Task | `backend/app/models/task.py` |
| Document | `backend/app/models/document.py` |
| Copilot | `backend/app/models/copilot_conversation.py` |
| GitHub webhook | `backend/app/models/github_webhook_event.py` |
| Hindsight audit | `backend/app/models/hindsight_staging_audit.py` |

### Backend — integrations & workers

| Subsystem | File |
|-----------|------|
| Groq LLM | `backend/app/integrations/groq.py` |
| GitHub App | `backend/app/integrations/github_app.py` |
| Hindsight service | `backend/app/hindsight/service.py` |
| Hindsight staging | `backend/app/hindsight/staging.py` |
| Hindsight types | `backend/app/hindsight/types.py` |
| Extraction tasks | `backend/app/workers/tasks/extraction.py` |
| Celery app | `backend/app/workers/celery_app.py` |
| Helpers | `backend/app/utils/helpers.py` |

### Frontend

| Subsystem | File |
|-----------|------|
| API client | `frontend/src/lib/api/client.ts` |
| Mappers | `frontend/src/lib/api/mappers.ts` |
| Auth context | `frontend/src/lib/auth-context.tsx` |
| Workspace context | `frontend/src/lib/workspace-context.tsx` |
| Desktop agent client | `frontend/src/lib/desktopAgent.ts` |
| Meeting socket hook | `frontend/src/lib/api/hooks/useMeetingSocket.ts` |
| Manager meeting page | `frontend/src/routes/business.manager.workspaces.$workspaceId.meeting.$meetingId.tsx` |
| Kanban | `frontend/src/components/kanban/KanbanBoard.tsx` |
| Hindsight review | `frontend/src/components/validation/TaskReviewQueue.tsx` |
| Copilot widget | `frontend/src/components/layout/Copilot.tsx` |
| Task card | `frontend/src/components/TaskCard.tsx` |

### Desktop

| Module | File |
|--------|------|
| Daemon | `desktop/daemon.py` |
| Session | `desktop/session.py` |
| Audio capture | `desktop/audio_capture.py` |
| Mixer | `desktop/mixer.py` |
| Transcriber | `desktop/transcriber.py` |
| WebSocket client | `desktop/ws_client.py` |
| CLI agent | `desktop/agent.py` |

### Infrastructure & docs

| Item | File |
|------|------|
| Docker Compose | `backend/docker-compose.yml` |
| Dockerfile | `backend/Dockerfile` |
| Product PRD | `docs/PRD.md` |
| Quick start | `README.md` |
| Desktop setup | `desktop/README.md` |

---

*For product personas, user journeys, and feature status, see [PRD.md](PRD.md).*
