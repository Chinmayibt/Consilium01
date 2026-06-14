# Consilium (ai-mind-works) — Product Requirements Document

**Version:** 1.0 (as implemented)  
**Last updated:** June 2025  
**Repository:** Monorepo — `frontend/`, `backend/`, `desktop/`

---

## 1. Executive Summary

**Consilium** is an AI-powered project intelligence platform that connects **live meetings**, **automatic task extraction**, **Kanban execution**, and **team analytics** in one workspace. The core loop is:

> Run a meeting → capture transcript in real time → end meeting → AI generates summary, action items, and tasks → team tracks work on Kanban → GitHub validates completion.

The product targets two personas: **Managers** (project leads who run meetings and oversee delivery) and **Members** (individual contributors who execute tasks).

---

## 2. Problem Statement

Engineering teams lose context between meetings, task trackers, and code review. Manual note-taking is incomplete; action items are forgotten; task boards drift from what was actually agreed in meetings.

**Consilium solves this by:**
- Capturing meeting audio locally and transcribing in real time (platform-agnostic)
- Persisting transcript chunks and broadcasting them live to the UI
- Generating post-meeting summaries, decisions, and action items via LLM
- Auto-creating Kanban tasks linked to the meeting
- Optionally linking tasks to GitHub PRs/commits via `MM-XXXXXXXX` keys
- Providing workspace-scoped AI Copilot with long-term memory (Hindsight)

---

## 3. Goals & Non-Goals

### Goals (implemented)

| Goal | Status |
|------|--------|
| User auth (register, login, JWT session) | Done |
| Multi-tenant workspaces with invite codes | Done |
| Full meeting lifecycle (schedule → live → end) | Done |
| Live transcript in browser via WebSocket | Done |
| Desktop audio agent (daemon + CLI) | Done |
| Post-meeting AI summary + task extraction | Done |
| Kanban board with drag-and-drop | Done |
| Manager dashboard, analytics, roadmap, risks | Done |
| GitHub webhook → task completion | Done |
| Workspace Copilot + meeting Q&A | Done |
| Document upload with memory retention | Done |

### Non-Goals / Deferred

| Item | Status |
|------|--------|
| Speaker diarization (Pyannote) | Deferred — unified transcript, no speaker labels |
| GitHub OAuth login | Model field exists; no auth routes |
| Email invite delivery | Returns code only |
| Audio file STT on upload | Upload treats file as UTF-8 text lines |
| Slack integration | UI stub only |
| Password reset API | UI stub only |
| Celery required for summaries | **Not required** — runs in API process on stop |

---

## 4. User Personas & Roles

### Manager (Lead)

- Creates and deletes workspaces
- Schedules, starts, stops, and cancels meetings
- Triggers desktop transcription agent
- Views analytics, roadmap, risks, integrations, settings
- Extracts/rebuilds tasks from meetings
- Connects GitHub to workspace

### Member

- Joins workspaces via invite code
- Views meetings, transcript, summary, attendance
- Works tasks and Kanban (assigned tasks on list view)
- Uses workspace Copilot
- Browses and downloads workspace documents

### Backend RBAC

| Permission | Lead | Member |
|------------|------|--------|
| Create/update/delete meetings | Yes | No |
| Start/stop meetings | Yes | No |
| View meetings & transcript | Yes | Yes |
| List all workspace tasks | Yes | Assigned only |
| Analytics / roadmap / risks | Yes | Risks + scoped dashboard |
| Workspace settings / GitHub | Yes | No |
| Copilot | Yes | Yes |

**Note:** Frontend role (`manager` vs `member`) is chosen at signup and stored in `localStorage`; routing uses client-side path prefixes. Backend enforces permissions per workspace membership.

---

## 5. Core User Flows

### 5.1 Onboarding

```mermaid
flowchart LR
    A[Landing /] --> B[Register /auth]
    B --> C[Choose role]
    C --> D[Create or join workspace]
    D --> E[Manager or Member dashboard]
```

1. User registers with email, password, name, optional avatar/skills
2. Selects manager or member role
3. Manager creates workspace; member joins via invite code (`/join/workspace/:code`)
4. Lands on role-specific workspace list

### 5.2 Meeting Lifecycle (primary product loop)

```mermaid
stateDiagram-v2
    [*] --> scheduled: Create meeting
    scheduled --> ready: Manager clicks Start
    ready --> live: Desktop agent connects OR first transcript chunk
    live --> ended: Manager clicks Stop
    scheduled --> cancelled: Manager cancels
    ended --> [*]: AI artifact processing
```

