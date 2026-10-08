import { NextResponse } from 'next/server';
import { checkReadiness } from '@/lib/readiness.server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export async function GET() {
  const report = await checkReadiness();
  return NextResponse.json(report, { status: report.status === 'ready' ? 200 : 503, headers: { 'Cache-Control': 'no-store' } });
}
