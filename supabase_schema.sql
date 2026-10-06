-- ==============================================================================
-- Supabase Database Schema for Imposter Game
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
  time_formatted VARCHAR(20),
  submitted_at TIMESTAMPTZ DEFAULT now()
);

-- 4. Enable Row Level Security (RLS)
ALTER TABLE game_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE round_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE team_submissions ENABLE ROW LEVEL SECURITY;

-- 5. Public Access Policies (Allow reading and writing via publishable/anon key)
-- Policies for game_teams
DROP POLICY IF EXISTS "Allow public read game_teams" ON game_teams;
CREATE POLICY "Allow public read game_teams"
  ON game_teams FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Allow public insert/update game_teams" ON game_teams;
CREATE POLICY "Allow public insert/update game_teams"
  ON game_teams FOR ALL
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

-- Policies for round_plans
DROP POLICY IF EXISTS "Allow public read round_plans" ON round_plans;
CREATE POLICY "Allow public read round_plans"
  ON round_plans FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Allow public insert/update round_plans" ON round_plans;
CREATE POLICY "Allow public insert/update round_plans"
  ON round_plans FOR ALL
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

-- Policies for team_submissions
DROP POLICY IF EXISTS "Allow public access team_submissions" ON team_submissions;
CREATE POLICY "Allow public access team_submissions"
  ON team_submissions FOR ALL
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

-- ==============================================================================
-- End of Schema
-- ==============================================================================

