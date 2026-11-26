# StartupForge

A flight simulator for founders. Describe a startup idea and StartupForge builds its market, customers, investors and unit economics, then lets you run the company month by month. Alongside it, the Founder Gym gives short daily drills that train founder judgement.

## What you can do

- **Create a startup.** One description produces a market analysis, three customer personas, a business model with realistic unit economics, and five investors with their own theses and criteria.
- **Run it month by month.** Each month the game proposes moves written for your startup in its current state (with cost, odds and expected effect), and sometimes an unexpected event that forces a decision. Your team size limits how many moves you can make.
- **Talk to customers.** Interview the generated personas. They are polite and price-sensitive, and they don't flatter you into a false signal.
- **Raise money.** Chat with investors, then pitch formally. Decisions, cheque sizes, valuations and dilution follow from your real numbers. Offers can be accepted or declined, and they lapse.
- **Get a post-mortem.** A founder scorecard computed from what actually happened, with a written verdict.
- **Train in the Founder Gym.** Six drills (unit economics, spot the red flag, says vs means, prioritisation, Fermi market sizing, 30-word pitch) with XP, daily streaks, adaptive difficulty and a weekly league.

## How it works: the AI proposes, the engine decides

Nothing in the game is pre-written, but the numbers are not left to a language model either.

- **AI (Groq, Llama 3.3 70B)** writes everything specific to a startup: analysis, personas, investors, each month's moves and events, narration, and every Gym challenge.
- **Guardrails** clamp every number the AI proposes to a range that makes sense for the company's current state.
- **A deterministic engine** (`startupforge-backend/src/engine`) applies the moves: cash, CAC, conversion, churn, payroll, runway, valuations and investor decisions. Dashboard metrics are derived from stored state, so they cannot contradict each other. Luck comes from a seeded random generator, so the same choices on the same simulation give the same result, which keeps scores comparable.
- **Answer keys are computed or checked in code** wherever an answer is objectively right (for example, unit-economics drills are solved by the server, not the model).

## Project layout

```
startupforge-backend/    Express API, PostgreSQL, JWT cookie auth
  src/engine/            simulation engine (pure functions, unit tested)
  src/ai/                AI client (JSON mode + schema validation) and prompts
  src/db/                schema.sql, connection layer, all SQL (repo.js)
  src/gym/               Founder Gym games
  src/services/          simulation and gym logic
  src/routes/            HTTP routes and input validation
  test/                  engine tests + API tests on an embedded Postgres
startupforge-frontend/   Next.js 14 (App Router)
```

## Run it locally

You need Node 20+, a PostgreSQL database (Railway, Neon and Supabase all work; so does a local install) and a [Groq API key](https://console.groq.com/keys). Tables are created automatically the first time the API starts.

```bash
# 1. API
cd startupforge-backend
npm install
cp .env.example .env        # then fill in DATABASE_URL, JWT_SECRET, GROQ_API_KEY
npm run dev                 # http://localhost:5000

# 2. Web app (second terminal)
cd startupforge-frontend
npm install
cp .env.example .env.local  # NEXT_PUBLIC_API_URL=http://localhost:5000
npm run dev                 # http://localhost:3000
```

### Try the UI without a database or API key

```bash
cd startupforge-backend
CLIENT_ORIGIN=http://localhost:3000 npm run dev:mock   # API on :5055, embedded Postgres, canned AI
# and start the frontend with NEXT_PUBLIC_API_URL=http://localhost:5055
```

This mode is for UI development only: the "AI" returns the same fixed content every time and data is lost on restart.

## Tests

```bash
cd startupforge-backend
npm test
```

Covers the engine (determinism, metric consistency, guardrails, investor maths, scoring) and the API end to end (auth, ownership, a full simulation with events, pitching and offers, post-mortem, leaderboard, all six Gym games). Tests use an embedded Postgres (PGlite) and a stand-in AI, so they need no keys and no database server. To run the same suite through the production `pg` driver against a real server, set `TEST_DATABASE_URL` (that database is wiped first).

## Deploying

- **API:** any Node host (Railway, Render, Fly). Set `NODE_ENV=production`, `DATABASE_URL`, `JWT_SECRET`, `GROQ_API_KEY` and `CLIENT_ORIGIN` (your web app's URL). Set `DATABASE_SSL=true` if the database is reached over the public internet. In production the session cookie is `Secure; SameSite=None`, so the API must be served over HTTPS.
- **Web app:** Vercel or any Next.js host. Set `NEXT_PUBLIC_API_URL` to the API's URL at build time.

## Known limits

- Amounts are in Indian Rupees and investor cheque bands assume the Indian early-stage market.
- Streaks and the weekly league use UTC days.
- AI calls are rate-limited per user (30 a minute) and Gym challenges are capped at 60 a day per user to bound cost.

Built by Srivathsa.
