# Introduction

A full-stack platform for AI agents running in isolated Docker containers. Administrators define **agents** (a container configuration plus the resources the agent works with); each conversation with an agent spins up a dedicated [OpenCode](https://opencode.ai) container. Repositories (Bitbucket, GitHub) are the first kind of resource an agent can use, and they are optional.

## Overview

ReArch provides a familiar chat interface where users pick an agent and start a conversation. The backend orchestrates Docker containers running OpenCode sessions, streams responses in real time via Socket.IO, and integrates with Bitbucket and GitHub when an agent is bound to a repository.

**Key capabilities:**

- Per-conversation Docker containers running OpenCode sessions
- Agents with optional Bitbucket / GitHub repositories as resources (more resource kinds to come)
- Background job processing with BullMQ and Redis
- Flexible authentication: local email/password, OpenID Connect, or Keycloak

## Screenshots

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>Describe a task and watch the agent work</strong><br />
      <a href="docs/screenshots/conversation-light.png"><img src="docs/screenshots/conversation-light.png" alt="Describe a task and watch the agent work" /></a><br />
      <sub><a href="docs/screenshots/conversation-dark.png">Dark version</a></sub>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>The agent's summary of what it changed</strong><br />
      <a href="docs/screenshots/conversation-result-light.png"><img src="docs/screenshots/conversation-result-light.png" alt="The agent's summary of what it changed" /></a><br />
      <sub><a href="docs/screenshots/conversation-result-dark.png">Dark version</a></sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>Chat, live app preview and the repository files</strong><br />
      <a href="docs/screenshots/conversation-preview-light.png"><img src="docs/screenshots/conversation-preview-light.png" alt="Chat, live app preview and the repository files" /></a><br />
      <sub><a href="docs/screenshots/conversation-preview-dark.png">Dark version</a></sub>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>Review the diff, file by file</strong><br />
      <a href="docs/screenshots/review-diff-light.png"><img src="docs/screenshots/review-diff-light.png" alt="Review the diff, file by file" /></a><br />
      <sub><a href="docs/screenshots/review-diff-dark.png">Dark version</a></sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>Commit, pick a reviewer and send for review</strong><br />
      <a href="docs/screenshots/conclude-change-light.png"><img src="docs/screenshots/conclude-change-light.png" alt="Commit, pick a reviewer and send for review" /></a><br />
      <sub><a href="docs/screenshots/conclude-change-dark.png">Dark version</a></sub>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>The pull request is opened for you</strong><br />
      <a href="docs/screenshots/pull-request-created-light.png"><img src="docs/screenshots/pull-request-created-light.png" alt="The pull request is opened for you" /></a><br />
      <sub><a href="docs/screenshots/pull-request-created-dark.png">Dark version</a></sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>Pick an agent to start a conversation</strong><br />
      <a href="docs/screenshots/agent-picker-light.png"><img src="docs/screenshots/agent-picker-light.png" alt="Pick an agent to start a conversation" /></a><br />
      <sub><a href="docs/screenshots/agent-picker-dark.png">Dark version</a></sub>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>Agents</strong><br />
      <a href="docs/screenshots/agents-light.png"><img src="docs/screenshots/agents-light.png" alt="Agents" /></a><br />
      <sub><a href="docs/screenshots/agents-dark.png">Dark version</a></sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>Configure an agent</strong><br />
      <a href="docs/screenshots/agent-editor-light.png"><img src="docs/screenshots/agent-editor-light.png" alt="Configure an agent" /></a><br />
      <sub><a href="docs/screenshots/agent-editor-dark.png">Dark version</a></sub>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>Repositories from GitHub and Bitbucket</strong><br />
      <a href="docs/screenshots/repositories-light.png"><img src="docs/screenshots/repositories-light.png" alt="Repositories from GitHub and Bitbucket" /></a><br />
      <sub><a href="docs/screenshots/repositories-dark.png">Dark version</a></sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>LLM providers and models</strong><br />
      <a href="docs/screenshots/llm-providers-light.png"><img src="docs/screenshots/llm-providers-light.png" alt="LLM providers and models" /></a><br />
      <sub><a href="docs/screenshots/llm-providers-dark.png">Dark version</a></sub>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>Add MCP servers from the gallery</strong><br />
      <a href="docs/screenshots/mcp-gallery-light.png"><img src="docs/screenshots/mcp-gallery-light.png" alt="Add MCP servers from the gallery" /></a><br />
      <sub><a href="docs/screenshots/mcp-gallery-dark.png">Dark version</a></sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>Skills</strong><br />
      <a href="docs/screenshots/skills-light.png"><img src="docs/screenshots/skills-light.png" alt="Skills" /></a><br />
      <sub><a href="docs/screenshots/skills-dark.png">Dark version</a></sub>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>Usage and cost</strong><br />
      <a href="docs/screenshots/usage-light.png"><img src="docs/screenshots/usage-light.png" alt="Usage and cost" /></a><br />
      <sub><a href="docs/screenshots/usage-dark.png">Dark version</a></sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>Users and roles</strong><br />
      <a href="docs/screenshots/users-light.png"><img src="docs/screenshots/users-light.png" alt="Users and roles" /></a><br />
      <sub><a href="docs/screenshots/users-dark.png">Dark version</a></sub>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>Preferences: light, dark or auto</strong><br />
      <a href="docs/screenshots/preferences-light.png"><img src="docs/screenshots/preferences-light.png" alt="Preferences: light, dark or auto" /></a><br />
      <sub><a href="docs/screenshots/preferences-dark.png">Dark version</a></sub>
    </td>
  </tr>
</table>

## Quick start (no setup)

If you just want to try ReArch on your machine, you can launch the full stack with a single command — no cloning, no env files, no auth setup:

```bash
npx rearch-cli
```

Then open [http://localhost:3000](http://localhost:3000). Authentication is forced to `AUTH_MODE=NONE`, so you land directly into the app as a guest user.

Requirements: Docker must be installed and running.

Other commands:

```bash
npx rearch-cli stop                  # stop and remove containers
npx rearch-cli status                # show container status
npx rearch-cli logs [service]        # tail logs (frontend, backend, mcp-proxy, mongodb, redis)
npx rearch-cli --port 4000           # custom frontend port (default 3000)
npx rearch-cli --api-port 5555       # custom API port (default 5050)
npx rearch-cli --no-pull             # don't pull the latest images
npx rearch-cli --dev                 # use the 'dev' image tag (latest main build)
npx rearch-cli --image-tag sha-abc1  # pin to a specific image tag
```

Persistent state (Mongo data, Redis AOF, generated secrets) lives under `~/.rearch/`. Delete that directory for a clean slate.

See [`packages/cli/README.md`](./packages/cli/README.md) for full details.

## Architecture

```
[Traefik] ──► app.rearch.yourdomain   → React frontend (nginx)
          ──► api.rearch.yourdomain   → Elysia.js backend
          ──► auth.rearch.yourdomain  → Keycloak (identity provider)
          ──► conv-*.rearch.yourdomain → Per-conversation OpenCode containers
```

**Services:**

| Service | Technology | Purpose |
|---|---|---|
| Frontend | React 18, MUI Joy | UI |
| Backend | Bun, Elysia.js | REST API + Socket.IO |
| MongoDB | Mongo 7 | Conversations, messages, users |
| Redis | Redis 7 | BullMQ job queue |
| Keycloak | Keycloak 24 | Identity provider (production) |
| Traefik | Traefik v3 | Reverse proxy + TLS |

## Prerequisites

- bun 1.3.10
- Docker and Docker Compose
- A Bitbucket workspace (for repository integration)
- An Anthropic AI API key

## Local Development

`./development.sh` manages the full development environment — Docker infrastructure, backend, frontend, and MCP proxy — from a single entry point.

### Start all services

```bash
./development.sh start
```

This will:

- Start Docker infrastructure (Redis on `:6379`, MongoDB on `:27017`)
- Copy `backend/.env.example` to `backend/.env` if it doesn't exist
- Install dependencies for local services if needed
- Start MCP Proxy (`:3100`), Backend (`:5000`), and Frontend (`:4200`)

### Manage services

```bash
./development.sh stop                # Stop everything
./development.sh restart             # Restart all services
./development.sh restart backend     # Restart a specific service
./development.sh logs                # Tail all logs
./development.sh logs backend        # Tail logs for a specific service
./development.sh ps                  # Show status of all services
```

The frontend is available at `http://localhost:4200` and the backend at `http://localhost:5000`.

## Backend Environment Variables

Copy `backend/.env.example` to `backend/.env` and configure:

| Variable | Required | Description |
|---|---|---|
| `MONGODB_URI` | Yes | MongoDB connection string |
| `REDIS_URL` | Yes | Redis connection URL |
| `JWT_SECRET` | Yes | Secret key for JWT signing |
| `JWT_EXPIRY` | No | Token expiry (default: `24h`) |
| `AUTH_MODE` | No | `LOCAL`, `OAUTH`, or `KEYCLOAK_FIREWALL` (default: `LOCAL`) |
| `ADMIN_EMAIL` | Yes | Bootstrap admin email (first run only) |
| `ADMIN_PASSWORD` | Yes (LOCAL) | Bootstrap admin password |
| `CONVERSATION_CONTAINER_IMAGE` | Yes | Docker image for OpenCode sessions |
| `FRONTEND_URL` | No | Frontend URL for CORS |

### Authentication Modes

**LOCAL** — Email and password stored in MongoDB. Default for development.
**OAUTH** — Generic OpenID Connect. Set `OAUTH_CLIENT_ID`, `OAUTH_CLIENT_SECRET`, `OAUTH_REDIRECT_URI`, and `OAUTH_ISSUER_URL`.
**KEYCLOAK_FIREWALL** — Validates Keycloak JWTs. Set `KEYCLOAK_REALM_URL`, `KEYCLOAK_CLIENT_ID`, and `KEYCLOAK_CLIENT_SECRET`.

## Production Deployment (Docker Swarm)

### 1. Create overlay networks

```bash
docker network create --driver overlay --attachable rearch-net
docker network create --driver overlay traefik_network
```

### 2. Configure environment

```bash
cp .env.stack.example .env
# Edit .env with production values
```

### 3. Deploy the stack

```bash
docker stack deploy -c docker-compose.yml rearch
```

Services are exposed at:

- `https://app.rearch.yourdomain` — Frontend
- `https://api.rearch.yourdomain` — Backend API
- `https://auth.rearch.yourdomain` — Keycloak

## Domain model

- **Connection** (`backend/models/Connection.js`, collection `connections`): credentials for a provider (a Bitbucket workspace, a GitHub App). Only authentication.
- **Resource** (`backend/models/Resource.js`, collection `resources`): something an agent works with, imported through a connection. `kind` says what it is (today `repository`), `provider` where it lives (`bitbucket`, `github`).
- **Agent** (`backend/models/Agent.js`): what users pick to start a conversation. Owns the container configuration (template, image, services, limits, skills) and an optional primary `repository` resource.
- **Conversation**: always runs with an `agent`; `connection`/`resource` mirror the agent's repository for provider tools (pull requests, reviewers).

Admin UI: *Resources → Repositories* lists resources, *Connections* manages provider credentials, *Generative AI → Agents* configures agents.

### Migrations

Run from `backend/` with the backend stopped:

```bash
bun run migrate:rename   # renames collections/fields from the pre-agent model (once)
bun run migrate:agents   # creates an Agent per repository configured before agents existed
```

Both scripts are idempotent and accept `DRY_RUN=1`.

## API

Interactive API documentation is available at `http://localhost:5000/api-docs` (Swagger UI).

## Project Structure

```
rearch/
├── backend/               # Elysia.js API server
│   ├── models/            # Mongoose models
│   ├── routes/            # API route handlers
│   ├── middleware/        # Auth and role middleware
│   ├── utils/             # Docker, GridFS, Git, Bitbucket helpers
│   ├── tools/             # AI tool definitions (Bitbucket, etc.)
│   ├── migrations/        # Database migrations
│   └── server.js          # Entry point
├── frontend/              # React SPA
│   ├── src/
│   │   ├── pages/         # Route-level page components
│   │   ├── components/    # Reusable UI components
│   │   ├── api/           # API client
│   │   └── contexts/      # React contexts
│   └── nginx.conf         # nginx config for production
├── devtools/              # Dev environment CLI (start/stop/logs/status)
├── mcp-proxy/             # 
├── keycloak/              # Keycloak realm export
├── traefik/               # Traefik static and dynamic config
├── docker-compose.yml     # Production Docker Swarm stack
├── docker-compose-dev.yml # Local dev infrastructure (MongoDB + Redis)
└── development.sh               # One-command local dev launcher
```
