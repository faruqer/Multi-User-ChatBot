# Advanced Chatbot

Advanced Chatbot is a full-stack Next.js application with local LLM chat via Ollama, JWT-based authentication, multi-session conversation history, model installation from the UI, stream cancellation (Stop button), and lazy-loaded message history.

## Highlights

- Secure auth with register/login and JWT verification.
- Multi-chat sessions with per-session model selection.
- Streaming model responses (SSE-style chunks in the UI).
- Stop response while generating.
- Incremental chat history loading as the user scrolls upward.
- Mobile-responsive chat layout with collapsible sidebar.
- SQLite persistence using Node's built-in `node:sqlite` (no native `sqlite3` dependency).

## Tech Stack

- Next.js 16 (App Router)
- React 19 + TypeScript
- Tailwind CSS 4
- SQLite via `node:sqlite`
- Auth: `jose` (JWT) + `bcryptjs`
- Model backend: Ollama (`/api/chat`, `/api/tags`, `/api/pull`)

## Requirements

- Node.js 22.17+ (recommended)
- npm 10+
- Ollama installed and running locally

## Quick Start

1. Install dependencies:

```bash
npm install
```

2. Create `.env.local` in the project root:

```env
JWT_SECRET=replace-with-a-long-random-secret
OLLAMA_URL=http://localhost:11434
```

If you are migrating to Postgres, add a `DATABASE_URL` pointing to your managed Postgres instance, for example:

```env
DATABASE_URL=postgres://USER:PASSWORD@HOST:5432/DATABASE_NAME
```

3. Start Ollama:

```bash
ollama serve
```

4. Pull at least one model (example):

```bash
ollama pull llama3
```

5. Start the app:

```bash
npm run dev
```

6. Open `http://localhost:3000`, register an account, then start chatting.

## Available Scripts

- `npm run dev`: start development server
- `npm run build`: production build
- `npm run start`: run built app
- `npm run lint`: run ESLint

## Project Structure

```text
advanced-chatbot/
	src/
		app/
			api/
				auth/
				models/
				sessions/
			chat/
			login/
			register/
			globals.css
			layout.tsx
			page.tsx
		lib/
			auth.ts
			db.ts
		types/
			node-sqlite.d.ts
	data/
		chatbot.db (generated at runtime)
```

## How It Works

### Authentication Flow

1. User registers or logs in.
2. Server hashes passwords (`bcryptjs`) and signs JWT (`jose`).
3. Client stores token in `localStorage`.
4. Client sends `Authorization: Bearer <token>` to protected API routes.
5. Server verifies token in `getUserFromRequest`.

### Chat Flow

1. User sends a message in an active session.
2. API stores the user message in SQLite.
3. API loads session history and forwards it to Ollama `/api/chat` with `stream: true`.
4. Server streams chunks back to client as `data: {...}` events.
5. UI renders response progressively.
6. On completion (or stop), assistant output is persisted.

### Stop Generation

- Client side: an `AbortController` cancels the request when user clicks Stop.
- Server side: request abort propagates to the upstream Ollama fetch, halting model generation cleanly.

### Lazy History Loading

- Initial load fetches the latest page of messages (`limit=30`).
- When user scrolls near top, UI requests older messages with a cursor (`before=<oldestMessageId>`).
- API returns:
	- `messages`: chronologically ordered page
	- `hasMore`: whether additional older records exist
	- `nextCursor`: id for next page query

## API Reference

All protected routes require `Authorization: Bearer <token>`.

### Auth

#### `POST /api/auth/register`

Request:

```json
{
	"username": "alice",
	"password": "strongpassword"
}
```

Response:

```json
{
	"token": "<jwt>",
	"username": "alice"
}
```

#### `POST /api/auth/login`

Request:

```json
{
	"username": "alice",
	"password": "strongpassword"
}
```

Response:

```json
{
	"token": "<jwt>",
	"username": "alice"
}
```

#### `GET /api/auth/me`

Response:

```json
{
	"userId": 1,
	"username": "alice"
}
```

### Sessions

#### `GET /api/sessions`

Returns all sessions for current user ordered by most recently updated.

#### `POST /api/sessions`

Request:

```json
{
	"model": "llama3"
}
```

Creates a new session.

#### `GET /api/sessions/:id`

Returns one session.

#### `PUT /api/sessions/:id`

Request can include `title` and/or `model`.

#### `DELETE /api/sessions/:id`

Deletes session and associated messages.

### Messages

#### `GET /api/sessions/:id/messages?limit=30&before=123`

Query params:

- `limit` (optional): page size, min 1, max 100
- `before` (optional): fetch records with id lower than this cursor

Response:

```json
{
	"messages": [
		{
			"id": 101,
			"session_id": "...",
			"role": "user",
			"content": "Hello",
			"created_at": "2026-04-09 12:00:00"
		}
	],
	"hasMore": true,
	"nextCursor": 101
}
```

#### `POST /api/sessions/:id/messages`

Request:

```json
{
	"content": "Explain transformers in simple terms"
}
```

Response type:

- `text/event-stream`

Event format:

- `data: {"content":"..."}` for streamed chunks
- `data: [DONE]` when complete

### Models

#### `GET /api/models`

Returns installed models from Ollama and a filtered list of popular models not yet installed.

#### `POST /api/models/:name/install`

Starts model download/pull through Ollama and streams progress events.

## Database Schema

The app auto-creates and migrates the SQLite database on startup at `data/chatbot.db`.

Tables:

- `users`
	- `id` (PK)
	- `username` (UNIQUE)
	- `password_hash`
	- `created_at`
- `sessions`
	- `id` (UUID text PK)
	- `user_id` (FK users.id)
	- `title`
	- `model`
	- `created_at`
	- `updated_at`
- `messages`
	- `id` (PK)
	- `session_id` (FK sessions.id, cascade delete)
	- `role` (`user` | `assistant` | `system`)
	- `content`
	- `created_at`

## Configuration Notes

- `next.config.ts` uses:

```ts
serverExternalPackages: ['node:sqlite']
```

This prevents bundling issues with Node built-in SQLite in server runtime.

## Troubleshooting

### 1) "Cannot connect to Ollama"

- Ensure Ollama is running: `ollama serve`
- Verify `OLLAMA_URL` in `.env.local`
- Check model exists: `ollama list`

### 2) Auth always returns Unauthorized

- Confirm token is present in browser localStorage.
- Confirm API calls include `Authorization: Bearer <token>`.
- Set a stable `JWT_SECRET` and restart dev server.

### 3) No model available in selector

- Install model using UI or CLI (`ollama pull <model>`).
- Refresh models list by reloading page.

### 4) SQLite issues on older Node versions

- Upgrade to Node 22+.
- This project intentionally uses `node:sqlite` (not native `sqlite3`).

## Security Notes

- Passwords are hashed with bcrypt.
- JWT is stateless and currently stored in localStorage for simplicity.
- For production hardening, consider HttpOnly cookies, CSRF protection, and rate limiting.

## Future Improvements

- Refresh token rotation.
- Message-level edit/retry and branch conversations.
- Server-side request rate limiting.
- Better model health checks and retry UX.

## License

Private/internal project unless you choose to add a license file.
