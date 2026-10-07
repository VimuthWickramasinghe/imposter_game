import { NextRequest, NextResponse } from 'next/server';
import { publicOrigin } from '@/lib/game-session.server';
import { resolveJoinUrl } from '@/lib/join-url';

export const dynamic = 'force-dynamic';

/**
 * Returns runtime server configuration loaded from environment variables
 * (populated by .env locally or Google Cloud Secret Manager in GCP).
 */
export async function GET(request: NextRequest) {
  const loginUrl =
    process.env.LOGIN_URL ||
    process.env.NEXT_PUBLIC_LOGIN_URL ||
    '';
  const resolved = resolveJoinUrl(publicOrigin(request), loginUrl);
  return NextResponse.json({
    loginUrl: resolved,
    storage: process.env.SUPABASE_SERVICE_ROLE_KEY ? 'supabase' : 'local',
  }, { headers: { 'Cache-Control': 'no-store' } });
}
