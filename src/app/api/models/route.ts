import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';

const OLLAMA_URL = process.env.OLLAMA_URL || 'http://localhost:11434';

const POPULAR_MODELS = [
  'llama3',
  'llama3:70b',
  'mistral',
  'codellama',
  'gemma:2b',
  'gemma:7b',
  'phi3',
  'neural-chat',
  'starling-lm',
  'llama2',
];

export async function GET(req: NextRequest) {
  const user = await getUserFromRequest(req);
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const res = await fetch(`${OLLAMA_URL}/api/tags`);
    if (!res.ok) throw new Error('Ollama not responding');

    const data = await res.json();
    const installed = (data.models || []).map(
      (m: { name: string; size: number; modified_at: string }) => ({
        name: m.name,
        size: m.size,
        modified_at: m.modified_at,
      })
    );

    const installedNames = new Set(
      installed.map((m: { name: string }) => m.name)
    );
    const available = POPULAR_MODELS.filter(
      (name) => !installedNames.has(name)
    );

    return NextResponse.json({ installed, available });
  } catch {
    return NextResponse.json({
      installed: [],
      available: POPULAR_MODELS,
      error: 'Cannot connect to Ollama. Make sure it is running.',
    });
  }
}
