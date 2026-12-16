/*
# Add rotation to builds

1. Modified Tables
- `builds`
  - `rotation` (jsonb, nullable) — the character's rotation rules as built
    in the Rotation section: prepull casts plus a priority list of
    "cast X when Y" rules. Null/empty means "use the selected preset".

2. Security
- No change: RLS and existing grants already cover new nullable columns on
  `builds` for `anon` + `authenticated` (SELECT/INSERT/UPDATE/DELETE).

3. Notes
- Stored as JSONB because the shape is defined by the frontend's rotation
  model and evolves with it; no SQL-side constraints needed.
- Nullable with no default so existing saved builds keep working as-is.
*/

ALTER TABLE builds ADD COLUMN IF NOT EXISTS rotation jsonb;
