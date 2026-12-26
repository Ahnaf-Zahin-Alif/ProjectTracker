-- Now · Ahnaf v3.1 PostgreSQL Schema, Views, Triggers, and Role Isolation
-- Run as DB owner (NOT via Neon Console/API/CLI for public_reader creation).
-- Replace __PUBLIC_READER_PASSWORD__ before running in a target environment.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]*$'),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  description text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'shipped', 'paused')),
  visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('public', 'unlisted', 'private')),
  repo_full_name text NULL CHECK (repo_full_name IS NULL OR repo_full_name ~ '^[^/\s]+/[^/\s]+$'),
  show_repo_publicly boolean NOT NULL DEFAULT false,
  auto_publish_commits boolean NOT NULL DEFAULT false,
  live_url text NULL CHECK (live_url IS NULL OR live_url ~ '^https://'),
  dropped_reason text NULL,
  blocker_note text NULL,
  snoozed_until timestamptz NULL,
  snooze_count integer NOT NULL DEFAULT 0 CHECK (snooze_count >= 0 AND snooze_count <= 3),
  due_at timestamptz NULL,
  last_meaningful_work_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'dropped')),
  dropped_reason text NULL,
  due_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, id)
);

CREATE TABLE IF NOT EXISTS logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  task_id uuid NULL,
  external_id text NULL UNIQUE,
  source text NOT NULL CHECK (source IN ('code', 'note')),
  summary text NOT NULL CHECK (char_length(summary) BETWEEN 1 AND 500),
  visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('public', 'private')),
  is_substantive boolean NOT NULL DEFAULT true,
  occurred_at timestamptz NULL,
  effective_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT logs_project_task_fk
    FOREIGN KEY (project_id, task_id)
    REFERENCES tasks (project_id, id)
    ON DELETE SET NULL (task_id)
);

CREATE TABLE IF NOT EXISTS sync_state (
  name text PRIMARY KEY,
  locked_until timestamptz NULL,
  locked_by text NULL,
  last_synced_at timestamptz NULL,
  last_error text NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO sync_state (name) VALUES ('github_activity')
ON CONFLICT (name) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_projects_visibility_status ON projects (visibility, status);
CREATE INDEX IF NOT EXISTS idx_tasks_project_status ON tasks (project_id, status);
CREATE INDEX IF NOT EXISTS idx_logs_project_effective ON logs (project_id, effective_at DESC);
CREATE INDEX IF NOT EXISTS idx_logs_public_effective ON logs (effective_at DESC) WHERE visibility = 'public';

-- ---------------------------------------------------------------------------
-- 2. Triggers & Integrity Invariants
-- ---------------------------------------------------------------------------

-- Max 3 active projects globally (serialized via transaction advisory lock).
CREATE OR REPLACE FUNCTION enforce_wip_limit()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  active_count integer;
BEGIN
  IF NEW.status = 'active' THEN
    PERFORM pg_advisory_xact_lock(hashtext('project_wip_cap'));
    SELECT count(*) INTO active_count
    FROM projects
    WHERE status = 'active'
      AND id <> NEW.id;

    IF active_count >= 3 THEN
      RAISE EXCEPTION 'WIP limit exceeded: maximum 3 active projects allowed'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_wip_limit ON projects;
CREATE TRIGGER trg_enforce_wip_limit
  BEFORE INSERT OR UPDATE OF status ON projects
  FOR EACH ROW
  EXECUTE FUNCTION enforce_wip_limit();

-- Snooze cap: max 3 snoozes before substantive forward progress, max 14 days ahead.
CREATE OR REPLACE FUNCTION enforce_snooze_cap()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.snoozed_until IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.snoozed_until IS DISTINCT FROM OLD.snoozed_until) THEN
    IF NEW.snoozed_until <= now() OR NEW.snoozed_until > now() + interval '14 days' THEN
      RAISE EXCEPTION 'Invalid snoozed_until: must be in the future and at most 14 days ahead'
        USING ERRCODE = 'check_violation';
    END IF;

    IF TG_OP = 'UPDATE' THEN
      IF OLD.snooze_count >= 3 THEN
        RAISE EXCEPTION 'Snooze limit reached: maximum 3 snoozes without substantive progress'
          USING ERRCODE = 'check_violation';
      END IF;
      NEW.snooze_count := OLD.snooze_count + 1;
    ELSE
      NEW.snooze_count := 1;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_snooze_cap ON projects;
CREATE TRIGGER trg_enforce_snooze_cap
  BEFORE INSERT OR UPDATE OF snoozed_until ON projects
  FOR EACH ROW
  EXECUTE FUNCTION enforce_snooze_cap();

