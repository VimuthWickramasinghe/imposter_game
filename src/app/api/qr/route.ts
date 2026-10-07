import { NextRequest, NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { normalizeJoinUrl } from '@/lib/join-url';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  const input = request.nextUrl.searchParams.get('url') || '';
  const url = input.length <= 1024 ? normalizeJoinUrl(input) : null;
  if (!url) return NextResponse.json({ error: 'A valid game URL is required.' }, { status: 400 });
  try {
    const svg = await QRCode.toString(url, {
      type: 'svg', errorCorrectionLevel: 'M', margin: 4, width: 640,
      color: { dark: '#061322', light: '#ffffff' },
    });
    return new NextResponse(svg, { headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=86400, immutable',
      'X-Content-Type-Options': 'nosniff',
      ...(request.nextUrl.searchParams.get('download') === '1' ? { 'Content-Disposition': 'attachment; filename="imposter-game-qr.svg"' } : {}),
    } });
  } catch {
    return NextResponse.json({ error: 'Could not generate this QR code.' }, { status: 400 });
  }
}
