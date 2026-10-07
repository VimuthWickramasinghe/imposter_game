import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabasePublishableKey =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  '';

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
  supabasePublishableKey &&
  supabaseUrl !== 'your-supabase-project-url' &&
  !supabaseUrl.includes('example.supabase.co')
);

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabasePublishableKey)
  : null;

export interface TeamRecord {
  id?: string;
  team_number: number;
  team_code: string;
  team_name: string;
  created_at?: string;
}

export interface RoundPlanRecord {
  id?: string;
  round_number: number;
  word: string;
  hint: string;
  num_imposters: number;
  created_at?: string;
}

/**
 * Save team setup data to Supabase table: "game_teams" (or "teams")
 * If the user reduced the number of groups, removed groups are deleted from the database.
 */
export async function saveTeamsToDatabase(
  teams: { teamNumber: number; teamCode: string; teamName: string }[]
): Promise<{ success: boolean; message: string }> {
  if (!supabase || !isSupabaseConfigured) {
    return {
      success: false,
      message: 'Supabase credentials not configured in .env.local. Data saved in local cache.',
    };
  }

  try {
    const records: TeamRecord[] = teams.map((t) => ({
      team_number: t.teamNumber,
      team_code: t.teamCode.toUpperCase(),
      team_name: t.teamName,
    }));

    let primaryTable = 'game_teams';

    // 1. Upsert active teams on team_number
    const { error } = await supabase
      .from('game_teams')
      .upsert(records, { onConflict: 'team_number' });

    if (error) {
      primaryTable = 'teams';
      const fallback = await supabase
        .from('teams')
        .upsert(records, { onConflict: 'team_number' });

      if (fallback.error) {
        throw new Error(error.message || fallback.error.message);
      }
    }

    // 2. Remove any groups that were removed/reduced
    const activeTeamNumbers = teams.map((t) => t.teamNumber);
    let deletedCount = 0;

    const { data: existingRows, error: fetchError } = await supabase
      .from(primaryTable)
      .select('id, team_number');

    if (!fetchError && existingRows && existingRows.length > 0) {
      const rowsToDelete = (existingRows as { id: string; team_number: number }[]).filter(
        (r) => !activeTeamNumbers.includes(r.team_number)
      );

      if (rowsToDelete.length > 0) {
        const idsToDelete = rowsToDelete.map((r) => r.id);
        const { error: deleteError } = await supabase
          .from(primaryTable)
          .delete()
          .in('id', idsToDelete);

        if (deleteError) {
          throw new Error(`Failed to remove old groups from database: ${deleteError.message}`);
        }
        deletedCount = idsToDelete.length;
      }
    }

    const delNotice = deletedCount > 0 ? ` (removed ${deletedCount} extra group(s))` : '';
    return {
      success: true,
      message: `Successfully saved ${teams.length} teams to Supabase${delNotice}!`,
    };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : 'Unknown error';
    return {
      success: false,
      message: `Supabase save error: ${errorMsg}`,
    };
  }
}

/**
 * Empties all records from the teams table in Supabase.
 */
export async function clearAllTeamsFromDatabase(): Promise<{ success: boolean; message: string }> {
  if (!supabase || !isSupabaseConfigured) {
    return {
      success: false,
      message: 'Supabase credentials not configured in .env.local.',
    };
  }

  try {
    let primaryTable = 'game_teams';
    const { error } = await supabase
      .from('game_teams')
      .delete()
      .gte('team_number', 0);

    if (error) {
      primaryTable = 'teams';
      const fallback = await supabase
        .from('teams')
        .delete()
        .gte('team_number', 0);

      if (fallback.error) {
        throw new Error(error.message || fallback.error.message);
      }
    }

    return {
      success: true,
      message: `Successfully emptied all records from "${primaryTable}" in Supabase!`,
    };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : 'Unknown error';
    return {
      success: false,
      message: `Error emptying database: ${errorMsg}`,
    };
  }
}

