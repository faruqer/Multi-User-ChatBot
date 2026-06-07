import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { db } from '@/lib/db';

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

  return NextResponse.json(session);
}

export async function PUT(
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

  const body = await req.json();
  if (typeof body.title === 'string') {
    await db.prepare('UPDATE sessions SET title = ? WHERE id = ?').run(body.title, id);
  }
  if (typeof body.model === 'string') {
    await db.prepare('UPDATE sessions SET model = ? WHERE id = ?').run(body.model, id);
  }

  const updated = await db.prepare('SELECT * FROM sessions WHERE id = ?').get(id);
  return NextResponse.json(updated);
}

export async function DELETE(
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

  await db.prepare('DELETE FROM messages WHERE session_id = ?').run(id);
  await db.prepare('DELETE FROM sessions WHERE id = ?').run(id);

  return NextResponse.json({ success: true });
}
