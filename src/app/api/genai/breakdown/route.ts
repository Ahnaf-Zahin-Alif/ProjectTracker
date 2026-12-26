import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { getServerOwnerSession } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Owner-gated server-side GenAI route. Fails closed with 401/503.
 */
export async function POST(request: NextRequest) {
  const session = await getServerOwnerSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json({ error: 'GenAI not configured' }, { status: 503 });
  }

  let prompt = '';
  try {
    const body = (await request.json()) as { prompt?: unknown };
    if (typeof body.prompt !== 'string' || body.prompt.trim().length === 0) {
      return NextResponse.json({ error: 'Prompt is required' }, { status: 400 });
    }
    prompt = body.prompt.trim().slice(0, 2000);
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: `Return a concise bullet list of implementation steps for: ${prompt}`
    });
    return NextResponse.json({ text: response.text ?? '' });
  } catch (err) {
    console.error('GenAI breakdown failed:', err);
    return NextResponse.json({ error: 'Generation failed' }, { status: 502 });
  }
}