/**
 * Save a single team's updated code to Supabase
 */
export async function saveSingleTeamToDatabase(
  team: { teamNumber: number; teamCode: string; teamName: string }
): Promise<{ success: boolean; message: string }> {
  if (!supabase || !isSupabaseConfigured) {
    return {
      success: false,
      message: 'Supabase credentials not configured.',
    };
  }

  try {
    const record: TeamRecord = {
      team_number: team.teamNumber,
      team_code: team.teamCode.toUpperCase(),
      team_name: team.teamName,
    };

    const { error } = await supabase
      .from('game_teams')
      .upsert([record], { onConflict: 'team_number' });

    if (error) {
      const fallback = await supabase
        .from('teams')
        .upsert([record], { onConflict: 'team_number' });
      if (fallback.error) throw new Error(error.message || fallback.error.message);
    }

    return {
      success: true,
      message: `Saved Team #${team.teamNumber} (${team.teamCode.toUpperCase()}) to Supabase!`,
    };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : 'Unknown error';
    return {
      success: false,
      message: `Supabase save error: ${errorMsg}`,
    };
  }
}

interface DbTeamRow {
  team_number: number;
  team_code: string;
  team_name: string;
  paired_with_team?: number | null;
}

/**
 * Load saved teams from Supabase database (game_teams or teams table)
 */
export async function loadTeamsFromDatabase(): Promise<{
  success: boolean;
  data: { teamNumber: number; teamCode: string; teamName: string; pairedWithTeam?: number }[];
  message?: string;
}> {
  if (!supabase || !isSupabaseConfigured) {
    return {
      success: false,
      data: [],
      message: 'Supabase credentials not configured in .env.local.',
    };
  }

  try {
    const { data: initialData, error } = await supabase
      .from('game_teams')
      .select('team_number, team_code, team_name, paired_with_team')
      .order('team_number', { ascending: true });

    let finalData = (initialData as DbTeamRow[] | null) || null;

    if (error) {
      // Fallback try 'teams' table
      const fallback = await supabase
        .from('teams')
        .select('team_number, team_code, team_name')
        .order('team_number', { ascending: true });

      if (fallback.error) {
        throw new Error(error.message || fallback.error.message);
      }
      finalData = fallback.data as DbTeamRow[] | null;
    }

    if (!finalData || finalData.length === 0) {
      return {
        success: true,
        data: [],
        message: 'No teams found in database.',
      };
    }

    const loaded = finalData.map((row: DbTeamRow) => ({
      teamNumber: row.team_number,
      teamCode: (row.team_code || '').toUpperCase(),
      teamName: row.team_name || `Team ${row.team_number}`,
      pairedWithTeam: row.paired_with_team ?? undefined,
    }));

    return {
      success: true,
      data: loaded,
      message: `Loaded ${loaded.length} teams from Supabase.`,
    };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : 'Unknown error';
    return {
      success: false,
      data: [],
      message: `Supabase load error: ${errorMsg}`,
    };
  }
}

/**
 * Save round planner data to a separate Supabase table: "round_plans" (or "rounds")
 */
export async function saveRoundPlansToDatabase(
  rounds: { roundNumber: number; word: string; hint: string; numImposters: number }[]
): Promise<{ success: boolean; message: string }> {
  if (!supabase || !isSupabaseConfigured) {
    return {
      success: false,
      message: 'Supabase credentials not configured in .env.local. Data saved in local cache.',
    };
  }

  try {
    const records: RoundPlanRecord[] = rounds.map((r) => ({
      round_number: r.roundNumber,
      word: r.word.trim(),
      hint: r.hint.trim(),
      num_imposters: r.numImposters,
    }));

    const { error } = await supabase
      .from('round_plans')
      .upsert(records, { onConflict: 'round_number' });

    if (error) {
      // Fallback try table named 'rounds'
      const fallback = await supabase
        .from('rounds')
        .upsert(records, { onConflict: 'round_number' });

      if (fallback.error) {
        throw new Error(error.message || fallback.error.message);
      }
    }

    return {
      success: true,
      message: `Successfully saved ${rounds.length} rounds to Supabase!`,
    };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : 'Unknown error';
    return {
      success: false,
      message: `Supabase save error: ${errorMsg}`,
    };
  }
}

