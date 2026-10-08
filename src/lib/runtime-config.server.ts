import { createClient, type SupabaseClient } from '@supabase/supabase-js';

type Environment = Record<string, string | undefined>;
export interface ConfigurationIssue { code: string; message: string }
export class ConfigurationError extends Error {
  constructor(readonly issues: ConfigurationIssue[]) {
    super(issues.map(issue => issue.message).join(' '));
  }
}
const DEVELOPMENT_SECRET = 'local-development-session-secret-do-not-deploy';
export function hostCredentials(env: Environment = process.env) {
  const username = env.ADMIN_USERNAME?.trim() || 'admin';
  const password = env.ADMIN_PASSWORD || (env.NODE_ENV !== 'production' && !env.K_SERVICE ? 'admin1234' : '');
  if (!password.trim()) throw new ConfigurationError([{ code: 'ADMIN_PASSWORD_MISSING', message: 'Set ADMIN_PASSWORD on the server.' }]);
  if (password.includes('\n') || password.includes('\r')) throw new ConfigurationError([{ code: 'ADMIN_PASSWORD_NEWLINE', message: 'Store ADMIN_PASSWORD without a trailing newline.' }]);
  return { username, password };
}
export function signingSecret(env: Environment = process.env): string {
  const value = env.SESSION_SECRET;
  if (value && value.trim().length >= 32 && !/[\r\n]/.test(value)) return value;
  if (!value && env.NODE_ENV !== 'production' && !env.K_SERVICE) return DEVELOPMENT_SECRET;
  throw new ConfigurationError([{ code: 'SESSION_SECRET_INVALID', message: 'Set SESSION_SECRET to a shared random value of at least 32 characters, without a newline.' }]);
}
export type StorageConfiguration = { mode: 'file' } | { mode: 'supabase'; url: string; key: string };
export function storageConfiguration(env: Environment = process.env): StorageConfiguration {
  const url = (env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  const key = (env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const issues: ConfigurationIssue[] = [];
  const cloud = Boolean(env.K_SERVICE);
  if (cloud && env.GAME_STORAGE === 'file') issues.push({ code: 'FILE_STORAGE_ON_CLOUD_RUN', message: 'Cloud Run requires shared Supabase storage; remove GAME_STORAGE=file.' });
  if (!url && !key && !cloud && (env.NODE_ENV !== 'production' || env.GAME_STORAGE === 'file')) return { mode: 'file' };
  if (!url) issues.push({ code: 'SUPABASE_URL_MISSING', message: 'Set SUPABASE_URL to the database project URL.' });
  if (!key) issues.push({ code: 'SUPABASE_SERVER_KEY_MISSING', message: 'Set SUPABASE_SERVICE_ROLE_KEY to a server-only Supabase key.' });
  if (url) {
    try {
      const parsed = new URL(url);
      if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) throw new Error();
      if (parsed.hostname === 'your-project.supabase.co' || parsed.hostname.includes('example.supabase.co')) throw new Error();
    } catch { issues.push({ code: 'SUPABASE_URL_INVALID', message: 'SUPABASE_URL must be the actual HTTP(S) Supabase project URL.' }); }
  }
  if (key.startsWith('sb_publishable_') || key === 'your-server-only-service-role-key' || key === 'placeholder') {
    issues.push({ code: 'SUPABASE_SERVER_KEY_INVALID', message: 'Use a Supabase server secret or service_role key, not a publishable/anon key.' });
  }
  if (key.split('.').length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString());
      if (payload.role === 'anon' || payload.role === 'authenticated') issues.push({ code: 'SUPABASE_SERVER_KEY_INVALID', message: 'Use the service_role key, not an anon/authenticated key.' });
    } catch { /* Invalid JWTs are rejected by Supabase during readiness checks. */ }
  }
  if (issues.length) throw new ConfigurationError(issues);
  return { mode: 'supabase', url, key };
}
export function runtimeConfiguration(env: Environment = process.env) {
  const issues: ConfigurationIssue[] = [];
  let storage: StorageConfiguration | undefined;
  try { storage = storageConfiguration(env); } catch (error) { if (error instanceof ConfigurationError) issues.push(...error.issues); else throw error; }
  try { hostCredentials(env); } catch (error) { if (error instanceof ConfigurationError) issues.push(...error.issues); else throw error; }
  try { signingSecret(env); } catch (error) { if (error instanceof ConfigurationError) issues.push(...error.issues); else throw error; }
  if (issues.length || !storage) throw new ConfigurationError(issues);
  return { storage };
}
export function serverSupabase(config: Extract<StorageConfiguration, { mode: 'supabase' }>): SupabaseClient {
  return createClient(config.url, config.key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store', signal: AbortSignal.timeout(10000) }) },
  });
}
