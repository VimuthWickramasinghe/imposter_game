import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { actionSchema, GameError, projectGameState, type Actor } from '@/lib/game-engine';
import { getGameRepository, type Snapshot } from '@/lib/game-repository.server';
import { getActor, setSession, sameOrigin } from '@/lib/game-session.server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const uuid = z.uuid().transform(id => id.toLowerCase());
const envelope = z.object({ requestId: uuid, gameId: uuid, action: actionSchema });
function responseFor(snapshot: Snapshot, actor: Actor, request: NextRequest) {
  const now = Date.now();
  const session = actor.role === 'player' && actor.gameId === snapshot.state.gameId && snapshot.state.participants.some(p => p.id === actor.id)
    ? { id: actor.id, teamNumber: actor.teamNumber, gameId: actor.gameId } : null;
  const etag = `"view4-${snapshot.version}-${createHash('sha256').update(JSON.stringify(actor)).digest('hex').slice(0, 16)}"`;
  const headers = { 'Cache-Control': 'no-store', ETag: etag, 'X-Server-Time': String(now) };
  if (request.method === 'GET' && request.headers.get('if-none-match') === etag) return new NextResponse(null, { status: 304, headers });
  return NextResponse.json({ version: snapshot.version, state: projectGameState(snapshot.state, actor, now), session, serverTime: now }, { headers });
}
function failure(error: unknown) {
  if (error instanceof GameError) return NextResponse.json({ error: error.message }, { status: error.status, headers: { 'Cache-Control': 'no-store' } });
  console.error('Game API unavailable:', error instanceof Error ? error.message : 'Unknown error');
  return NextResponse.json({ error: 'The game server is temporarily unavailable. Your session is saved; please retry.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
}
export async function GET(request: NextRequest) {
  try {
    const actor = getActor(request, request.nextUrl.searchParams.get('audience') || 'player');
    return responseFor(await getGameRepository().read(actor.role === 'admin'), actor, request);
  }
  catch (error) { return failure(error); }
}
export async function POST(request: NextRequest) {
  try {
    if (!sameOrigin(request)) throw new GameError('Requests must come from this game site.', 403);
    const body = await request.text();
    if (body.length > 32768) throw new GameError('Request is too large.', 413);
    let parsed: unknown;
    try { parsed = JSON.parse(body); } catch { throw new GameError('Invalid JSON.'); }
    const result = envelope.safeParse(parsed);
    if (!result.success) throw new GameError('Invalid game action.');
    const { requestId, gameId, action } = result.data;
    const isPlayerAction = ['join', 'submitAnswer', 'castVote'].includes(action.type);
    let actor = getActor(request, isPlayerAction ? 'player' : 'admin');
    if (!isPlayerAction && actor.role !== 'admin') throw new GameError('Host sign-in required.', 403);
    const snapshot = await getGameRepository().execute(requestId, gameId, action, actor);
    if (action.type === 'join') actor = { role: 'player', id: action.deviceId, teamNumber: action.teamNumber, gameId: snapshot.state.gameId };
    const response = responseFor(snapshot, actor, request);
    if (action.type === 'join' && actor.role === 'player') setSession(response, actor, request);
    return response;
  } catch (error) { return failure(error); }
}