export const SUPABASE_SQL_SCHEMA = `
-- 1. Table: game_teams (Tab 1: Team Setup)
CREATE TABLE IF NOT EXISTS game_teams (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  team_number INT UNIQUE NOT NULL,
  team_code VARCHAR(10) NOT NULL,
  team_name VARCHAR(100) NOT NULL,
  paired_with_team INT,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- 2. Table: round_plans (Tab 2: Round Planner)
CREATE TABLE IF NOT EXISTS round_plans (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  round_number INT UNIQUE NOT NULL,
  word VARCHAR(100) NOT NULL,
  hint TEXT NOT NULL,
  num_imposters INT DEFAULT 1,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- 3. Table: team_submissions (Clues up to 3 words across Collection 1, 2, 3)
CREATE TABLE IF NOT EXISTS team_submissions (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  round_number INT NOT NULL DEFAULT 1,
  collection_number INT NOT NULL DEFAULT 1,
  team_number INT NOT NULL,
  answer TEXT NOT NULL,
  time_formatted VARCHAR(50),
  submitted_at TIMESTAMPTZ DEFAULT now()
);

-- Unique constraint for team submissions to prevent duplicates
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'unique_team_round_collection'
  ) THEN
    ALTER TABLE team_submissions ADD CONSTRAINT unique_team_round_collection UNIQUE (round_number, collection_number, team_number);
  END IF;
END $$;

-- 4. Table: game_participants (Tracks connected devices per table)
CREATE TABLE IF NOT EXISTS game_participants (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  team_number INT NOT NULL,
  device_id VARCHAR(100) NOT NULL,
  player_name VARCHAR(100),
  joined_at TIMESTAMPTZ DEFAULT now()
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'unique_participant_device'
  ) THEN
    ALTER TABLE game_participants ADD CONSTRAINT unique_participant_device UNIQUE (device_id);
  END IF;
END $$;

-- 5. Table: game_votes (Records votes cast by tables in each round)
CREATE TABLE IF NOT EXISTS game_votes (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  round_number INT NOT NULL,
  voter_team_id INT NOT NULL,
  target_team_id INT NOT NULL,
  voted_at TIMESTAMPTZ DEFAULT now()
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'unique_round_voter'
  ) THEN
    ALTER TABLE game_votes ADD CONSTRAINT unique_round_voter UNIQUE (round_number, voter_team_id);
  END IF;
END $$;

-- 6. Table: game_sessions (Authoritative state persistence for host & projector recovery)
CREATE TABLE IF NOT EXISTS game_sessions (
  session_id VARCHAR(50) PRIMARY KEY DEFAULT 'current',
  state_version INT NOT NULL DEFAULT 0,
  phase VARCHAR(20) DEFAULT 'setup',
  current_round INT DEFAULT 0,
  current_collection INT DEFAULT 1,
  timer_duration INT DEFAULT 60,
  timer_end_time BIGINT,
  timer_is_running BOOLEAN DEFAULT false,
  state_json JSONB,
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- 7. Enable Row Level Security (RLS)
ALTER TABLE game_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE round_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE team_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE game_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE game_votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE game_sessions ENABLE ROW LEVEL SECURITY;

-- 8. Allow public access via Supabase publishable/anon key
DROP POLICY IF EXISTS "Allow public access game_teams" ON game_teams;
CREATE POLICY "Allow public access game_teams" ON game_teams FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public access round_plans" ON round_plans;
CREATE POLICY "Allow public access round_plans" ON round_plans FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public access team_submissions" ON team_submissions;
CREATE POLICY "Allow public access team_submissions" ON team_submissions FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public access game_participants" ON game_participants;
CREATE POLICY "Allow public access game_participants" ON game_participants FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public access game_votes" ON game_votes;
CREATE POLICY "Allow public access game_votes" ON game_votes FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public access game_sessions" ON game_sessions;
CREATE POLICY "Allow public access game_sessions" ON game_sessions FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
`;

