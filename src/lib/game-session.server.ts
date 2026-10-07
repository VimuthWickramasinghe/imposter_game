import { createHmac, timingSafeEqual } from 'node:crypto';
import type { NextRequest, NextResponse } from 'next/server';
import type { Actor } from './game-engine';

export const ADMIN_COOKIE = 'imposter-host-v3';
export const PLAYER_COOKIE = 'imposter-player-v3';
const MAX_AGE = 60 * 60 * 24 * 7;
type Session = Exclude<Actor, { role: 'public' }> & { expiresAt: number };
export function publicOrigin(request: NextRequest): string {
  // Next's internal URL can use localhost even when the browser is visiting a
  // LAN address or a reverse proxy. Host and forwarded protocol describe the
  // actual public origin; no forwarded host from the browser is trusted.
  const host = request.headers.get('host') || request.nextUrl.host;
  const protocol = request.headers.get('x-forwarded-proto') === 'https' ? 'https:' : request.nextUrl.protocol;
  return new URL(`${protocol}//${host}`).origin;
}
export function sameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  try { return new URL(origin).origin === publicOrigin(request); } catch { return false; }
}
function secret(): string {
  const value = process.env.SESSION_SECRET;
  if (value && value.length >= 32) return value;
  if (process.env.NODE_ENV === 'production') throw new Error('Set SESSION_SECRET to a random value of at least 32 characters.');
  return 'local-development-session-secret-do-not-deploy';
}
function signature(payload: string): string { return createHmac('sha256', secret()).update(payload).digest('base64url'); }
export function signSession(actor: Exclude<Actor, { role: 'public' }>): string {
  const payload = Buffer.from(JSON.stringify({ ...actor, expiresAt: Date.now() + MAX_AGE * 1000 })).toString('base64url');
  return `${payload}.${signature(payload)}`;
}
export function verifySession(token: string | undefined): Actor {
  if (!token || token.length > 2048) return { role: 'public' };
  const [payload, signed, extra] = token.split('.');
  if (!payload || !signed || extra) return { role: 'public' };
  const expected = Buffer.from(signature(payload));
  const actual = Buffer.from(signed);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return { role: 'public' };
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString()) as Session;
    if (parsed.expiresAt <= Date.now()) return { role: 'public' };
    if (parsed.role === 'admin' && typeof parsed.username === 'string') return { role: 'admin', username: parsed.username };
    if (parsed.role === 'player' && typeof parsed.id === 'string' && typeof parsed.gameId === 'string' && Number.isInteger(parsed.teamNumber)) {
      return { role: 'player', id: parsed.id, gameId: parsed.gameId, teamNumber: parsed.teamNumber };
    }
  } catch { /* A malformed session is treated as signed out. */ }
  return { role: 'public' };
}
export function getActor(request: NextRequest, audience: string): Actor {
  if (audience === 'display') return { role: 'public' };
  return verifySession(request.cookies.get(audience === 'admin' ? ADMIN_COOKIE : PLAYER_COOKIE)?.value);
}
export function setSession(response: NextResponse, actor: Exclude<Actor, { role: 'public' }>, request: NextRequest) {
  response.cookies.set(actor.role === 'admin' ? ADMIN_COOKIE : PLAYER_COOKIE, signSession(actor), {
    httpOnly: true, sameSite: 'lax', secure: request.nextUrl.protocol === 'https:' || request.headers.get('x-forwarded-proto') === 'https',
    path: '/', maxAge: MAX_AGE,
  });
}
export function checkAdminCredentials(username: string, password: string): boolean {
  const expectedUsername = process.env.ADMIN_USERNAME || 'admin';
  const expectedPassword = process.env.ADMIN_PASSWORD || (process.env.NODE_ENV !== 'production' ? 'admin1234' : '');
  if (!expectedPassword) throw new Error('ADMIN_PASSWORD must be configured on the server.');
  const provided = Buffer.from(password);
  const expected = Buffer.from(expectedPassword);
  return username === expectedUsername && provided.length === expected.length && timingSafeEqual(provided, expected);
}
