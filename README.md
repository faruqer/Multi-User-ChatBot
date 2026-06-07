# Advanced Chatbot

Advanced Chatbot is a full-stack Next.js application with local LLM chat via Ollama, JWT-based authentication, multi-session conversation history, PostgreSQL persistence, model installation from the UI, stream cancellation (Stop button), and lazy-loaded message history.

## Highlights

* Secure auth with register/login and JWT verification.
* Multi-chat sessions with per-session model selection.
* Streaming model responses (SSE-style chunks in the UI).
* Stop response while generating.
* Incremental chat history loading as the user scrolls upward.
* Mobile-responsive chat layout with collapsible sidebar.
* PostgreSQL persistence for production-ready scalability.
* Compatible with managed PostgreSQL providers (Neon, Supabase, Railway, Render, AWS RDS, etc.).

## Tech Stack

* Next.js 16 (App Router)
* React 19 + TypeScript
* Tailwind CSS 4
* PostgreSQL
* pg
* Auth: jose (JWT) + bcryptjs
* Model backend: Ollama (`/api/chat`, `/api/models`, `/api/tags`, `/api/pull`)

## Requirements

* Node.js 22.17+ (recommended)
* npm 10+
* PostgreSQL 15+ (recommended)
* Ollama installed and running locally

## Quick Start

### 1. Install dependencies

```bash
npm install
```

### 2. Create `.env.local`

```env
JWT_SECRET=replace-with-a-long-random-secret
OLLAMA_URL=http://localhost:11434

DATABASE_URL=postgres://USER:PASSWORD@HOST:5432/chatbot
```

Example:

```env
DATABASE_URL=postgres://postgres:password@localhost:5432/chatbot
```

### 3. Start PostgreSQL

Ensure your PostgreSQL instance is running and the database exists.

Example:

```sql
CREATE DATABASE chatbot;
```

### 4. Start Ollama

```bash
ollama serve
```

### 5. Pull at least one model

```bash
ollama pull llama3
```

### 6. Start the app

```bash
npm run dev
```

### 7. Open the application

Visit:

```text
http://localhost:3000
```

Register an account and start chatting.

## Available Scripts

* `npm run dev` — Start development server
* `npm run build` — Create production build
* `npm run start` — Run production build
* `npm run lint` — Run ESLint

## Project Structure

```text
advanced-chatbot/
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── auth/
│   │   │   ├── models/
│   │   │   └── sessions/
│   │   ├── chat/
│   │   ├── login/
│   │   ├── register/
│   │   ├── globals.css
│   │   ├── layout.tsx
│   │   └── page.tsx
│   ├── lib/
│   │   ├── auth.ts
│   │   ├── db.ts
│   │   └── schema.ts
│   └── types/
└── README.md
```

## How It Works

### Authentication Flow

1. User registers or logs in.
2. Passwords are hashed using bcryptjs.
3. JWT tokens are signed using jose.
4. Client stores token and includes it in requests.
5. Protected routes verify the JWT and load the authenticated user.

### Chat Flow

1. User sends a message in an active session.
2. API stores the message in PostgreSQL.
3. Session history is loaded from PostgreSQL.
4. History is forwarded to Ollama `/api/chat` with streaming enabled.
5. Ollama response chunks are streamed back to the client.
6. UI renders content progressively.
7. Final assistant response is persisted.

### Stop Generation

* Client-side AbortController cancels the active request.
* Abort signal propagates to Ollama.
* Generation stops immediately.
* Partial output is handled gracefully.

### Lazy History Loading

* Initial request loads the latest messages.
* Older messages are fetched on scroll.
* Cursor-based pagination keeps queries efficient.

Response format:

```json
{
  "messages": [],
  "hasMore": true,
  "nextCursor": 101
}
```

## API Reference

All protected routes require:

```http
Authorization: Bearer <token>
```

### Auth

#### POST `/api/auth/register`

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