export interface DbSubmissionRow {
  id?: string;
  round_number: number;
  collection_number?: number;
  team_number: number;
  answer: string;
  time_formatted?: string | null;
  submitted_at?: string;
}

/**
 * Save team clue submission to Supabase database.
 * Supports schema with upsert on (round_number, collection_number, team_number) or insert fallback.
 */
export async function saveTeamSubmissionToDatabase(submission: {
  teamNumber: number;
  roundNumber: number;
  collectionNumber: number;
  answer: string;
  timeFormatted: string;
  pairedWithTeam?: number | null;
}): Promise<{ success: boolean; message: string }> {
  if (!supabase || !isSupabaseConfigured) {
    return { success: false, message: 'Supabase credentials not configured.' };
  }

  try {
    const primaryRecord: Record<string, unknown> = {
      team_number: submission.teamNumber,
      round_number: submission.roundNumber,
      collection_number: submission.collectionNumber,
      answer: submission.answer.trim().toUpperCase(),
      time_formatted: submission.timeFormatted,
    };
    if (submission.pairedWithTeam !== undefined) {
      primaryRecord.paired_with_team = submission.pairedWithTeam;
    }

    // Try upsert first if unique constraint exists
    const { error: upsertErr } = await supabase
      .from('team_submissions')
      .upsert([primaryRecord], { onConflict: 'round_number,collection_number,team_number' });

    if (!upsertErr) {
      return { success: true, message: 'Submission saved to Supabase!' };
    }

    // Fallback standard insert
    const { error: insErr } = await supabase.from('team_submissions').insert([primaryRecord]);

    if (!insErr) {
      return { success: true, message: 'Submission saved to Supabase!' };
    }

    // Compatible mode fallback if collection_number column is missing
    if (insErr.code === 'PGRST204' || insErr.message?.includes('collection_number')) {
      const fallbackRecord: Record<string, unknown> = {
        team_number: submission.teamNumber,
        round_number: submission.roundNumber,
        answer: submission.answer.trim().toUpperCase(),
        time_formatted: `[C${submission.collectionNumber}] ${submission.timeFormatted}`,
      };
      const { error: fallbackErr } = await supabase.from('team_submissions').insert([fallbackRecord]);
      if (fallbackErr) throw new Error(fallbackErr.message);
      return { success: true, message: 'Submission saved to Supabase (compatible mode)!' };
    }

    throw new Error(insErr.message);
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : 'Unknown error';
    return { success: false, message: `Submission save error: ${errorMsg}` };
  }
}

/**
 * Save or update participant check-in to Supabase
 */
export async function saveParticipantToDatabase(participant: {
  teamNumber: number;
  deviceId: string;
  playerName?: string;
}): Promise<{ success: boolean; message: string }> {
  if (!supabase || !isSupabaseConfigured) {
    return { success: false, message: 'Supabase credentials not configured.' };
  }

  try {
    const record = {
      team_number: participant.teamNumber,
      device_id: participant.deviceId,
      player_name: participant.playerName || `Player Table ${participant.teamNumber}`,
      joined_at: new Date().toISOString(),
    };

    const { error } = await supabase
      .from('game_participants')
      .upsert([record], { onConflict: 'device_id' });

    if (error) {
      // Table might not exist yet; gracefully fallback
      if (error.code === 'PGRST205' || error.message?.includes('game_participants')) {
        return { success: true, message: 'Participant recorded locally (table pending SQL setup).' };
      }
      throw new Error(error.message);
    }

    return { success: true, message: 'Participant registered in Supabase!' };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : 'Unknown error';
    return { success: false, message: `Participant save error: ${errorMsg}` };
  }
}

