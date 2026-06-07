import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { db } from '@/lib/db';

export async function GET(req: NextRequest) {
  const user = await getUserFromRequest(req);
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const sessions = await db
    .prepare('SELECT * FROM sessions WHERE user_id = ? ORDER BY updated_at DESC')
    .all(user.userId);

  return NextResponse.json(sessions);
}

export async function POST(req: NextRequest) {
  const user = await getUserFromRequest(req);
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const model = typeof body.model === 'string' ? body.model : 'llama3';
  const id = crypto.randomUUID();

  await db.prepare('INSERT INTO sessions (id, user_id, model) VALUES (?, ?, ?)').run(
    id,
    user.userId,
    model
  );

  const session = await db.prepare('SELECT * FROM sessions WHERE id = ?').get(id);
  return NextResponse.json(session, { status: 201 });
}