**Manager flow:**

1. **Create** — Instant or scheduled meeting; platform: Jitsi (auto-link), Google Meet, Zoom, Teams, or Custom
2. **Start** — Meeting → `ready`; opens video link; calls local daemon `POST /start` with meeting ID + JWT
3. **Live** — Daemon captures audio → Whisper transcribes 2s chunks → WebSocket publishes to backend → UI shows unified transcript
4. **Attendance** — Workspace members on the meeting page are marked present (join on page load; not video guests)
5. **Stop** — Meeting → `ended`; daemon stopped; background processing generates summary, action items, decisions, tasks
6. **Review** — Summary, Action items, Decisions, and linked tasks on meeting page; tasks appear on Kanban

### 5.3 Post-Meeting AI Processing

Triggered automatically when a meeting stops (or file is uploaded):

1. Join all transcript chunk text (`full_transcript()`)
2. **Summarize** via Groq (or fallback from transcript lines if Groq unavailable)
3. **Extract tasks** via Groq with Hindsight context recall (or fallback from action items / transcript)
4. **Suggest status moves** for existing meeting tasks (Groq + transcript evidence validation)
5. **Retain** high-confidence extractions in Hindsight experience network

Processing runs **in-process** via `asyncio.create_task` — no Celery worker required for this path.

### 5.4 Task & Kanban Flow

1. Tasks created manually or auto-generated from meetings (`is_auto_generated`, `meeting_id`, `confidence`, `evidence`)
2. Each task has unique key `MM-XXXXXXXX` for GitHub linking
3. Manager/member drag tasks across columns: To Do → In Progress → In Review → Done / Blockers
4. **Extract from meetings** button triggers Celery job for all ended meetings in workspace (optional path)
5. GitHub PR merge with task key in title/body → task auto-moves to Done with `git_evidence`

### 5.5 Copilot Flow

- Floating chat on all workspace pages
- Optional `meeting_id` scopes context to that meeting's transcript, summary, decisions
- Recalls Hindsight memory (`world`, `experience`, `opinion`)
- Thumbs up/down feedback stored as opinion in Hindsight

---

## 6. Feature Specification by Layer

### 6.1 Frontend (`frontend/`)

**Stack:** TanStack Start, TanStack Router, React 19, TanStack Query, Tailwind CSS 4, shadcn/ui, Recharts, @dnd-kit

#### Public routes

| Route | Features |
|-------|----------|
| `/` | Marketing landing — features, pricing, FAQ, integrations |
| `/auth` | Sign in / sign up, role picker |
| `/forgot-password`, `/reset-password` | UI only (no API) |
| `/join/workspace/:code` | Auto-join workspace |

#### Manager workspace routes (`/business/manager/workspaces/:id/...`)

| Route | Features |
|-------|----------|
| `dashboard` | Live meeting banner, task stats, upcoming/recent meetings, team score |
| `meetings` | List + New Meeting dialog |
| `meeting/:meetingId` | Start/stop/cancel, live transcript, summary, actions, decisions, attendance, Q&A |
| `tasks` | Filterable task list |
| `kanban` | Drag-and-drop board, extract from meetings |
| `team` | Member cards, completion stats |
| `analytics` | Task distribution, burndown/velocity charts |
| `roadmap` | Phase timeline from task statuses |
| `risks` | Blocker tasks as risk cards |
| `integrations` | GitHub connect/disconnect; Slack stub |
| `settings` | Rename, invite code, GitHub repo, delete |

#### Member workspace routes

| Route | Features |
|-------|----------|
| `dashboard` | My tasks, overdue, upcoming meetings |
| `meetings`, `meeting/:meetingId` | View-only (no start/stop) |
| `tasks`, `kanban` | Execution views |
| `documents` | Search, list, download |

#### Meeting UI details (recent)

- **Unified transcript** — single continuous text block (no speaker avatars/labels)
- **Desktop agent** — auto-start on Start meeting; warning toast if daemon offline
- **Polling** — 3s refetch while live; polls for summary after end until populated
- **WebSocket** — `useMeetingSocket` with reconnect backoff

#### Key frontend files

| Area | Path |
|------|------|
| API client | `src/lib/api/client.ts` |
| Desktop daemon client | `src/lib/desktopAgent.ts` |
| Meeting hooks | `src/lib/api/hooks/useMeetings.ts`, `useMeetingSocket.ts`, `useMeetingMutations.ts` |
| Manager meeting page | `src/routes/business.manager.workspaces.$workspaceId.meeting.$meetingId.tsx` |
| Kanban | `src/components/kanban/KanbanBoard.tsx` |
| Copilot | `src/components/layout/Copilot.tsx` |

