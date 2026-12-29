# EDMO 360 Campaign Planner (MVP)

**Live Demo:** [https://ais-pre-omi7ixpjebeuq65nytumd6-1063099680836.asia-northeast1.run.app](https://ais-pre-omi7ixpjebeuq65nytumd6-1063099680836.asia-northeast1.run.app)

Campaign planning prototype for **Connected University** (fictional institution using `@example.edu` addresses only).

## Setup (3 Commands)

```bash
npm install
npm test
npm run dev
```

Open `http://localhost:3000`.

## Environment Variables (`.env.example`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | *(empty)* | Optional server-side API key for Gemini structured generation. When unset, the app uses `TemplateGenerator`. |
| `GEMINI_MODEL` | `gemini-4-hydrogen` | Model ID passed to `GeminiGenerator`. |
| `DB_PATH` | `./edmo.db` | SQLite database file path resolved via `resolveDbPath()` (tests pass `:memory:`). |
| `PORT` | `3000` | HTTP server port bound to `0.0.0.0`. |

---

## High-Level Design (HLD)

### System Context & Architecture

EDMO 360 Campaign Planner runs as a single Node.js 22 full-stack process (`server.ts`) serving both the REST API and the React SPA (via Vite middleware in dev, or built static files from `dist/` in production).

```
┌────────────────────────────────────────────────────────────────────────┐
│ Browser — React 19 + Vite + Tailwind CSS v4 SPA (src/)                 │
│  Brief  ──►  Recommendations  ──►  Drafts  ──►  Launch  ──►  Audit Log │
│  Sidebar role switcher: marketing / admissions (@example.edu)          │
└──────────────────────────────────┬─────────────────────────────────────┘
                                   │ HTTP JSON + X-User-Role / X-User-Name
                                   ▼
┌────────────────────────────────────────────────────────────────────────┐
│ Node.js 22 + Express Server (server.ts, server/app.ts)                 │
│  1. RBAC Middleware          (marketing allowed; admissions/missing 403)│
│  2. Zod Request Validation   (strict schemas on create/update routes)  │
│  3. Business Rules & Gates   (server/validation.ts)                    │
│     • Google Search limits   (headline ≤ 30, description ≤ 90)         │
│     • Guarantee claim filter (admission / job / placement promises)    │
│     • Registration consent   (email_consent === true)                  │
│     • Launch gate            (409 unless plan + every asset approved)  │
│  4. TextGenerator Strategy   (server/generator.ts)                     │
│     ├── TemplateGenerator    (offline deterministic fallback)          │
│     └── GeminiGenerator      (@google/genai Interactions API, JSON)    │
│  5. Persistence & Audit Log  (server/db.ts — node:sqlite)              │
└──────────────────────────┬─────────────────────────────────┬───────────┘
                           │                                 │ (optional)
                           ▼                                 ▼
              SQLite Database (./edmo.db)       Google Gemini API
              WAL mode, foreign keys ON         (when GEMINI_API_KEY set)
```

### End-to-End Campaign Lifecycle (State Machine)

```
  [POST /api/briefs]
         │
         ▼
   ┌───────────┐   generate recommendations   ┌──────────────────┐
   │   draft   │ ◄─────────────────────────── │ 5 Channel Options│
   └─────┬─────┘    (resets plan if re-run)   └──────────────────┘
         │  approve plan (≥ 1 channel selected)
         ▼
  ┌──────────────┐   generate drafts (1 ad/channel + 1 landing + 1 form)
  │plan_approved │ ◄────────────────────────────────────────────┐
  └──────┬───────┘                                              │
         │  approve every asset (422 if any check fails)        │ edit/regenerate
         │  confirm & launch (409 if any asset pending/invalid) │ resets asset to draft
         ▼                                                      │ & brief to plan_approved
    ┌──────────┐ ───────────────────────────────────────────────┘
    │ launched │   lists "What Went Live" + UTC launch timestamp
    └──────────┘
```

### Core Design Principles

1. **Server-side authority:** Role checks (`403`), compliance validation (`422`), plan approval (`400`), and launch gating (`409`) are all enforced in Express—not just hidden in the UI.
2. **Swappable text generation:** Generation sits behind the `TextGenerator` interface so offline testing works out of the box and Gemini can be enabled with a single env var without touching route or UI code.
3. **Fail-loud LLM errors:** When `GEMINI_API_KEY` is unset, `TemplateGenerator` is selected. When a key *is* configured, upstream Gemini errors propagate (`502`) rather than silently falling back to template copy.
4. **Full traceability:** Every creation, plan edit, plan approval, draft generation, edit, regeneration, compliance block, approval, launch block, and launch writes a timestamped audit entry.

---

## Low-Level Design (LLD)

### Module Layout

```
server.ts                 Entry point; mounts Vite dev middleware or static dist/, logs DB path
server/
  app.ts                  Express app factory createApp({ dbPath, seed, generator }), RBAC, REST routes
  db.ts                   node:sqlite setup, resolveDbPath(), schema DDL, mappers, audit logger, seed data
  generator.ts            TextGenerator interface, TemplateGenerator, GeminiGenerator, createGenerator()
  validation.ts           validateAssetContent(), evaluateLaunchGate(), regex & length rules
shared/
  types.ts                Shared TypeScript contracts for briefs, recommendations, assets, validation, audit logs
src/
  App.tsx                 Shell layout, 3-zone top bar, campaign sidebar, role header switcher, Unauthorized view
  api.ts                  Typed fetch client attaching X-User-Role and X-User-Name headers + ApiError class
  components/
    BriefView.tsx         Brief create/edit form + planning benchmark sidebar
    RecommendationsView.tsx 5-channel mix table, checkboxes, editable budgets, goal attainment bar
    DraftsView.tsx        Split asset list + typed editors (AdCopy, LandingPage + preview, RegistrationForm)
    LaunchView.tsx        Approval checklist, inline confirmation step, post-launch "What Went Live" list
    AuditLogView.tsx      Campaign/all-campaigns scope switch, action filters, search, UTC monospace table
tests/
  app.test.ts             14 Node test-runner integration tests using isolated :memory: SQLite DBs
```

### Database Schema (`./edmo.db`, `node:sqlite`)

Foreign keys are enabled (`PRAGMA foreign_keys = ON`), WAL mode is enabled for file-backed DBs (`PRAGMA journal_mode = WAL`), and all SQL statements use bound `?` parameters.

| Table | Columns | Notes |
| --- | --- | --- |
| `briefs` | `id` (PK), `event_type`, `program`, `title`, `event_datetime`, `audience`, `registration_goal`, `paid_budget`, `status` (`draft` \| `plan_approved` \| `launched`), `launched_at` (nullable), `created_by`, `created_at`, `updated_at` | Root campaign entity. |
| `recommendations` | `id` (PK), `brief_id` (FK → `briefs.id` CASCADE), `channel`, `audience`, `reason`, `budget`, `cpr`, `estimated_registrations`, `selected` (0/1) | 5 rows generated per brief (`Meta`, `LinkedIn`, `Google Search`, `Retargeting`, `Email`). |
| `assets` | `id` (PK), `brief_id` (FK → `briefs.id` CASCADE), `asset_type` (`ad_copy` \| `landing_page` \| `registration_form`), `channel` (nullable), `title`, `content_json`, `status` (`draft` \| `approved`), `generator_source` (`template` \| `gemini`), `updated_at`, `approved_at`, `approved_by` | `content_json` holds typed `AdCopyContent`, `LandingPageContent`, or `RegistrationFormContent`. Live validation runs on read via `mapAsset()`. |
| `audit_logs` | `id` (PK), `timestamp` (ISO UTC), `user_name`, `user_role`, `action`, `brief_id` (nullable FK → `briefs.id` SET NULL), `details` | Append-only event log. |

### REST API Contract

All `/api/*` endpoints pass through RBAC middleware requiring `X-User-Role: marketing`. Requests with `admissions` or missing/other roles receive **HTTP `403`** with `{ error: "Unauthorized: ..." }`.

| Method & Path | Purpose | Request / Validation | Responses |
| --- | --- | --- | --- |
| `GET /api/meta` | Active generator mode, model, institution, user | — | `200` |
| `GET /api/briefs` | List campaign briefs with recommendation/asset counts | — | `200` |
| `POST /api/briefs` | Create brief; logs `brief_created` | Zod `createBriefSchema` | `201` `BriefDetail`, `400` |
| `GET /api/briefs/:id` | Load brief + recommendations + validated assets + launch check + audit logs | Valid numeric ID | `200` `BriefDetail`, `400`, `404` |
| `PUT /api/briefs/:id` | Update brief fields; logs `brief_updated` | Zod `createBriefSchema` | `200` `BriefDetail`, `400`, `404` |
| `POST /api/briefs/:id/recommendations/generate` | Generate 5 channel options; resets `plan_approved` → `draft`; logs `recommendations_generated` | — | `200`, `404`, `502` |
| `PUT /api/briefs/:id/recommendations` | Update `selected` and `budget`; recomputes `estimated_registrations`; logs `plan_updated` | Zod `updateRecommendationsSchema` | `200`, `400`, `404` |
| `POST /api/briefs/:id/recommendations/approve` | Approve plan (`≥ 1` selected channel); logs `plan_approved` | Requires ≥ 1 selected | `200`, `400`, `404` |
| `POST /api/briefs/:id/drafts/generate` | Generate 1 ad per selected channel + 1 landing page + 1 reg form; logs `drafts_generated` | Requires `status !== 'draft'` | `200`, `400`, `404`, `502` |
| `PUT /api/assets/:assetId` | Edit asset; resets asset to `draft` (and `launched` brief to `plan_approved`); logs `asset_edited` | Type-matched content Zod schema | `200`, `400`, `404` |
| `POST /api/assets/:assetId/regenerate` | Regenerate single asset via `TextGenerator`; resets to `draft`; logs `asset_regenerated` | Optional `{ variant }` | `200`, `404`, `502` |
| `POST /api/assets/:assetId/approve` | Validate asset server-side and approve; logs `asset_approved` or `approval_blocked` | `validateAssetContent()` | `200`, `404`, `422` `{ errors[] }` |
| `POST /api/briefs/:id/launch` | Verify launch gate and mark launched; logs `campaign_launched` or `launch_blocked` | `evaluateLaunchGate()` | `200`, `404`, `409` `{ blockers[] }` |
| `GET /api/audit-logs` | Query audit history | Optional `brief_id`, `action`, `q` | `200` |

### Text Generation Interface (`server/generator.ts`)

```ts
export interface TextGenerator {
  readonly mode: 'gemini' | 'template';
  readonly model: string;
  generateRecommendations(brief: Brief): Promise<GeneratedRecommendationDraft[]>;
  generateAdCopy(brief: Brief, channel: ChannelKey, variantSeed?: number): Promise<AdCopyContent>;
  generateLandingPage(brief: Brief, variantSeed?: number): Promise<LandingPageContent>;
  generateRegistrationForm(brief: Brief, variantSeed?: number): Promise<RegistrationFormContent>;
}
```

- **`TemplateGenerator`** — Deterministic offline generator producing 5 channel recommendations, channel-tailored copy variants, and compliant landing page / registration form payloads using `@example.edu` contact emails.
- **`GeminiGenerator`** — Uses `@google/genai` `ai.interactions.create()` with `store: false`, `system_instruction`, and JSON Schema `response_format` (`type: 'text'`, `mime_type: 'application/json'`). Clamps Google Search copy to 30/90 chars, forces `email_consent: true`, and constrains contact emails to `@example.edu`.
- **`calcEstimatedRegistrations()`** — Paid channels use `Math.round(budget / cpr)`. `Email` adds an owned CRM baseline (`Math.max(12, Math.round(goal * 0.22))`) plus any paid increment.

### Server-Side Compliance & Launch Gate (`server/validation.ts`)

- **Google Search length checks:** `headline` required and `≤ 30` chars; `description` required and `≤ 90` chars (trimmed length).
- **Prohibited guarantee claims (all asset text fields):** Recursively collects every string field across `ad_copy`, `landing_page`, and `registration_form` and checks regex patterns for guaranteed/assured/promised/100% admission, acceptance, enrollment, seat, job, placement, career, hire, or salary claims.
- **Email consent check:** `registration_form` requires `email_consent === true`.
- **Launch gate (`evaluateLaunchGate`):** Ready only when `brief.status !== 'draft'`, `assets.length > 0`, every asset has `status === 'approved'`, and every asset passes `validateAssetContent()`.

### Frontend State & Safety Notes

- **Asset editor sync (`DraftsView.tsx`):** Editor draft state is keyed as `{ assetId, content }` and resolved synchronously against `activeAsset.id`, preventing stale content shapes from rendering when switching between `ad_copy`, `landing_page`, and `registration_form`.
- **Launch confirmation (`LaunchView.tsx`):** Clicking **Launch Campaign** opens an inline confirmation bar (`Confirm & Launch` / `Cancel`) when ready; once launched, the checklist heading changes to **What Went Live**.
- **Access denial (`App.tsx`):** When the user switches to `admissions`, the app actually calls the API with `X-User-Role: admissions` and displays the **Unauthorized** state returned by the server.

### Automated Verification (`tests/app.test.ts`)

Run with `npm test` (14 tests against isolated `:memory:` SQLite databases, plus 1 file-backed persistence test):

1. Brief creation validation (required fields, invalid numbers)
2. SQLite persistence across database close and reopen
3. 4–6 recommendations generated + budget-to-registration recalculation
4. Plan approval gate (blocks drafts before approval and blocks empty selection)
5. Draft generation counts (1 ad per selected channel, 1 landing page, 1 form)
6. Editing or regenerating an approved asset resets status to `draft`
7. Google Search headline boundary (`30` passes, `31` returns `422`)
8. Google Search description boundary (`90` passes, `91` returns `422`)
9. Guarantee claim blocking on both ad copy and landing pages (`422`)
10. Missing `email_consent` blocking registration form approval (`422`)
11. Launch gate blocking partial approval (`409`), allowing full approval (`200`), and re-blocking after edit (`409`)
12. RBAC blocking `admissions` and missing roles across API routes (`403`)
13. Audit log completeness (user, role, UTC timestamp, action) across edits, blocks, approvals, and launch
14. `@example.edu`-only email hygiene in generated landing page and form payloads

---

## Key Decisions

- **Node 22 built-in `node:sqlite`** provides zero-config file persistence (`./edmo.db`) without native build steps and keeps integration tests fast with `:memory:`.
- **Single `TextGenerator` interface** swaps cleanly between offline `TemplateGenerator` and server-side `GeminiGenerator`, never silently hiding errors when a key is configured.
- **Explicit edit resets** ensure any change to an approved (or launched) asset must pass compliance checks and approval again before relaunching.
- **Inline confirmation step** before simulated launch avoids blocking browser dialogs (`window.confirm`) and clearly separates preview from launch.

## What I Would Build Next

1. Replace header-based role switching with real authentication and signed sessions.
2. Add the optional natural-language campaign chat panel with explicit confirm buttons before approvals and launch.
3. Add channel-specific validation limits for Meta and LinkedIn plus multi-user review comments.
4. Connect ad-platform and email export adapters behind approval hooks.

## AI Usage Note

Built with AI assistance to scaffold the Express + React + SQLite application, write the compliance validator and `TemplateGenerator` / `GeminiGenerator` implementations, fix the draft-switching state bug, document the HLD/LLD, and expand the 14-test verification suite covering every assignment requirement. All requirements, edge cases, and test assertions were reviewed and verified against the assignment brief.