#### POST `/api/auth/login`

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

#### GET `/api/auth/me`

Response:

```json
{
  "userId": 1,
  "username": "alice"
}
```

## Sessions

### GET `/api/sessions`

Returns all user sessions ordered by latest activity.

### POST `/api/sessions`

Request:

```json
{
  "model": "llama3"
}
```

Creates a new session.

### GET `/api/sessions/:id`

Returns a session.

### PUT `/api/sessions/:id`

Updates title and/or model.

### DELETE `/api/sessions/:id`

Deletes session and associated messages.

## Messages

### GET `/api/sessions/:id/messages`

Parameters:

```text
limit=30
before=123
```

Response:

```json
{
  "messages": [
    {
      "id": 101,
      "session_id": "uuid",
      "role": "user",
      "content": "Hello",
      "created_at": "2026-04-09T12:00:00.000Z"
    }
  ],
  "hasMore": true,
  "nextCursor": 101
}
```

### POST `/api/sessions/:id/messages`

Request:

```json
{
  "content": "Explain transformers in simple terms"
}
```

Response type:

```text
text/event-stream
```

Events:

```text
data: {"content":"chunk"}

data: [DONE]
```

## Models

### GET `/api/models`

Returns:

* Installed Ollama models
* Recommended models not yet installed

### POST `/api/models/:name/install`

Starts model download and streams installation progress.

## Database Schema

The application automatically creates and migrates tables on startup.

### users

| Column        | Type               |
| ------------- | ------------------ |
| id            | SERIAL PRIMARY KEY |
| username      | TEXT UNIQUE        |
| password_hash | TEXT               |
| created_at    | TIMESTAMP          |

### sessions

| Column     | Type             |
| ---------- | ---------------- |
| id         | UUID PRIMARY KEY |
| user_id    | INTEGER          |
| title      | TEXT             |
| model      | TEXT             |
| created_at | TIMESTAMP        |
| updated_at | TIMESTAMP        |

### messages

| Column     | Type                  |
| ---------- | --------------------- |
| id         | BIGSERIAL PRIMARY KEY |
| session_id | UUID                  |
| role       | TEXT                  |
| content    | TEXT                  |
| created_at | TIMESTAMP             |

## PostgreSQL Notes

### Recommended Indexes

```sql
CREATE INDEX idx_sessions_user_id
ON sessions(user_id);

CREATE INDEX idx_messages_session_id
ON messages(session_id);

CREATE INDEX idx_messages_created_at
ON messages(created_at);
```

### UUID Support

```sql
CREATE EXTENSION IF NOT EXISTS pgcrypto;
```

Recommended session ID column:

```sql
id UUID PRIMARY KEY DEFAULT gen_random_uuid()
```

## Troubleshooting

### Cannot connect to Ollama

Check:

```bash
ollama serve
```

Verify:

```bash
ollama list
```

Confirm:

```env
OLLAMA_URL=http://localhost:11434
```

### Database connection failed

Verify:

```env
DATABASE_URL=postgres://USER:PASSWORD@HOST:5432/chatbot
```

Ensure PostgreSQL is running and accessible.

### Unauthorized responses

Verify:

* JWT secret is configured.
* Token is being sent in Authorization header.
* Token has not expired.

### No models available

Install a model:

```bash
ollama pull llama3
```

Refresh the page afterward.

## Security Notes

* Passwords are hashed with bcryptjs.
* JWT authentication is stateless.
* PostgreSQL uses parameterized queries to prevent SQL injection.

For production deployments, consider:

* HttpOnly cookie authentication
* CSRF protection
* Request rate limiting
* Refresh token rotation
* Audit logging

## Future Improvements

* Refresh token rotation
* Message edit/retry
* Branch conversations
* Rate limiting
* Better model health monitoring
* Usage analytics
* Team workspaces
* Shared conversations

## License

Private/internal project unless you choose to add a license file.
