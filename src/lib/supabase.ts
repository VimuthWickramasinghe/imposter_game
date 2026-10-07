// Compatibility helpers for the existing setup screens. All access now goes
// through the authenticated game API; browsers never write Supabase tables.
import { getGameClient } from './game-client';
import type { GeneratedTeam, RoundPlanItem } from './game-model';
export { SUPABASE_SQL_SCHEMA } from './database-schema';

async function latest() {
  const client = getGameClient('admin');
  await client.waitForPending();
  await client.refresh();
  const view = client.getSnapshot();
  if (!view.ready || view.connection !== 'connected' || !view.state.isAdminLoggedIn) throw new Error('Sign in to the host panel and check your connection.');
  return { client, state: view.state };
}
function failure(error: unknown) { return { success: false, message: error instanceof Error ? error.message : 'Could not save. Please retry.' }; }

export async function loadTeamsFromDatabase(): Promise<{ success: boolean; data: GeneratedTeam[]; message?: string }> {
  try { const { state } = await latest(); return { success: true, data: state.generatedTeams }; }
  catch (error) { return { ...failure(error), data: [] }; }
}
export async function saveTeamsToDatabase(_teams: GeneratedTeam[]) {
  void _teams; // Flush pending edits, then save the latest acknowledged settings.
  try {
    const { client, state } = await latest();
    if (state.generatedTeams.some(t => !/^[A-Z]{4}$/.test(t.teamCode))) throw new Error('Every table needs a complete 4-letter code.');
    await client.send({ type: 'setGeneratedTeams', teams: state.generatedTeams });
    return { success: true, message: 'All table settings saved to the game server.' };
  } catch (error) { return failure(error); }
}
export async function saveSingleTeamToDatabase(team: GeneratedTeam) {
  try {
    const { state } = await latest();
    const current = state.generatedTeams.find(t => t.teamNumber === team.teamNumber);
    if (!current || !/^[A-Z]{4}$/.test(current.teamCode)) throw new Error('Enter a complete 4-letter code.');
    return { success: true, message: `Table ${team.teamNumber} is saved to the game server.` };
  } catch (error) { return failure(error); }
}
export async function saveRoundPlansToDatabase(_plans: RoundPlanItem[]) {
  void _plans;
  try {
    const { client, state } = await latest();
    if (state.roundPlans.some(p => !p.word.trim() || !p.hint.trim())) throw new Error('Each round needs a word and hint.');
    await client.send({ type: 'setRoundPlans', plans: state.roundPlans });
    return { success: true, message: 'All round plans saved to the game server.' };
  } catch (error) { return failure(error); }
}
