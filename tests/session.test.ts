import assert from 'node:assert/strict';
import test from 'node:test';
import { NextRequest } from 'next/server';
import { signSession, verifySession, checkAdminCredentials, sameOrigin, publicOrigin } from '../src/lib/game-session.server';

test('sessions survive independent server verification and reject tampering', () => {
  const actor = { role: 'player' as const, id: 'player-id', teamNumber: 3, gameId: 'game-id' };
  const token = signSession(actor); assert.deepEqual(verifySession(token), actor);
  const [payload, signature] = token.split('.');
  const forged = Buffer.from(JSON.stringify({ ...actor, role: 'admin', username: 'admin', expiresAt: Date.now() + 100000 })).toString('base64url');
  assert.equal(verifySession(`${forged}.${signature}`).role, 'public');
  assert.equal(verifySession(`${payload}.invalid`).role, 'public');
  assert.equal(verifySession(undefined).role, 'public');
});
test('host login rejects arbitrary usernames and four-character passwords', () => {
  assert.equal(checkAdminCredentials('someone', '1234'), false);
  assert.equal(checkAdminCredentials('admin', 'wrong'), false);
  assert.equal(checkAdminCredentials('admin', process.env.ADMIN_PASSWORD || 'admin1234'), true);
});
test('LAN addresses and HTTPS proxy origins work while cross-site requests are rejected', () => {
  const lan = new NextRequest('http://localhost:3000/api/game', { headers: { host: '192.168.1.5:3000', origin: 'http://192.168.1.5:3000' } });
  assert.equal(sameOrigin(lan), true); assert.equal(publicOrigin(lan), 'http://192.168.1.5:3000');
  const cloud = new NextRequest('http://localhost:8080/api/game', { headers: { host: 'game.example.com', origin: 'https://game.example.com', 'x-forwarded-proto': 'https' } });
  assert.equal(sameOrigin(cloud), true); assert.equal(publicOrigin(cloud), 'https://game.example.com');
  const bad = new NextRequest('http://localhost:8080/api/game', { headers: { host: 'game.example.com', origin: 'https://attacker.example.com', 'x-forwarded-proto': 'https' } });
  assert.equal(sameOrigin(bad), false);
});
