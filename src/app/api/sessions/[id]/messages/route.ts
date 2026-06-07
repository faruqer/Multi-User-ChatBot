import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { db } from '@/lib/db';

const OLLAMA_URL = process.env.OLLAMA_URL || 'http://localhost:11434';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getUserFromRequest(req);
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await params;
  const session = await db
    .prepare('SELECT * FROM sessions WHERE id = ? AND user_id = ?')
    .get(id, user.userId);

  if (!session) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const limitParam = Number(req.nextUrl.searchParams.get('limit') ?? '30');
  const beforeParam = req.nextUrl.searchParams.get('before');
  const limit = Number.isFinite(limitParam)
    ? Math.min(Math.max(Math.floor(limitParam), 1), 100)
    : 30;
  const beforeId = beforeParam ? Number(beforeParam) : null;

  let rows;
  if (Number.isInteger(beforeId) && beforeId && beforeId > 0) {
    rows = await db
      .prepare(
        'SELECT * FROM messages WHERE session_id = ? AND id < ? ORDER BY id DESC LIMIT ?'
      )
      .all(id, beforeId, limit);
  } else {
    rows = await db
      .prepare('SELECT * FROM messages WHERE session_id = ? ORDER BY id DESC LIMIT ?')
      .all(id, limit);
  }

  const messages = (rows as {
    id: number;
    session_id: string;
    role: 'user' | 'assistant' | 'system';
    content: string;
    created_at: string;
  }[]).reverse();

  const nextCursor = messages.length > 0 ? messages[0].id : null;
  let hasMore = false;
  if (nextCursor !== null) {
    const row = await db
      .prepare(
        'SELECT 1 as has_more FROM messages WHERE session_id = ? AND id < ? LIMIT 1'
      )
      .get(id, nextCursor);
    hasMore = Boolean(row);
  }

  return NextResponse.json({
    messages,
    hasMore,
    nextCursor,
  });
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getUserFromRequest(req);
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await params;
  const session = (await db
    .prepare('SELECT * FROM sessions WHERE id = ? AND user_id = ?')
    .get(id, user.userId)) as
    | { id: string; model: string; title: string }
    | undefined;

  if (!session) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const { content } = await req.json();
  if (!content?.trim()) {
    return NextResponse.json(
      { error: 'Message content is required' },
      { status: 400 }
    );
  }

  // Save user message
  await db
    .prepare('INSERT INTO messages (session_id, role, content) VALUES (?, ?, ?)')
    .run(id, 'user', content);
  await db
    .prepare("UPDATE sessions SET updated_at = datetime('now') WHERE id = ?")
    .run(id);

  // Auto-title from first message
  const msgCountRow = (await db
    .prepare('SELECT COUNT(*) as count FROM messages WHERE session_id = ?')
    .get(id)) as { count: string | number };

  if (Number(msgCountRow?.count) === 1) {
    const title =
      content.length > 50 ? content.slice(0, 50) + '...' : content;
    await db.prepare('UPDATE sessions SET title = ? WHERE id = ?').run(title, id);
  }

  // Build context from full chat history (AI memory)
  const history = (await db
    .prepare(
      'SELECT role, content FROM messages WHERE session_id = ? ORDER BY created_at ASC'
    )
    .all(id)) as { role: string; content: string }[];

  // Call Ollama with streaming
  const ollamaAbort = new AbortController();
  const abortOllama = () => {
    if (!ollamaAbort.signal.aborted) {
      ollamaAbort.abort();
    }
  };
  req.signal.addEventListener('abort', abortOllama);

  let ollamaRes: Response;
  try {
    ollamaRes = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: session.model,
        messages: history.map((m) => ({ role: m.role, content: m.content })),
        stream: true,
      }),
      signal: ollamaAbort.signal,
    });
  } catch {
    req.signal.removeEventListener('abort', abortOllama);
    return NextResponse.json(
      { error: 'Cannot connect to Ollama. Make sure it is running.' },
      { status: 502 }
    );
  }

  if (!ollamaRes.ok) {
    req.signal.removeEventListener('abort', abortOllama);
    const errText = await ollamaRes.text();
    return NextResponse.json(
      { error: `Ollama error: ${errText}` },
      { status: ollamaRes.status }
    );
  }

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  const sessionId = id;
  const stream = new ReadableStream({
    async start(controller) {
      const reader = ollamaRes.body!.getReader();
      let fullResponse = '';
      let responseSaved = false;

      const saveAssistantResponse = async () => {
        if (responseSaved || !fullResponse.trim()) {
          return;
        }

        await db
          .prepare('INSERT INTO messages (session_id, role, content) VALUES (?, ?, ?)')
          .run(sessionId, 'assistant', fullResponse);
        await db
          .prepare("UPDATE sessions SET updated_at = datetime('now') WHERE id = ?")
          .run(sessionId);
        responseSaved = true;
      };

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          const chunk = decoder.decode(value, { stream: true });
          const lines = chunk.split('\n').filter(Boolean);

          for (const line of lines) {
            try {
              const data = JSON.parse(line);
              if (data.message?.content) {
                fullResponse += data.message.content;
                controller.enqueue(
                  encoder.encode(
                    `data: ${JSON.stringify({ content: data.message.content })}\n\n`
                  )
                );
              }
              if (data.done) {
                await saveAssistantResponse();
                controller.enqueue(encoder.encode('data: [DONE]\n\n'));
              }
            } catch {
              // skip malformed JSON lines
            }
          }
        }
      } catch {
        if (!ollamaAbort.signal.aborted) {
          try {
            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({ error: 'Stream interrupted' })}\n\n`
              )
            );
          } catch {
            // noop if client disconnected
          }
        }
      } finally {
        await saveAssistantResponse();
        req.signal.removeEventListener('abort', abortOllama);

        try {
          controller.close();
        } catch {
          // stream already closed by client
        }
      }
    },
    cancel() {
      abortOllama();
      req.signal.removeEventListener('abort', abortOllama);
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    },
  });
}
