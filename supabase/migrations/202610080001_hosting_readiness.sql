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