---

### 6.2 Backend (`backend/`)

**Stack:** FastAPI, Beanie/MongoDB, Redis, Celery (optional), GridFS

#### Authentication (`/api/auth`)

| Endpoint | Description |
|----------|-------------|
| `POST /register` | Email/password registration |
| `POST /login` | Login → access + refresh tokens |
| `POST /logout` | Revoke refresh token (Redis) |
| `POST /refresh` | Token rotation |
| `GET /me` | Current user |

#### Workspaces (`/api/workspaces`)

| Endpoint | Description |
|----------|-------------|
| `POST /` | Create workspace (creator = Lead) |
| `GET /` | List user's workspaces |
| `GET /{id}` | Detail + members + meeting count |
| `PUT /{id}` | Update name, GitHub, settings |
| `DELETE /{id}` | Soft delete |
| `POST /join` | Join via invite code |
| `POST /{id}/invite` | Get invite code |
| `POST /{id}/regenerate-code` | Rotate invite code |

**Workspace settings:** `require_pr_merge`, `require_ci_pass`, `push_mode_enabled`

#### Meetings (`/api/meetings`, `/api/workspaces/{id}/meetings`)

| Endpoint | Description |
|----------|-------------|
| `POST /workspaces/{id}/meetings` | Create (optional Jitsi link) |
| `GET /workspaces/{id}/meetings` | List |
| `GET/PUT/DELETE /meetings/{id}` | CRUD |
| `POST /meetings/{id}/start` | `scheduled` → `ready` |
| `POST /meetings/{id}/stop` | → `ended` + artifact processing |
| `POST /meetings/{id}/cancel` | → `cancelled` |
| `POST /meetings/{id}/attendance/join\|leave` | Attendance tracking |
| `POST /meetings/{id}/upload` | Upload text file → ended + processing |
| `GET /meetings/{id}/transcript` | Paginated chunks (`page_size` up to 200) |
| `GET /meetings/{id}/summary` | Summary, action items, key decisions |

**Meeting model fields:** `transcript_chunks[]`, `summary`, `action_items`, `key_decisions`, `attendees[]`, `platform`, `video_link`, `duration`

#### WebSocket (`WS /ws/meetings/{meeting_id}`)

| Param | Values |
|-------|--------|
| `token` | JWT access token |
| `role` | `subscriber` (UI) or `agent` (desktop) |

**Inbound:** `agent_connected`, `transcript_chunk`, `ping`  
**Outbound:** `meeting_status`, `transcript_chunk`, `transcript` (text only), `attendance_update`, `pong`

**Behavior:**
- Agent connect or first chunk transitions `ready` → `live`
- Transcript chunks appended to MongoDB and broadcast
- WS disconnect does **not** mark attendance as left (fixed)

#### Tasks (`/api/tasks`, `/api/workspaces/{id}/tasks`)

| Endpoint | Description |
|----------|-------------|
| `GET /workspaces/{id}/tasks` | List (members: assigned only) |
| `POST /workspaces/{id}/tasks` | Manual create |
| `GET/PUT/DELETE /tasks/{id}` | CRUD |
| `POST /tasks/{id}/move` | Status change + history |
| `POST /tasks/{id}/comments` | Add comment |
| `POST /workspaces/{id}/tasks/extract` | Celery: extract from ended meetings |
| `POST /workspaces/{id}/tasks/rebuild` | Delete auto tasks + re-extract |

**Statuses:** To Do, In Progress, In Review, Done, Blockers

#### Analytics (`/api/workspaces/{id}/...`)

| Endpoint | Description |
|----------|-------------|
| `GET /dashboard` | Stats, live/upcoming meetings, team score |
| `GET /analytics` | Velocity, burndown, assignee breakdown |
| `GET /roadmap` | 4-phase roadmap from tasks |
| `GET /risks` | Blocker tasks as risks |

#### Copilot (`/api/workspaces/{id}/copilot/...`)

| Endpoint | Description |
|----------|-------------|
| `POST /chat` | Chat with optional `meeting_id` |
| `POST /copilot/feedback` | Up/down feedback |
| `GET /history` | Conversation history |

#### Documents (`/api/workspaces/{id}/documents`)

| Endpoint | Description |
|----------|-------------|
| `POST /` | Upload to GridFS; text extraction; Hindsight retain |
| `GET /` | List |
| `GET /documents/{id}` | Download |
| `DELETE /documents/{id}` | Soft delete (lead) |