-- Clamp log effective_at to now() so future timestamps cannot poison staleness.
CREATE OR REPLACE FUNCTION clamp_log_effective_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.effective_at := LEAST(COALESCE(NEW.occurred_at, now()), now());
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_clamp_log_effective_at ON logs;
CREATE TRIGGER trg_clamp_log_effective_at
  BEFORE INSERT ON logs
  FOR EACH ROW
  EXECUTE FUNCTION clamp_log_effective_at();

-- Advance last_meaningful_work_at monotonically; reset snooze_count ONLY if it moved forward.
CREATE OR REPLACE FUNCTION advance_project_meaningful_work()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.is_substantive THEN
    UPDATE projects
    SET
      snooze_count = CASE
        WHEN last_meaningful_work_at IS NULL OR NEW.effective_at > last_meaningful_work_at
          THEN 0
        ELSE snooze_count
      END,
      last_meaningful_work_at = GREATEST(
        COALESCE(last_meaningful_work_at, NEW.effective_at),
        NEW.effective_at
      ),
      updated_at = now()
    WHERE id = NEW.project_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_advance_project_meaningful_work ON logs;
CREATE TRIGGER trg_advance_project_meaningful_work
  AFTER INSERT ON logs
  FOR EACH ROW
  EXECUTE FUNCTION advance_project_meaningful_work();

-- ---------------------------------------------------------------------------
-- 3. Public Read-Only Views (security_invoker = false, explicit column allowlist)
--    Omits: id, external_id, dropped_reason, blocker_note, snoozed_until, due_at
-- ---------------------------------------------------------------------------

CREATE OR REPLACE VIEW public_projects_v
WITH (security_invoker = false)
AS
SELECT
  p.slug,
  p.title,
  p.description,
  p.status,
  CASE
    WHEN p.show_repo_publicly AND p.repo_full_name IS NOT NULL
      THEN p.repo_full_name
    ELSE NULL
  END AS repo_full_name,
  CASE
    WHEN p.show_repo_publicly AND p.repo_full_name IS NOT NULL
      THEN 'https://github.com/' || p.repo_full_name
    ELSE NULL
  END AS repo_url,
  p.live_url,
  p.last_meaningful_work_at,
  COALESCE(m.done_count, 0) AS milestones_done,
  COALESCE(m.open_count, 0) AS milestones_open,
  COALESCE(m.dropped_count, 0) AS milestones_dropped,
  CASE
    WHEN COALESCE(m.done_count, 0) + COALESCE(m.open_count, 0) = 0
      THEN NULL
    ELSE ROUND(
      (COALESCE(m.done_count, 0)::numeric * 100.0)
      / (COALESCE(m.done_count, 0) + COALESCE(m.open_count, 0))
    )::integer
  END AS progress_pct
FROM projects p
LEFT JOIN (
  SELECT
    project_id,
    count(*) FILTER (WHERE status = 'done')::integer AS done_count,
    count(*) FILTER (WHERE status = 'open')::integer AS open_count,
    count(*) FILTER (WHERE status = 'dropped')::integer AS dropped_count
  FROM tasks
  GROUP BY project_id
) m ON m.project_id = p.id
WHERE p.visibility = 'public';

CREATE OR REPLACE VIEW public_logs_v
WITH (security_invoker = false)
AS
SELECT
  p.slug AS project_slug,
  p.title AS project_title,
  l.source,
  l.summary,
  l.is_substantive,
  l.effective_at
FROM logs l
JOIN projects p ON p.id = l.project_id
WHERE p.visibility = 'public'
  AND l.visibility = 'public';

-- ---------------------------------------------------------------------------
-- 4. Least-Privilege Role Isolation (public_reader)
--    DO NOT grant neon_superuser, DO NOT grant ON ALL TABLES.
-- ---------------------------------------------------------------------------

REVOKE ALL ON TABLE projects, tasks, logs, sync_state FROM PUBLIC;
REVOKE ALL ON TABLE public_projects_v, public_logs_v FROM PUBLIC;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'public_reader') THEN
    -- Operator MUST replace password out-of-band via ALTER ROLE immediately after provisioning.
    CREATE ROLE public_reader LOGIN PASSWORD '__PUBLIC_READER_PASSWORD__';
  END IF;
END;
$$;

-- Ensure public_reader cannot accidentally inherit elevated roles or base table privileges.
REVOKE ALL ON TABLE projects, tasks, logs, sync_state FROM public_reader;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM public_reader;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE SELECT ON TABLES FROM public_reader;

GRANT USAGE ON SCHEMA public TO public_reader;
GRANT SELECT ON public_projects_v, public_logs_v TO public_reader;

-- Reminder: operator also runs once as DB owner:
--   GRANT CONNECT ON DATABASE current_database() TO public_reader;

COMMIT;
