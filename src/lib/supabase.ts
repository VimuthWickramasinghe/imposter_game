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

    // Upsert on team_number
    const { error } = await supabase
      .from('game_teams')
      .upsert(records, { onConflict: 'team_number' });

    if (error) {
      // Fallback try table named 'teams' if 'game_teams' isn't created
      const fallback = await supabase
        .from('teams')
        .upsert(records, { onConflict: 'team_number' });

      if (fallback.error) {
        throw new Error(error.message || fallback.error.message);
      }
    }

    return {
      success: true,
      message: `Successfully saved ${teams.length} teams to Supabase!`,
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
-- 1. Create table for Teams (Tab 1: Team Setup)
CREATE TABLE IF NOT EXISTS game_teams (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  team_number INT UNIQUE NOT NULL,
  team_code VARCHAR(10) NOT NULL,
  team_name VARCHAR(100) NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 2. Create table for Rounds (Tab 2: Round Planner)
CREATE TABLE IF NOT EXISTS round_plans (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  round_number INT UNIQUE NOT NULL,
  word VARCHAR(100) NOT NULL,
  hint TEXT NOT NULL,
  num_imposters INT DEFAULT 1,
  created_at TIMESTAMPTZ DEFAULT now()
);
`;

