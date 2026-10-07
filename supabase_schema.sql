-- ==============================================================================
-- Supabase Database Schema for IEEE Imposter Game
-- Execute this script in your Supabase SQL Editor:
-- https://supabase.com/dashboard/project/_/sql/new
-- ==============================================================================

-- 1. Table: game_teams (Stores generated teams and login codes from Tab 1)
CREATE TABLE IF NOT EXISTS game_teams (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  team_number INT UNIQUE NOT NULL,
  team_code VARCHAR(10) NOT NULL,
  team_name VARCHAR(100) NOT NULL,
  paired_with_team INT,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- 2. Table: round_plans (Stores round configurations from Tab 2: Round Planner)
CREATE TABLE IF NOT EXISTS round_plans (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  round_number INT UNIQUE NOT NULL,
  word VARCHAR(100) NOT NULL,
  hint TEXT NOT NULL,
  num_imposters INT DEFAULT 1,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- 3. Table: team_submissions (Stores clues for Collection 1, 2, 3 with timestamps)
CREATE TABLE IF NOT EXISTS team_submissions (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  round_number INT NOT NULL DEFAULT 1,
  collection_number INT NOT NULL DEFAULT 1,
  team_number INT NOT NULL,
  answer TEXT NOT NULL,
  time_formatted VARCHAR(50),
  submitted_at TIMESTAMPTZ DEFAULT now()
);

-- Add unique constraint for team submissions to prevent duplicates from same table in same collection
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'unique_team_round_collection'
  ) THEN
    ALTER TABLE team_submissions ADD CONSTRAINT unique_team_round_collection UNIQUE (round_number, collection_number, team_number);
  END IF;
END $$;

-- 4. Table: game_participants (Tracks connected devices per table for rock-solid check-ins)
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

-- 8. Policies for game_teams
DROP POLICY IF EXISTS "Allow public read game_teams" ON game_teams;
CREATE POLICY "Allow public read game_teams" ON game_teams FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Allow public write game_teams" ON game_teams;
CREATE POLICY "Allow public write game_teams" ON game_teams FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

-- Policies for round_plans
DROP POLICY IF EXISTS "Allow public read round_plans" ON round_plans;
CREATE POLICY "Allow public read round_plans" ON round_plans FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Allow public write round_plans" ON round_plans;
CREATE POLICY "Allow public write round_plans" ON round_plans FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

-- Policies for team_submissions
DROP POLICY IF EXISTS "Allow public access team_submissions" ON team_submissions;
CREATE POLICY "Allow public access team_submissions" ON team_submissions FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

-- Policies for game_participants
DROP POLICY IF EXISTS "Allow public access game_participants" ON game_participants;
CREATE POLICY "Allow public access game_participants" ON game_participants FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

-- Policies for game_votes
DROP POLICY IF EXISTS "Allow public access game_votes" ON game_votes;
CREATE POLICY "Allow public access game_votes" ON game_votes FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

-- Policies for game_sessions
DROP POLICY IF EXISTS "Allow public access game_sessions" ON game_sessions;
CREATE POLICY "Allow public access game_sessions" ON game_sessions FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

-- ==============================================================================
-- End of Schema
-- ==============================================================================
