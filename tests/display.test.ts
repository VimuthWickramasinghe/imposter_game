import assert from 'node:assert/strict';
import test from 'node:test';
import { NextRequest } from 'next/server';
import sharp from 'sharp';
import jsQR from 'jsqr';
import { joinAddress, normalizeJoinUrl, resolveJoinUrl } from '../src/lib/join-url';
import { GET as getConfig } from '../src/app/api/config/route';
import { GET as getQr } from '../src/app/api/qr/route';

test('join URLs use the hosted domain, and an explicit custom domain overrides it', () => {
  assert.equal(resolveJoinUrl('https://game.company.example'), 'https://game.company.example');
  assert.equal(resolveJoinUrl('https://service.run.app', ' https://imposter.company.example/ '), 'https://imposter.company.example');
  assert.equal(joinAddress('https://imposter.company.example'), 'imposter.company.example');
  assert.equal(joinAddress('http://192.168.1.5:3000'), '192.168.1.5:3000');
});
test('configured paths and query strings are preserved; malformed URLs fall back', () => {
  assert.equal(normalizeJoinUrl('https://event.example/join/?return=/'), 'https://event.example/join/?return=/');
  assert.equal(resolveJoinUrl('https://event.example', 'placeholder'), 'https://event.example');
  assert.equal(normalizeJoinUrl('javascript:alert(1)'), null);
  assert.equal(normalizeJoinUrl('https://user:password@event.example'), null);
});
test('runtime config honors LOGIN_URL and the public HTTPS Cloud Run host', async () => {
  const previous = { login: process.env.LOGIN_URL, publicLogin: process.env.NEXT_PUBLIC_LOGIN_URL };
  try {
    delete process.env.LOGIN_URL; delete process.env.NEXT_PUBLIC_LOGIN_URL;
    const request = new NextRequest('http://localhost:8080/api/config', { headers: { host: 'game.company.example', 'x-forwarded-proto': 'https' } });
    assert.equal((await (await getConfig(request)).json()).loginUrl, 'https://game.company.example');
    process.env.LOGIN_URL = 'https://imposter.company.example';
    assert.equal((await (await getConfig(request)).json()).loginUrl, 'https://imposter.company.example');
  } finally {
    if (previous.login === undefined) delete process.env.LOGIN_URL; else process.env.LOGIN_URL = previous.login;
    if (previous.publicLogin === undefined) delete process.env.NEXT_PUBLIC_LOGIN_URL; else process.env.NEXT_PUBLIC_LOGIN_URL = previous.publicLogin;
  }
});
test('the generated QR independently decodes to the configured domain and path', async () => {
  const target = 'https://imposter.company.example/event/join?room=main';
  const response = await getQr(new NextRequest(`http://localhost/api/qr?url=${encodeURIComponent(target)}`));
  assert.equal(response.status, 200); assert.match(response.headers.get('content-type')!, /image\/svg\+xml/);
  const svg = Buffer.from(await response.text());
  const { data, info } = await sharp(svg).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const decoded = jsQR(new Uint8ClampedArray(data), info.width, info.height);
  assert.equal(decoded?.data, target);
});
test('QR downloads provide a stable SVG filename; invalid payloads are rejected', async () => {
  const response = await getQr(new NextRequest('http://localhost/api/qr?url=https%3A%2F%2Fgame.example&download=1'));
  assert.equal(response.headers.get('content-disposition'), 'attachment; filename="imposter-game-qr.svg"');
  assert.equal((await getQr(new NextRequest('http://localhost/api/qr?url=javascript%3Aalert(1)'))).status, 400);
});
