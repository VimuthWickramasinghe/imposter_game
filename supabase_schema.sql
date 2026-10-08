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

-- Legacy tables are retained for importing existing team and round setup.

-- Run once in the Supabase SQL editor before deploying the updated application.
-- Only the server's service_role key can access the live state and command log.
CREATE TABLE IF NOT EXISTS public.game_runtime (
  id text PRIMARY KEY CHECK (id = 'main'),
  version bigint NOT NULL DEFAULT 0,
  state jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.game_runtime (id) VALUES ('main') ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.game_runtime_commands (
  request_id uuid NOT NULL,
  actor_key text NOT NULL,
  fingerprint text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (request_id, actor_key)
);
ALTER TABLE public.game_runtime ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_runtime_commands ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.game_runtime, public.game_runtime_commands FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.game_runtime, public.game_runtime_commands TO service_role;

CREATE OR REPLACE FUNCTION public.imposter_commit_game_state(
  p_expected_version bigint,
  p_next_state jsonb,
  p_request_id uuid,
  p_actor_key text,
  p_fingerprint text
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  current_row public.game_runtime%ROWTYPE;
  previous_fingerprint text;
BEGIN
  SELECT * INTO current_row FROM public.game_runtime WHERE id = 'main' FOR UPDATE;
  SELECT fingerprint INTO previous_fingerprint FROM public.game_runtime_commands
    WHERE request_id = p_request_id AND actor_key = p_actor_key;
  IF FOUND THEN
    IF previous_fingerprint <> p_fingerprint THEN
      RAISE EXCEPTION 'Request ID reused for a different command';
    END IF;
    RETURN jsonb_build_object('version', current_row.version, 'state', current_row.state,
      'applied', true, 'duplicate', true);
  END IF;
  IF p_next_state IS NULL OR current_row.version <> p_expected_version THEN
    RETURN jsonb_build_object('version', current_row.version, 'state', current_row.state,
      'applied', false, 'duplicate', false);
  END IF;
  UPDATE public.game_runtime SET state = p_next_state, version = version + 1, updated_at = now()
    WHERE id = 'main' RETURNING * INTO current_row;
  INSERT INTO public.game_runtime_commands (request_id, actor_key, fingerprint)
    VALUES (p_request_id, p_actor_key, p_fingerprint);
  RETURN jsonb_build_object('version', current_row.version, 'state', current_row.state,
    'applied', true, 'duplicate', false);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.imposter_commit_game_state(bigint,jsonb,uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.imposter_commit_game_state(bigint,jsonb,uuid,text,text) TO service_role;

-- Coalesce bursts (such as 100 phones joining together) into a single durable
-- write, rather than queueing several network round trips per phone.
CREATE OR REPLACE FUNCTION public.imposter_inspect_game_commands(p_commands jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  current_row public.game_runtime%ROWTYPE;
  receipts jsonb;
BEGIN
  SELECT * INTO current_row FROM public.game_runtime WHERE id = 'main' FOR SHARE;
  SELECT coalesce(jsonb_object_agg(c.actor_key || ':' || c.request_id::text, c.fingerprint), '{}'::jsonb)
  INTO receipts FROM public.game_runtime_commands c
  JOIN jsonb_array_elements(p_commands) r
    ON c.request_id = (r->>'requestId')::uuid AND c.actor_key = r->>'actorKey';
  RETURN jsonb_build_object('version', current_row.version, 'state', current_row.state, 'receipts', receipts);
END;
$$;

CREATE OR REPLACE FUNCTION public.imposter_commit_game_batch(p_expected_version bigint, p_next_state jsonb, p_commands jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  current_row public.game_runtime%ROWTYPE;
  command jsonb;
  existing_fingerprint text;
BEGIN
  SELECT * INTO current_row FROM public.game_runtime WHERE id = 'main' FOR UPDATE;
  IF current_row.version <> p_expected_version THEN
    RETURN jsonb_build_object('version', current_row.version, 'state', current_row.state, 'applied', false, 'duplicate', false);
  END IF;
  FOR command IN SELECT * FROM jsonb_array_elements(p_commands) LOOP
    SELECT fingerprint INTO existing_fingerprint FROM public.game_runtime_commands
      WHERE request_id = (command->>'requestId')::uuid AND actor_key = command->>'actorKey';
    IF FOUND THEN
      IF existing_fingerprint <> command->>'fingerprint' THEN RAISE EXCEPTION 'Request ID reused for a different command'; END IF;
      RETURN jsonb_build_object('version', current_row.version, 'state', current_row.state, 'applied', false, 'duplicate', true);
    END IF;
  END LOOP;
  UPDATE public.game_runtime SET state = p_next_state, version = version + jsonb_array_length(p_commands), updated_at = now()
    WHERE id = 'main' RETURNING * INTO current_row;
  INSERT INTO public.game_runtime_commands (request_id, actor_key, fingerprint)
    SELECT (c->>'requestId')::uuid, c->>'actorKey', c->>'fingerprint' FROM jsonb_array_elements(p_commands) c;
  RETURN jsonb_build_object('version', current_row.version, 'state', current_row.state, 'applied', true, 'duplicate', false);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.imposter_inspect_game_commands(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.imposter_commit_game_batch(bigint,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.imposter_inspect_game_commands(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.imposter_commit_game_batch(bigint,jsonb,jsonb) TO service_role;

-- Legacy setup tables are imported once by the server. They no longer need
-- public writes or expose table codes / future secret words to browsers.
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['game_teams', 'teams', 'round_plans', 'team_submissions'] LOOP
    IF to_regclass('public.' || table_name) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', table_name);
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO service_role', table_name);
    END IF;
  END LOOP;
END;
$$;

-- Apply after 202610070001_reliable_game_state.sql. Safe to rerun during hosting
-- setup: this function checks the schema without changing game state or receipts.
CREATE OR REPLACE FUNCTION public.imposter_game_readiness()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  problems text[] := ARRAY[]::text[];
  table_name text;
  signature text;
  function_name text;
  function_id regprocedure;
  record_valid boolean;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['game_runtime', 'game_runtime_commands'] LOOP
    IF to_regclass('public.' || table_name) IS NULL THEN
      problems := array_append(problems, 'MISSING_TABLE:' || table_name);
    ELSIF NOT has_table_privilege('service_role', 'public.' || table_name, 'SELECT')
      OR NOT has_table_privilege('service_role', 'public.' || table_name, 'INSERT')
      OR NOT has_table_privilege('service_role', 'public.' || table_name, 'UPDATE')
      OR NOT has_table_privilege('service_role', 'public.' || table_name, 'DELETE') THEN
      problems := array_append(problems, 'MISSING_TABLE_PERMISSION:' || table_name);
    END IF;
  END LOOP;
  FOREACH signature IN ARRAY ARRAY[
    'public.imposter_commit_game_state(bigint,jsonb,uuid,text,text)',
    'public.imposter_inspect_game_commands(jsonb)',
    'public.imposter_commit_game_batch(bigint,jsonb,jsonb)'
  ] LOOP
    function_id := to_regprocedure(signature);
    function_name := split_part(split_part(signature, '.', 2), '(', 1);
    IF function_id IS NULL THEN
      problems := array_append(problems, 'MISSING_FUNCTION:' || function_name);
    ELSIF NOT has_function_privilege('service_role', function_id, 'EXECUTE') THEN
      problems := array_append(problems, 'MISSING_FUNCTION_PERMISSION:' || function_name);
    END IF;
  END LOOP;
  IF to_regclass('public.game_runtime') IS NOT NULL THEN
    IF has_table_privilege(current_user, 'public.game_runtime', 'SELECT') THEN
      SELECT version >= 0 AND (state IS NULL OR jsonb_typeof(state) = 'object')
        INTO record_valid FROM public.game_runtime WHERE id = 'main';
      IF record_valid IS DISTINCT FROM true THEN
        problems := array_append(problems, 'MISSING_OR_INVALID_RUNTIME_ROW');
      END IF;
    ELSE
      problems := array_append(problems, 'RUNTIME_READ_DENIED');
    END IF;
  END IF;
  RETURN jsonb_build_object('ready', cardinality(problems) = 0, 'issues', to_jsonb(problems),
    'schema', '20261008', 'checks', jsonb_build_array('runtime_tables', 'runtime_record',
      'read_rpc', 'write_rpc', 'service_role_permissions'));
END;
$$;
REVOKE EXECUTE ON FUNCTION public.imposter_game_readiness() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.imposter_game_readiness() TO service_role;
NOTIFY pgrst, 'reload schema';
