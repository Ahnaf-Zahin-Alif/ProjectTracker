-- Automated SQL Smoke Tests for Now · Ahnaf v3.1
-- Run against a DISPOSABLE dev branch / local test DB only (NEVER production).
-- Usage:
--   psql "$DEV_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/tests/smoke.sql

BEGIN;

-- 1. Verify public_reader has no neon_superuser membership (if role exists in environment)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'neon_superuser') THEN
    IF pg_has_role('public_reader', 'neon_superuser', 'MEMBER') THEN
      RAISE EXCEPTION 'FAIL: public_reader must NOT be a member of neon_superuser';
    END IF;
  END IF;
END;
$$;

-- 2. Seed generic fixtures inside rolled-back transaction (NO Krono data)
INSERT INTO projects (slug, title, status, visibility, repo_full_name, show_repo_publicly)
VALUES
  ('alpha-service', 'Alpha Service', 'active', 'public', 'owner/alpha-service', false),
  ('beta-tool', 'Beta Tool', 'active', 'unlisted', 'owner/beta-tool', true),
  ('gamma-lib', 'Gamma Library', 'active', 'public', 'owner/gamma-lib', true);

-- 3. WIP=4 must fail
DO $$
BEGIN
  BEGIN
    INSERT INTO projects (slug, title, status, visibility)
    VALUES ('delta-extra', 'Delta Extra', 'active', 'private');
    RAISE EXCEPTION 'FAIL: WIP=4 insert should have failed';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
END;
$$;

-- 4. Visibility & masking checks on public_projects_v
DO $$
DECLARE
  v_count integer;
  v_masked text;
BEGIN
  SELECT count(*) INTO v_count FROM public_projects_v WHERE slug = 'beta-tool';
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL: unlisted project appeared in public_projects_v';
  END IF;

  SELECT repo_full_name INTO v_masked FROM public_projects_v WHERE slug = 'alpha-service';
  IF v_masked IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: show_repo_publicly=false did not mask repo_full_name';
  END IF;
END;
$$;

-- 5. Snooze >14d and >3x must fail
DO $$
DECLARE
  pid uuid;
BEGIN
  SELECT id INTO pid FROM projects WHERE slug = 'alpha-service';

  BEGIN
    UPDATE projects SET snoozed_until = now() + interval '15 days' WHERE id = pid;
    RAISE EXCEPTION 'FAIL: snooze >14 days should have failed';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;

  UPDATE projects SET snoozed_until = now() + interval '2 days' WHERE id = pid;
  UPDATE projects SET snoozed_until = now() + interval '3 days' WHERE id = pid;
  UPDATE projects SET snoozed_until = now() + interval '4 days' WHERE id = pid;

  BEGIN
    UPDATE projects SET snoozed_until = now() + interval '5 days' WHERE id = pid;
    RAISE EXCEPTION 'FAIL: 4th snooze should have failed';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
END;
$$;

-- 6. Future log timestamp clamps to now(); backdated substantive log does NOT reset snooze_count
DO $$
DECLARE
  pid uuid;
  eff timestamptz;
  sc integer;
  lmw timestamptz;
BEGIN
  SELECT id INTO pid FROM projects WHERE slug = 'alpha-service';

  INSERT INTO logs (project_id, external_id, source, summary, visibility, is_substantive, occurred_at)
  VALUES (pid, 'ext-future-1', 'code', 'Future commit test', 'public', true, now() + interval '30 days')
  RETURNING effective_at INTO eff;

  IF eff > now() THEN
    RAISE EXCEPTION 'FAIL: future effective_at was not clamped to now()';
  END IF;

  -- Re-snooze once after reset
  UPDATE projects SET snoozed_until = now() + interval '1 day' WHERE id = pid;
  SELECT snooze_count, last_meaningful_work_at INTO sc, lmw FROM projects WHERE id = pid;
  IF sc <> 1 THEN
    RAISE EXCEPTION 'FAIL: expected snooze_count=1 before backdated log, got %', sc;
  END IF;

  INSERT INTO logs (project_id, external_id, source, summary, visibility, is_substantive, occurred_at)
  VALUES (pid, 'ext-backdate-1', 'code', 'Backdated commit', 'private', true, now() - interval '10 days');

  SELECT snooze_count, last_meaningful_work_at INTO sc, lmw FROM projects WHERE id = pid;
  IF sc <> 1 THEN
    RAISE EXCEPTION 'FAIL: backdated substantive log unexpectedly reset snooze_count to %', sc;
  END IF;
END;
$$;

-- 7. Cross-project composite FK must fail
DO $$
DECLARE
  p_alpha uuid;
  p_gamma uuid;
  t_gamma uuid;
BEGIN
  SELECT id INTO p_alpha FROM projects WHERE slug = 'alpha-service';
  SELECT id INTO p_gamma FROM projects WHERE slug = 'gamma-lib';
  INSERT INTO tasks (project_id, title, status) VALUES (p_gamma, 'Gamma task', 'open') RETURNING id INTO t_gamma;

  BEGIN
    INSERT INTO logs (project_id, task_id, source, summary, visibility)
    VALUES (p_alpha, t_gamma, 'note', 'Cross-project task link', 'private');
    RAISE EXCEPTION 'FAIL: cross-project FK should have failed';
  EXCEPTION WHEN foreign_key_violation THEN
    NULL;
  END;
END;
$$;

-- 8. public_reader base table SELECT must fail (permission denied)
SET LOCAL ROLE public_reader;
DO $$
BEGIN
  BEGIN
    PERFORM 1 FROM projects LIMIT 1;
    RAISE EXCEPTION 'FAIL: public_reader should NOT be able to SELECT from projects';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  PERFORM count(*) FROM public_projects_v;
  PERFORM count(*) FROM public_logs_v;
END;
$$;

ROLLBACK;
