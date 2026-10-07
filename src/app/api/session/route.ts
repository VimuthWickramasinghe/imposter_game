import { NextRequest, NextResponse } from 'next/server';
import { ADMIN_COOKIE, checkAdminCredentials, setSession, sameOrigin } from '@/lib/game-session.server';

export const runtime = 'nodejs';
export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  try {
    const body = await request.text();
    if (body.length > 1024) return NextResponse.json({ error: 'Invalid credentials.' }, { status: 400 });
    const { username, password } = JSON.parse(body);
    if (typeof username !== 'string' || typeof password !== 'string' || !checkAdminCredentials(username.trim(), password)) {
      return NextResponse.json({ error: 'Invalid username or password.' }, { status: 401 });
    }
    const response = NextResponse.json({ success: true }, { headers: { 'Cache-Control': 'no-store' } });
    setSession(response, { role: 'admin', username: username.trim() }, request);
    return response;
  } catch {
    return NextResponse.json({ error: 'Host sign-in is unavailable. Check server configuration.' }, { status: 503 });
  }
}
export async function DELETE(request: NextRequest) {
  if (!sameOrigin(request)) return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  const response = NextResponse.json({ success: true });
  response.cookies.set(ADMIN_COOKIE, '', { path: '/', maxAge: 0 });
  return response;
}