#### GitHub (`/api/workspaces/{id}/github/...`, `/github/webhook`)

| Endpoint | Description |
|----------|-------------|
| `POST /connect` | Store installation ID + repo |
| `DELETE /disconnect` | Clear config |
| `GET /status` | Connection status |
| `POST /github/webhook` | PR merge + CI check_run events |
| `GET /validate/{task_id}` | Compare meeting claim vs Git evidence |

#### Data models (MongoDB)

| Collection | Document |
|------------|----------|
| `users` | User |
| `workspaces` | Workspace |
| `meetings` | Meeting |
| `tasks` | Task |
| `documents` | ProjectDocument |
| `copilotConversations` | CopilotConversation |
| `githubWebhookEvents` | GitHubWebhookEvent |

#### Key backend files

| Area | Path |
|------|------|
| App entry | `app/main.py` |
| Meeting service | `app/services/meeting_service.py` |
| Artifact processing | `app/workers/tasks/extraction.py` |
| Groq LLM | `app/integrations/groq.py` |
| Hindsight memory | `app/hindsight/service.py` |
| WebSocket manager | `app/core/websocket_manager.py` |

---

### 6.3 Desktop Agent (`desktop/`)

**Purpose:** Capture system audio + microphone locally, transcribe with faster-whisper, stream chunks to backend WebSocket. Works with any video platform.

#### Entry points

| Command | Use |
|---------|-----|
| `python -m desktop.daemon` | HTTP server on `127.0.0.1:9477` (recommended) |
| `python -m desktop.agent --meeting-id=... --token=...` | CLI fallback |

#### Daemon HTTP API

| Method | Path | Body | Response |
|--------|------|------|----------|
| `GET` | `/health` | — | `{ ok, active, meetingId }` |
| `POST` | `/start` | `{ meetingId, token, wsUrl?, whisperModel? }` | `{ ok, ... }` |
| `POST` | `/stop` | — | `{ ok, ... }` |

#### Pipeline

```
System audio + mic → 16 kHz mono (2s chunks) → faster-whisper (tiny, CPU) → WebSocket transcript_chunk → Backend → UI
```

#### Components

| File | Role |
|------|------|
| `daemon.py` | HTTP control plane, single session |
| `session.py` | Orchestrates capture + transcribe + publish |
| `audio_capture.py` | sounddevice loopback + mic |
| `transcriber.py` | faster-whisper STT |
| `ws_client.py` | Backend WebSocket with reconnect |
| `mixer.py` | Mix system + mic audio |

#### OS requirements

- **macOS:** BlackHole + Multi-Output Device (see `desktop/README.md`)
- **Windows:** VB-CABLE
- **Linux:** PipeWire/Pulse monitor source

#### Limitations

- English only; CPU/int8; no speaker labels
- One active meeting per daemon instance
- Frontend does not pass `whisperModel` or pre-check `/health`

---

## 7. Integrations

| Integration | Implementation | Config |
|-------------|----------------|--------|
| **Groq** | Summaries, task extraction, copilot, status moves | `GROQ_API_KEY`, `GROQ_MODEL`, `GROQ_SUMMARY_MODEL` |
| **Hindsight** | Memory banks per workspace; recall for copilot/extraction | `HINDSIGHT_API_KEY`, `HINDSIGHT_BASE_URL` |
| **GitHub** | Webhook PR merge + CI → task updates | `GITHUB_WEBHOOK_SECRET`, workspace connect |
| **Jitsi** | Auto-generated meeting links | `meet.jit.si/consilium-{slug}` |
| **Redis** | JWT refresh store, Celery broker, Hindsight budget | `REDIS_URL` |
| **MongoDB** | Primary datastore + GridFS | `MONGODB_URI` |

**Graceful degradation:** Without Groq key, summaries and tasks use transcript-based fallbacks. Without Hindsight, recall steps are skipped.

---

## 8. Technical Architecture

```mermaid
flowchart TB
    subgraph Client
        Browser[React Frontend :3000]
        Daemon[Desktop Daemon :9477]
    end

    subgraph API[Backend :8000]
        FastAPI[FastAPI + WebSocket]
        Services[Services Layer]
        Workers[Celery Workers optional]
    end

    subgraph Data
        Mongo[(MongoDB)]
        Redis[(Redis)]
    end

    subgraph External
        Groq[Groq API]
        Hindsight[Hindsight Vectorize]
        GitHub[GitHub Webhooks]
    end

    Browser -->|REST JWT| FastAPI
    Browser -->|WS subscriber| FastAPI
    Daemon -->|WS agent| FastAPI
    Browser -->|POST /start| Daemon
    FastAPI --> Services
    Services --> Mongo
    Services --> Redis
    Services --> Groq
    Services --> Hindsight
    GitHub --> FastAPI
    Workers --> Mongo
    Workers --> Groq
```

