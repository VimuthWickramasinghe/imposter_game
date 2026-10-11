import { ConfigurationError, runtimeConfiguration, serverSupabase } from './runtime-config.server';

export type ReadinessReport = { status: 'ready' | 'not_ready'; storage: 'supabase' | 'local' | 'unconfigured'; checks: string[]; issues: { code: string; message: string }[] };
export async function checkReadiness(): Promise<ReadinessReport> {
  const checks: string[] = [];
  try {
    const { storage } = runtimeConfiguration();
    checks.push('configuration');
    if (storage.mode === 'file') return { status: 'ready', storage: 'local', checks, issues: [] };
    const client = serverSupabase(storage);
    // This RPC only reads schema metadata and the current record. Health never joins,
    // reset, seed or change the actual game.
    const { data, error, status } = await client.rpc('imposter_game_readiness');
    if (error) {
      const code = error.code || '';
      if (code === 'PGRST202') {
        const { data: runtimeRow, error: runtimeError } = await client.from('game_runtime').select('version').eq('id', 'main').maybeSingle();
        const { error: rpcError } = await client.rpc('imposter_inspect_game_commands', { p_commands: [] });
        if (!runtimeError && runtimeRow && !rpcError) {
          checks.push('database', 'runtime_record', 'read_rpc');
          return { status: 'ready', storage: 'supabase', checks, issues: [] };
        }
      }
      if (['PGRST202', 'PGRST205', '42P01', '42883'].includes(code)) return { status: 'not_ready', storage: 'supabase', checks, issues: [{ code: 'DATABASE_MIGRATION_REQUIRED', message: 'Apply both checked-in Supabase migrations and refresh the API schema cache.' }] };
      if (status === 401 || status === 403 || ['42501', 'PGRST301', 'PGRST302'].includes(code)) return { status: 'not_ready', storage: 'supabase', checks, issues: [{ code: 'DATABASE_ACCESS_DENIED', message: 'Check the server-only database key and service_role permissions.' }] };
      return { status: 'not_ready', storage: 'supabase', checks, issues: [{ code: 'DATABASE_UNAVAILABLE', message: 'Check database availability, server credentials and Cloud Run outbound connectivity.' }] };
    }
    if (!data || data.ready !== true || data.schema !== '20261008' || !Array.isArray(data.issues) || data.issues.length || !Array.isArray(data.checks) || !data.checks.every((value: unknown) => typeof value === 'string')) {
      return { status: 'not_ready', storage: 'supabase', checks, issues: [{ code: 'DATABASE_SCHEMA_NOT_READY', message: 'Reapply both migrations to restore the runtime tables, record, functions and service_role permissions. Preserve the saved game record.' }] };
    }
    checks.push('database', ...data.checks);
    return { status: 'ready', storage: 'supabase', checks, issues: [] };
  } catch (error) {
    if (error instanceof ConfigurationError) return { status: 'not_ready', storage: 'unconfigured', checks, issues: error.issues };
    return { status: 'not_ready', storage: 'supabase', checks, issues: [{ code: 'DATABASE_UNAVAILABLE', message: 'Check the Supabase connection and server configuration.' }] };
  }
}
