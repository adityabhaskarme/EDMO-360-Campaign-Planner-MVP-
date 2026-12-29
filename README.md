# EDMO 360 Campaign Planner (MVP)

Campaign planning prototype for **Connected University** (fictional institution using `@example.edu` addresses only).

## Setup (3 Commands)

```bash
npm install
npm test
npm run dev
```

Open `http://localhost:3000`.

## Architecture Sketch

```
Browser (React + Vite SPA)
   │  X-User-Role / X-User-Name headers
   ▼
Express API (server.ts / server/app.ts)
   ├── RBAC middleware        (marketing = full access, admissions/missing = 403)
   ├── Validation engine      (server/validation.ts — 30/90 limits, guarantee claims, email_consent)
   ├── Launch gate            (server/validation.ts — blocks 409 until every asset is approved)
   ├── TextGenerator          (server/generator.ts)
   │     ├── TemplateGenerator (offline default)
   │     └── GeminiGenerator   (@google/genai Interactions API, GEMINI_API_KEY env var)
   └── SQLite store           (server/db.ts — node:sqlite at ./edmo.db)
```

## Data Model (`./edmo.db`)

- `briefs` — `event_type`, `program`, `title`, `event_datetime`, `audience`, `registration_goal`, `paid_budget`, `status` (`draft` | `plan_approved` | `launched`), `launched_at`, `created_by`, timestamps.
- `recommendations` — 5 channel rows (`Meta`, `LinkedIn`, `Google Search`, `Retargeting`, `Email`) with `audience`, `reason`, `budget`, `cpr`, `estimated_registrations`, `selected`.
- `assets` — per-channel `ad_copy`, 1 `landing_page`, and 1 `registration_form`, storing `content_json`, `status` (`draft` | `approved`), `generator_source`, approval metadata.
- `audit_logs` — `timestamp`, `user_name` (`@example.edu`), `user_role`, `action`, `brief_id`, `details`.

## Environment Variables (`.env.example`)

- `GEMINI_API_KEY` — optional server-side key for Gemini (`gemini-4-hydrogen`). Unset uses `TemplateGenerator`.
- `GEMINI_MODEL` — defaults to `gemini-4-hydrogen`.
- `DB_PATH` — defaults to `./edmo.db`.
- `PORT` — defaults to `3000`.

## Key Decisions

- **Node 22 built-in `node:sqlite`** gives zero-config file persistence (`./edmo.db`) without native build steps and keeps tests fast with `:memory:`.
- **Single `TextGenerator` interface** swaps cleanly between offline `TemplateGenerator` and server-side `GeminiGenerator`, never silently hiding errors when a key is configured.
- **Server-side enforcement** for RBAC (`403`), compliance checks (`422`), plan approval (`400`), and launch gate (`409`); editing or regenerating an approved asset resets it to `draft` and re-blocks launch.
- **Confirmation step before launch** prevents accidental simulated launches and switches the checklist to **What Went Live** once launched.

## What I Would Build Next

1. Replace header-based role switching with real authentication and signed sessions.
2. Add the optional natural-language campaign chat panel with explicit confirm buttons before approvals and launch.
3. Add channel-specific validation limits for Meta and LinkedIn plus multi-user draft comments.
4. Connect ad-platform and email export adapters behind approval hooks.

## AI Usage Note

Built with AI assistance to scaffold the Express + React + SQLite application, write the compliance validator and `TemplateGenerator` / `GeminiGenerator` implementations, and expand the 14-test verification suite covering every assignment requirement. All requirements, edge cases, and test assertions were reviewed and verified against the assignment brief.