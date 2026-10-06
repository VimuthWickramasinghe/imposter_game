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
  time_formatted VARCHAR(20),
  submitted_at TIMESTAMPTZ DEFAULT now()
);

-- 4. Enable Row Level Security (RLS)
ALTER TABLE game_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE round_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE team_submissions ENABLE ROW LEVEL SECURITY;

-- 5. Allow public access via Supabase publishable/anon key
DROP POLICY IF EXISTS "Allow public access game_teams" ON game_teams;
CREATE POLICY "Allow public access game_teams"
  ON game_teams FOR ALL
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public access round_plans" ON round_plans;
CREATE POLICY "Allow public access round_plans"
  ON round_plans FOR ALL
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public access team_submissions" ON team_submissions;
CREATE POLICY "Allow public access team_submissions"
  ON team_submissions FOR ALL
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);
`;

/**
 * Save team clue submission to Supabase database (optional sync)
 */
export async function saveTeamSubmissionToDatabase(submission: {
  teamNumber: number;
  roundNumber: number;
  collectionNumber: number;
  answer: string;
  timeFormatted: string;
}): Promise<{ success: boolean; message: string }> {
  if (!supabase || !isSupabaseConfigured) {
    return { success: false, message: 'Supabase credentials not configured.' };
  }

  try {
    const record = {
      team_number: submission.teamNumber,
      round_number: submission.roundNumber,
      collection_number: submission.collectionNumber,
      answer: submission.answer,
      time_formatted: submission.timeFormatted,
    };

    const { error } = await supabase.from('team_submissions').insert([record]);
    if (error) throw new Error(error.message);

    return { success: true, message: 'Submission saved to Supabase!' };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : 'Unknown error';
    return { success: false, message: `Submission save error: ${errorMsg}` };
  }
}