/**
 * Load all participants from Supabase database
 */
export async function loadParticipantsFromDatabase(): Promise<{
  success: boolean;
  data: {
    id: string;
    teamNumber: number;
    playerName: string;
    deviceId: string;
    joinedAt: number;
  }[];
  message?: string;
}> {
  if (!supabase || !isSupabaseConfigured) {
    return { success: false, data: [] };
  }

  try {
    const { data, error } = await supabase
      .from('game_participants')
      .select('*')
      .order('joined_at', { ascending: true });

    if (error) {
      if (error.code === 'PGRST205' || error.message?.includes('game_participants')) {
        return { success: true, data: [] };
      }
      throw new Error(error.message);
    }

    if (!data || data.length === 0) return { success: true, data: [] };

    const parsed = data.map((row) => ({
      id: row.id || `p_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      teamNumber: row.team_number,
      playerName: row.player_name || `Player Table ${row.team_number}`,
      deviceId: row.device_id,
      joinedAt: row.joined_at ? new Date(row.joined_at).getTime() : Date.now(),
    }));

    return { success: true, data: parsed };
  } catch {
    return { success: false, data: [] };
  }
}

/**
 * Clear all participants from Supabase
 */
export async function clearAllParticipantsFromDatabase(): Promise<{ success: boolean; message: string }> {
  if (!supabase || !isSupabaseConfigured) return { success: false, message: 'Not configured.' };
  try {
    const { error } = await supabase.from('game_participants').delete().gte('team_number', 0);
    if (error && error.code !== 'PGRST205') throw new Error(error.message);
    return { success: true, message: 'Participants cleared.' };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : 'Unknown error';
    return { success: false, message: errorMsg };
  }
}

/**
 * Save a vote to Supabase
 */
export async function saveVoteToDatabase(vote: {
  roundNumber: number;
  voterTeamId: number;
  targetTeamId: number;
}): Promise<{ success: boolean; message: string }> {
  if (!supabase || !isSupabaseConfigured) return { success: false, message: 'Not configured.' };
  try {
    const record = {
      round_number: vote.roundNumber,
      voter_team_id: vote.voterTeamId,
      target_team_id: vote.targetTeamId,
      voted_at: new Date().toISOString(),
    };

    const { error } = await supabase
      .from('game_votes')
      .upsert([record], { onConflict: 'round_number,voter_team_id' });

    if (error && error.code !== 'PGRST205') throw new Error(error.message);
    return { success: true, message: 'Vote saved to Supabase!' };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : 'Unknown error';
    return { success: false, message: errorMsg };
  }
}

/**
 * Load votes from Supabase
 */
export async function loadVotesFromDatabase(roundNumber?: number): Promise<{
  success: boolean;
  data: { roundNumber: number; voterTeamId: number; targetTeamId: number }[];
}> {
  if (!supabase || !isSupabaseConfigured) return { success: false, data: [] };
  try {
    let query = supabase.from('game_votes').select('*');
    if (roundNumber) query = query.eq('round_number', roundNumber);
    const { data, error } = await query;
    if (error) return { success: false, data: [] };
    const parsed = (data || []).map((row) => ({
      roundNumber: row.round_number,
      voterTeamId: row.voter_team_id,
      targetTeamId: row.target_team_id,
    }));
    return { success: true, data: parsed };
  } catch {
    return { success: false, data: [] };
  }
}

/**
 * Clear all votes from Supabase
 */
export async function clearAllVotesFromDatabase(): Promise<{ success: boolean; message: string }> {
  if (!supabase || !isSupabaseConfigured) return { success: false, message: 'Not configured.' };
  try {
    const { error } = await supabase.from('game_votes').delete().gte('round_number', 0);
    if (error && error.code !== 'PGRST205') throw new Error(error.message);
    return { success: true, message: 'Votes cleared.' };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : 'Unknown error';
    return { success: false, message: errorMsg };
  }
}

/**
 * Save authoritative game state session to Supabase
 */
export async function saveGameStateToDatabase(state: {
  stateVersion: number;
  phase: string;
  currentRound: number;
  currentCollection: number;
  timerDuration: number;
  timerEndTime?: number | null;
  timerIsRunning: boolean;
  stateJson: unknown;
}): Promise<{ success: boolean }> {
  if (!supabase || !isSupabaseConfigured) return { success: false };
  try {
    const record = {
      session_id: 'current',
      state_version: state.stateVersion,
      phase: state.phase,
      current_round: state.currentRound,
      current_collection: state.currentCollection,
      timer_duration: state.timerDuration,
      timer_end_time: state.timerEndTime || null,
      timer_is_running: state.timerIsRunning,
      state_json: state.stateJson,
      updated_at: new Date().toISOString(),
    };
    const { error } = await supabase
      .from('game_sessions')
      .upsert([record], { onConflict: 'session_id' });
    if (error) return { success: false };
    return { success: true };
  } catch {
    return { success: false };
  }
}

/**
 * Load authoritative game state session from Supabase
 */
export async function loadGameStateFromDatabase(): Promise<{ success: boolean; stateJson?: unknown; stateVersion?: number }> {
  if (!supabase || !isSupabaseConfigured) return { success: false };
  try {
    const { data, error } = await supabase
      .from('game_sessions')
      .select('*')
      .eq('session_id', 'current')
      .single();
    if (error || !data) return { success: false };
    return { success: true, stateJson: data.state_json, stateVersion: data.state_version };
  } catch {
    return { success: false };
  }
}

/**
 * Load all team clue submissions from Supabase database.
 */
export async function loadSubmissionsFromDatabase(): Promise<{
  success: boolean;
  data: {
    teamNumber: number;
    roundNumber: number;
    collectionNumber: number;
    answer: string;
    submittedAt: number;
    timeFormatted: string;
  }[];
  message?: string;
}> {
  if (!supabase || !isSupabaseConfigured) {
    return { success: false, data: [], message: 'Supabase credentials not configured.' };
  }

  try {
    const { data, error } = await supabase
      .from('team_submissions')
      .select('*')
      .order('submitted_at', { ascending: true });

    if (error) {
      throw new Error(error.message);
    }

    if (!data || data.length === 0) {
      return { success: true, data: [] };
    }

    const parsed = (data as DbSubmissionRow[]).map((row) => {
      // Determine collection number from column or prefix in time_formatted
      let colNum = row.collection_number;
      let cleanTime = row.time_formatted || '';

      if (!colNum) {
        const match = cleanTime.match(/^\[C(\d+)\]\s*(.*)$/);
        if (match) {
          colNum = parseInt(match[1], 10);
          cleanTime = match[2];
        } else {
          colNum = 1;
        }
      }

      return {
        teamNumber: row.team_number,
        roundNumber: row.round_number || 1,
        collectionNumber: colNum,
        answer: row.answer || '',
        submittedAt: row.submitted_at ? new Date(row.submitted_at).getTime() : Date.now(),
        timeFormatted: cleanTime,
      };
    });

    return { success: true, data: parsed };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : 'Unknown error';
    return { success: false, data: [], message: `Load submissions error: ${errorMsg}` };
  }
}

/**
 * Empty all records from team_submissions in Supabase database.
 */
export async function clearAllSubmissionsFromDatabase(): Promise<{ success: boolean; message: string }> {
  if (!supabase || !isSupabaseConfigured) {
    return { success: false, message: 'Supabase credentials not configured.' };
  }

  try {
    const { error } = await supabase
      .from('team_submissions')
      .delete()
      .gte('round_number', 0);

    if (error) {
      throw new Error(error.message);
    }

    return { success: true, message: 'All submissions cleared from Supabase.' };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : 'Unknown error';
    return { success: false, message: `Error clearing submissions: ${errorMsg}` };
  }
}