---

## 9. Environment Variables

See `backend/.env.example` for full list. Critical vars:

| Variable | Required | Purpose |
|----------|----------|---------|
| `MONGODB_URI` | Yes | Database |
| `REDIS_URL` | Yes | Sessions, optional Celery |
| `JWT_SECRET` | Yes | Auth |
| `GROQ_API_KEY` | Optional | AI features (fallbacks without) |
| `HINDSIGHT_API_KEY` | Optional | Long-term memory |
| `GITHUB_WEBHOOK_SECRET` | Optional | Webhook verification |

Frontend (`frontend/.env` or Vite):

| Variable | Default |
|----------|---------|
| `VITE_API_URL` | `http://localhost:8000/api` |
| `VITE_WS_URL` | `ws://localhost:8000` |
| `VITE_DAEMON_URL` | `http://127.0.0.1:9477` |

---

## 10. Local Development

```bash
# 1. Infrastructure
cd backend && docker compose up -d mongodb redis

# 2. Backend
cd backend && cp .env.example .env
source .venv/bin/activate
PYTHONPATH=. uvicorn app.main:app --reload --port 8000

# 3. Frontend
cd frontend && npm install && npm run dev

# 4. Desktop daemon (repo root)
python -m desktop.daemon
```

**Verify:** Start meeting → speak → stop → summary and tasks within ~10s (manager meeting page).

**Tests:**

```bash
cd backend && source .venv/bin/activate
PYTHONPATH=. pytest tests/unit/ -v
```

---

## 11. Test Coverage (Backend)

| Suite | Covers |
|-------|--------|
| `test_auth.py` | Register, login, refresh |
| `test_workspaces.py` | Create, join, invite |
| `test_meetings.py` | Lifecycle, attendance, transcript append, artifact processing |
| `test_tasks.py` | Create, move, comments |
| `test_analytics_copilot.py` | Dashboard, copilot |
| `test_github.py` | Webhook handling |
| `test_hindsight.py` | Memory service |
| `test_integration_flows.py` | End-to-end flows |

---

## 12. Known Gaps & Backlog

### High priority

| Gap | Notes |
|-----|-------|
| Regenerate summary for ended meetings | No re-trigger API if processing failed or transcript added later |
| Member meeting page summary polling | Manager page polls; member page does not |
| Empty transcript on stop | No user-visible message when 0 chunks |
| Daemon health pre-flight | `checkDaemonHealth` exported but unused in Start flow |

### Medium priority

| Gap | Notes |
|-----|-------|
| Password reset API | UI exists |
| Profile sync to backend | Local storage only |
| Kanban "New task" button | No create handler |
| Recording upload on dashboard | Button without handler |
| Global search (TopBar) | Non-functional |
| Slack integration | UI stub |
| GitHub OAuth / App API calls | Connect stores IDs only |

### Low priority

| Gap | Notes |
|-----|-------|
| Speaker diarization | Explicitly deferred |
| `move_tasks_pass2` REST trigger | Celery task exists, no API |
| Email invite delivery | Code returned only |
| Repository layer | Services query Beanie directly |

---

## 13. Success Metrics (Suggested)

For production tracking (not yet instrumented in code):

| Metric | Definition |
|--------|------------|
| Meeting completion rate | Ended meetings / started meetings |
| Transcript capture rate | Meetings with `transcript_count > 0` |
| AI artifact success | Ended meetings with non-null `summary` within 30s |
| Task extraction yield | Auto tasks created per ended meeting |
| Time to first transcript | Seconds from Start to first chunk in UI |
| Kanban throughput | Tasks moved to Done per week |

---

## 14. Document Index

| Document | Path |
|----------|------|
| This PRD | `docs/PRD.md` |
| Quick start | `README.md` |
| Desktop audio setup | `desktop/README.md` |
| API env template | `backend/.env.example` |
| Docker services | `backend/docker-compose.yml` |

---

## 15. Revision History

| Date | Change |
|------|--------|
| Jun 2025 | Initial PRD — documents full implemented state including meeting lifecycle, unified transcript, in-process artifact processing, desktop daemon integration |
