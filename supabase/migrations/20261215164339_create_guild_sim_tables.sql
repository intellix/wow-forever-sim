/*
# Guild Forge: character builds and sim timeline

1. New Tables
- `builds`
  - `id` (uuid, primary key)
  - `name` (text) — player-chosen label, e.g. "Hylo fire tinkering"
  - `character_name` (text) — two-part Armory name, e.g. "Lucenia-Stormsong"
  - `region` (text) — us / eu / kr / tw
  - `ruleset` (text) — pve / pvp / rp / rppvp / hardcore
  - `class_id` (int) — the game's class id used by the sim
  - `race` (text)
  - `level` (int)
  - `gear` (jsonb) — array of 17 slot entries { id, enchant }
  - `talents` (text) — the sim's talent string
  - `glyphs` (jsonb, nullable) — reserved for later use
  - `profession1`, `profession2` (text, nullable)
  - `notes` (text, nullable)
  - `created_at`, `updated_at` (timestamptz)
- `sim_runs`
  - `id` (uuid, primary key)
  - `build_id` (uuid, references builds, cascade delete)
  - `label` (text) — what changed, e.g. "Swapped ring to Signet of...")
  - `dps` (double precision) — average DPS result
  - `dps_low`, `dps_high` (double precision) — 95% confidence bounds
  - `iterations` (int)
  - `config` (jsonb) — full gear+talents snapshot used for the run
  - `result` (jsonb, nullable) — raw sim result for later inspection
  - `created_at` (timestamptz)

2. Security
- RLS enabled on both tables.
- This app is guild-shared and has no sign-in: data is intentionally shared
  across every member, so policies target `anon, authenticated` with USING (true)
  on a deny-by-default RLS baseline (no policies = no access).
- Grants: SELECT/INSERT/UPDATE/DELETE on both tables to anon + authenticated.
- `sim_runs_build_id_seq` grant is not needed: uuid primary keys have no sequence.

3. Notes
- `config` keeps a full snapshot per run so the timeline can restore any
  historical state, not just diffs.
- Cascade delete on build_id: removing a build removes its timeline.
*/

CREATE TABLE IF NOT EXISTS builds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  character_name text NOT NULL,
  region text NOT NULL DEFAULT 'us',
  ruleset text NOT NULL DEFAULT 'pve',
  class_id int NOT NULL DEFAULT 0,
  race text NOT NULL DEFAULT '',
  level int NOT NULL DEFAULT 60,
  gear jsonb NOT NULL DEFAULT '[]'::jsonb,
  talents text NOT NULL DEFAULT '',
  glyphs jsonb,
  profession1 text,
  profession2 text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sim_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  build_id uuid NOT NULL REFERENCES builds(id) ON DELETE CASCADE,
  label text NOT NULL DEFAULT '',
  dps double precision NOT NULL DEFAULT 0,
  dps_low double precision NOT NULL DEFAULT 0,
  dps_high double precision NOT NULL DEFAULT 0,
  iterations int NOT NULL DEFAULT 0,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE builds ENABLE ROW LEVEL SECURITY;
ALTER TABLE sim_runs ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON builds TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON sim_runs TO anon, authenticated;

DROP POLICY IF EXISTS "Guild can read builds" ON builds;
CREATE POLICY "Guild can read builds" ON builds FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Guild can create builds" ON builds;
CREATE POLICY "Guild can create builds" ON builds FOR INSERT TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Guild can update builds" ON builds;
CREATE POLICY "Guild can update builds" ON builds FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Guild can delete builds" ON builds;
CREATE POLICY "Guild can delete builds" ON builds FOR DELETE TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Guild can read sim runs" ON sim_runs;
CREATE POLICY "Guild can read sim runs" ON sim_runs FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Guild can create sim runs" ON sim_runs;
CREATE POLICY "Guild can create sim runs" ON sim_runs FOR INSERT TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Guild can update sim runs" ON sim_runs;
CREATE POLICY "Guild can update sim runs" ON sim_runs FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Guild can delete sim runs" ON sim_runs;
CREATE POLICY "Guild can delete sim runs" ON sim_runs FOR DELETE TO anon, authenticated USING (true);
