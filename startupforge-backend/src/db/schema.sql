-- StartupForge schema. Idempotent: safe to run on every boot.
-- Relational data lives in columns; AI-generated documents and engine state live in JSONB.

CREATE TABLE IF NOT EXISTS users (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name            text NOT NULL,
  email           text NOT NULL UNIQUE,
  password_hash   text NOT NULL,
  -- Founder Gym progress
  xp              integer NOT NULL DEFAULT 0,
  streak          integer NOT NULL DEFAULT 0,
  best_streak     integer NOT NULL DEFAULT 0,
  last_played_day text,                       -- YYYY-MM-DD (UTC)
  week_key        text,                       -- ISO week, e.g. 2026-W48
  weekly_xp       integer NOT NULL DEFAULT 0,
  games           jsonb NOT NULL DEFAULT '{}', -- per-game { played, totalScore, level, streakCorrect }
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS users_weekly_idx ON users (week_key, weekly_xp DESC);

CREATE TABLE IF NOT EXISTS startups (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name            text NOT NULL,
  description     text NOT NULL,
  industry        text NOT NULL,
  target_audience text NOT NULL,
  market          text NOT NULL DEFAULT 'India',
  funding_preset  text NOT NULL,
  market_analysis jsonb NOT NULL,
  economics       jsonb NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS startups_owner_idx ON startups (owner_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS personas (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  startup_id         uuid NOT NULL REFERENCES startups(id) ON DELETE CASCADE,
  position           integer NOT NULL,
  name               text NOT NULL,
  age                integer,
  occupation         text,
  income             text,
  pain_points        jsonb NOT NULL DEFAULT '[]',
  willingness_to_pay text,
  personality        text,
  objections         jsonb NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS personas_startup_idx ON personas (startup_id, position);

CREATE TABLE IF NOT EXISTS investors (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  startup_id       uuid NOT NULL REFERENCES startups(id) ON DELETE CASCADE,
  position         integer NOT NULL,
  name             text NOT NULL,
  firm             text,
  type             text NOT NULL,
  personality      text,
  thesis           text,
  red_flags        jsonb NOT NULL DEFAULT '[]',
  check_min        bigint NOT NULL,
  check_max        bigint NOT NULL,
  criteria         jsonb NOT NULL,            -- private: never sent to the client
  status           text NOT NULL DEFAULT 'not_pitched'
                   CHECK (status IN ('not_pitched','rejected','soft_pass','counter_offer','term_sheet','invested','declined')),
  pitch_count      integer NOT NULL DEFAULT 0,
  last_pitch_month integer,
  last_response    text,
  last_feedback    jsonb,
  offer            jsonb,                     -- { amount, preMoney, equity, month } while open
  invested         jsonb                      -- { amount, equity, month } once accepted
);
CREATE INDEX IF NOT EXISTS investors_startup_idx ON investors (startup_id, position);

CREATE TABLE IF NOT EXISTS simulations (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  startup_id   uuid NOT NULL UNIQUE REFERENCES startups(id) ON DELETE CASCADE,
  owner_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seed         text NOT NULL,
  horizon      integer NOT NULL DEFAULT 12,
  status       text NOT NULL DEFAULT 'active' CHECK (status IN ('active','failed','completed')),
  state        jsonb NOT NULL,                -- engine state (stocks)
  metrics      jsonb NOT NULL,                -- derived snapshot of state, for cheap reads
  pending_plan jsonb,                         -- this month's moves, kept server-side
  events       jsonb NOT NULL DEFAULT '{"negativeEvents":0,"recoveredAfterNegative":0}',
  post_mortem  jsonb,
  score        integer,
  turn         integer NOT NULL DEFAULT 0,    -- optimistic lock: two tabs can't play the same month
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS simulations_score_idx ON simulations (score DESC) WHERE status <> 'active';

CREATE TABLE IF NOT EXISTS simulation_months (
  simulation_id uuid NOT NULL REFERENCES simulations(id) ON DELETE CASCADE,
  month         integer NOT NULL,
  entry         jsonb NOT NULL,               -- moves, event, metrics snapshot, narrative
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (simulation_id, month)          -- a month can only ever be played once
);

CREATE TABLE IF NOT EXISTS pitches (
  id            bigserial PRIMARY KEY,
  simulation_id uuid NOT NULL REFERENCES simulations(id) ON DELETE CASCADE,
  investor_id   uuid NOT NULL REFERENCES investors(id) ON DELETE CASCADE,
  month         integer NOT NULL,
  score         double precision NOT NULL,
  decision      text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pitches_simulation_idx ON pitches (simulation_id, id);

CREATE TABLE IF NOT EXISTS chat_messages (
  id         bigserial PRIMARY KEY,
  startup_id uuid NOT NULL REFERENCES startups(id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('investor','persona')),
  target_id  uuid NOT NULL,                   -- investors.id or personas.id
  role       text NOT NULL CHECK (role IN ('user','assistant')),
  content    text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_messages_thread_idx ON chat_messages (startup_id, kind, target_id, id);

CREATE TABLE IF NOT EXISTS ai_usage (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day     date NOT NULL,                      -- UTC day
  units   integer NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);

CREATE TABLE IF NOT EXISTS gym_challenges (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game        text NOT NULL,
  level       integer NOT NULL,
  title       text,
  public      jsonb NOT NULL,                 -- what the player sees
  key         jsonb NOT NULL,                 -- answer key: never leaves the server
  result      jsonb,
  answered_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gym_challenges_owner_idx ON gym_challenges (owner_id, game, created_at DESC);
