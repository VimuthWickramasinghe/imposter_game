import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * Returns runtime server configuration loaded from environment variables
 * (populated by .env locally or Google Cloud Secret Manager in GCP).
 */
export async function GET() {
  const loginUrl =
    process.env.NEXT_PUBLIC_LOGIN_URL ||
    process.env.LOGIN_URL ||
    '';

  return NextResponse.json({
    loginUrl: loginUrl.trim(),
  });
}

