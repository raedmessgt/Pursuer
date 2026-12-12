# PURSUER — Backend

Status: API, validation, Dubai daily selection and Oriane ingestion are implemented. The three BRIEF candidates are resolved to real Oriane records. **No production catalog is published yet**: `data/` stays empty until human relevance review and two-phone playback checks pass (see Blockers). A labeled dev-fixture mode serves the real but unverified records for frontend work.

PURSUER turns short videos into a navigable curiosity graph. The backend serves curated, attributed clips and verified question links. The frontend owns navigation, trail sharing and rendering.

## Scope and sources

Work in `backend/` on `feat/backend`. Root [BRIEF.md](../BRIEF.md), [AGENTS.md](../AGENTS.md) and [media skill](../.agents/skills/pursuer-media/SKILL.md) govern this implementation. Do not change the shared contract without team agreement.

## Recommended architecture

Node.js 22+, TypeScript, Fastify 5, Zod 4 runtime validation, Vitest, and a durable JSON catalog in `data/` committed only where provider terms permit. Keep Oriane ingestion separate from the read API. No live provider calls on the demo request path. If deployment requires mutable shared storage, use a persistent database or versioned catalog artifact; retain previous clips across releases. Do not cache or redistribute media unless permitted.

```text
backend/
  src/server.ts            listen; loads + validates catalog first
  src/app.ts               buildApp({ catalog, corsOrigins, now }) for tests
  src/config.ts            PORT, HOST, CORS_ORIGINS, CATALOG_DIR
  src/domain/clip.ts       strict v1 Clip schema
  src/content/validate.ts  duplicates, dangling/self links, daily refs
  src/content/daily.ts     Asia/Dubai date, schedule + rotation fallback
  src/content/catalog.ts   read-only in-memory catalog
  src/content/embed.ts     permalink -> official embed player URL
  src/providers/oriane.ts  POST /rest/contents/search client (ingestion/discovery only)
  src/discovery/           offline Phases 1-4 discovery, recommendations and curiosity libraries
  src/routes/clips.ts      GET /api/daily, GET /api/clips/:id
  scripts/ingest.ts        fetch | status | draft | publish
  scripts/validate.ts      validate data/ catalog
  ingest/graph.json        curation plan + human review gates
  ingest/evidence/         raw Oriane responses (gitignored, private)
  data/clips.json          published catalog (created by publish)
  data/daily.json          { schedule: {date: id}, rotation: [id] }
  fixtures/dev/            DEV ONLY: unverified catalog marked devFixture
  tests/                   synthetic fixtures are test-only
```

Ingestion (`npm run ingest -- <cmd>`, needs `ORIANE_API_KEY`):

1. `fetch` calls Oriane `POST https://connect.oriane.xyz/rest/contents/search` (Bearer key). Each node resolves by `platformId` (Oriane stores the Instagram shortcode and the TikTok video ID there), or by a pinned `orianeId` once set in `ingest/graph.json`. Exact lookups use the `default` projection (adds transcript and on-screen text). Raw responses go to `ingest/evidence/`.
2. `status` prints resolved IDs, the embed URL to open on each phone, thumbnail and transcript presence, and edge review state.
3. Human review in `ingest/graph.json`: set `edges[].verified=true` with a quoted `evidence`, add phone names to `nodes[].playbackVerifiedOn`.
4. `draft` (development only) writes the same records to `fixtures/dev/` marked `"devFixture": true`, skipping only the human relevance and playback gates. Production mode refuses that file.
5. `publish [--date YYYY-MM-DD]` refuses unless every node resolves to exactly one Oriane video with views, thumbnail and title, every edge is verified with evidence and every node played on 2 phones. It merges into `data/clips.json` (old clips are never removed), schedules the root for the Dubai date, and validates the whole catalog before writing.

Oriane search results contain no playable media URL or permalink (`media[]` has type, duration, caption, transcript only). Playback is therefore `kind: "embed"` using the official players: Instagram `/{reel|p}/{code}/embed/`, TikTok Embed Player `https://www.tiktok.com/player/v1/{id}`, YouTube `/embed/{id}`.

## Discovery engine — Phases 1 to 4 (offline libraries)

`src/discovery/` implements the discovery pipeline, recommendations ranker, curiosity engine and feedback scoring hooks as isolated TypeScript libraries. They are **not wired** into `GET /api/daily`, `GET /api/clips/:id` or any public/demo request path, and they do not change the v1 `Clip` contract.

Implemented behavior:

1. Deterministic intent normalization and multi-query planning without an LLM call. Generic question phrasing such as "what happens" is stripped so provider searches target core topic terms first (for example, "wind tunnel").
2. Cheap multi-channel Oriane searches using `basic` projection: caption, transcript and on-screen text, each with flat `includesExactly` and `includesFuzzy` conditions in one field filter. This keeps query trees within Oriane's maximum nesting depth of two. Transcript absence is normal; the pipeline never assumes transcript text exists.
3. Balanced text-channel budget allocation. Caption, transcript and on-screen text receive weighted row allocations before execution (default shares 50/25/25, configurable through `DiscoveryEngineOptions.channelBudgetShares`), so caption-first planning cannot starve the other channels at typical budgets.
4. Optional visual similarity search when budgeted: create a reusable text asset with `POST /rest/assets`, then search with the `visualSimilarity` filter.
5. Deduplication by stable Oriane content ID across channels, then one batched top-K detail fetch using `default` projection.
6. Eligibility, quality and safety filtering before ranking. Filters reject non-videos, missing metadata, missing view counts or thumbnails, unsafe text matches and low-quality candidates.
7. Lexical reranking plus MMR diversity selection for search results, a short evidence excerpt where available, and a per-result explanation.
8. `recommendations.ts`: pure offline follow-up ranking with configurable component weights. Defaults are the approved `45/30/15/5/5` weights for relevance, quality, freshness, creator diversity and novelty. Greedy deterministic selection makes diversity and novelty sensitive to earlier picks.
9. `curiosity.ts`: deterministic rabbit-hole branch planning from a seed v1 clip plus trail context. `CuriosityEngine` uses `DiscoveryEngine` as an offline library, splits the caller's credit budget across branches, suppresses repeat trail questions and already-seen IDs, and returns branch candidates rather than catalog clips.
10. Offline feedback signal types (`positive`, `negative`, `irrelevant`, `seen`, `hide_creator`, `hide_platform`) and scoring hooks are pure per-call inputs. There is no user-profile, session or feedback persistence in the v1 catalog.
11. Playback URLs are derived official embed URLs and are always marked `verification: "unverified"`. They are discovery candidates, distinct from published catalog clips, until human relevance and two-phone playback review.
12. Safeguards: TTL response caching, request timeouts, a concurrency cap, provider `metadata.creditsConsumed` accounting, per-search credit budget checks and partial-failure warnings. Budget enforcement reserves Oriane's measured worst-case costs before launch (`limit * 2` credits for basic rows, `topK * 24` for default detail rows and `2` for asset creation), caps row counts to the remaining budget and stops later queries when exhausted.

The exact public API is still a proposal, not an implementation commitment:

| Proposed endpoint | Purpose | Status |
| --- | --- | --- |
| `GET /api/search` | Intent search over discovery candidates | Proposal only; no route |
| `POST /api/recommendations` | Recommend follow-up candidates for a clip/question | Proposal only; offline ranker implemented, no route |
| `POST /api/curiosity` | Turn a viewer question into a constrained discovery plan | Proposal only; offline curiosity engine implemented, no route |
| `POST /api/feedback` | Record explicit relevance/quality feedback | Proposal only; offline signal types/hooks implemented, no route or storage |

Every candidate remains separate from the verified published catalog until human review passes. Do not wire these libraries into the demo request path without a new Product-approved contract.

## Discovery benchmark — Phase 5

`src/benchmark/` is an offline evaluation harness for the discovery pipeline. It is not wired into any route and does not change the v1 `Clip` contract.

- `npm run benchmark` (needs `ORIANE_API_KEY`) runs 22 diverse benchmark intents against the live Oriane API with one combined multi-channel basic search per intent (query depth kept at 2, the provider maximum).
- Raw Oriane responses are cached per query in `benchmark/cache/` (gitignored, private evidence). All four rankers — `raw-oriane`, `lexical`, `lexical-mmr`, `multichannel-mmr` — evaluate on the identical fetched candidates, so comparisons are never confounded by provider spend, and re-running the ranking side costs zero credits.
- Total live spend is hard-capped at 600 credits: worst-case cost (`limit * 2` per basic search) is reserved before every fetch and the run stops early rather than crossing the cap. Actual spend is summed from provider `metadata.creditsConsumed`.
- Outputs: `benchmark/report.md` (aggregate latency, exact credits, duplicate rate, playback eligibility, ranker overlap) and `benchmark/labelling.jsonl` (one row per unique video per intent with per-ranker positions and blank `relevance`/`playback_ok` fields for human labellers).
- Precision@5 and nDCG@10 are deliberately not computed or reported until humans have labelled the results.

## API contract v1

`GET /api/daily`: 200 with a Clip selected for the current Asia/Dubai calendar date. Same catalog and date produce the same result across instances. Implemented as `data/daily.json` `schedule[YYYY-MM-DD]`; unscheduled dates use `rotation[daysSinceEpoch(dubaiDate) % rotation.length]`. Startup fails if any referenced ID is missing. Avoid UTC date slicing and server-local timezone assumptions.

`GET /api/clips/:id`: 200 with a Clip, including historical clips. Unknown ID: 404 with exactly `{ "error": "Clip not found" }`.

```ts
type Clip = {
  id: string;
  title: string;
  creator: string;
  platform: "instagram" | "tiktok" | "youtube";
  views: number;
  publishedAt: string;
  sourceUrl: string;
  thumbnailUrl: string;
  playback: { kind: "video" | "embed"; url: string };
  questions: { text: string; targetId: string; connection: string }[];
};
```

IDs are actual stable Oriane content IDs. Verify they work with URL encoding and the frontend comma-delimited trail convention; escalate incompatible IDs. `creator` excludes @; views are real nonnegative counts; timestamps are ISO 8601. Each target exists and answers the question; leaves have `questions: []`. A video URL is browser-playable; an embed URL is an authorized player, not a post permalink. Keep original attribution. Do not publish unverifiable records. If playback fails at runtime, frontend retains source link, thumbnail and navigation. Ensure thumbnails are usable by the renderer (including cross-origin restrictions); do not bypass restrictions.

## Initial curated graph

| Role | Source | Status |
|---|---|---|
| Root (`f1`) | https://www.instagram.com/reel/DQWaeQqjeps/ | Candidate only, not yet looked up |
| NASA branch (`nasa`) | https://www.instagram.com/reel/DT_tW8ODK5r/ | Candidate only, not yet looked up |
| Floating branch (`floating`) | https://www.tiktok.com/@thedrop.jhb/video/7702147248003616021 | Candidate only, not yet looked up |

Questions: What did NASA test? / Could I float in there? Verify each against actual content before publication. Record actual Oriane IDs, creator, views, publication date, original source, thumbnail, playback kind and URL. Confirm both branches play on two phones. Replace weak or unavailable candidates. Expand one level only after the first fork works.

## Local setup

```bash
cd backend
npm ci
npm test            # vitest, synthetic fixtures
npm run build       # tsc -> dist/
npm run validate    # check data/ catalog
npm run dev         # tsx watch (requires a published data/ catalog)
npm start           # node dist/src/server.js
npm run ingest -- fetch|status|draft|publish
npm run dev:fixtures    # DEV ONLY: tsx watch on fixtures/dev
npm run start:fixtures  # DEV ONLY: built server on fixtures/dev
```

Environment (see `.env.example`; `.env` is not auto-loaded, export variables or use `node --env-file=.env`): `PORT=3001`, `HOST=0.0.0.0`, `CORS_ORIGINS=http://localhost:5173` (comma-separated allowlist), `CATALOG_DIR` (default `data`), `ORIANE_API_KEY` (ingestion only; Bearer key from Oriane app > Billing > API). Frontend sets `VITE_API_BASE_URL` to the reachable API origin. Use HTTPS for deployed two-device testing. Never commit `.env` or log credentials. Keep API keys out of frontend bundles. Configure an explicit allowed-origin list. Do not expose ingestion endpoints publicly.

## Dev fixture mode (development only)

Lets the frontend integrate before production content is verified. Start with `npm run dev:fixtures`, `--dev-fixtures`, or `CATALOG_MODE=dev-fixtures`.

- Serves `fixtures/dev/` (override with `CATALOG_DIR`). The file must contain `"devFixture": true`; production mode refuses any file with that marker, and dev mode refuses any file without it.
- Every response, including 404s, carries `X-Pursuer-Catalog: dev-fixture-unverified` (exposed via CORS). The Clip body is unchanged v1.
- Refuses to start when `NODE_ENV=production`. Not for demos or deployment.
- Current contents: the three real Oriane records from `npm run ingest -- draft`; questions not human-verified, playback not phone-tested.

## Frontend integration (for Yousef)

- Origin: `http://localhost:3001` locally (`VITE_API_BASE_URL=http://localhost:3001`). No public HTTPS origin exists yet; two-phone tests need one.
- Starting clip: `GET /api/daily`. Dev fixture root is `cnt_f106eacd3ae34e3c94245deb8dba`; branches `cnt_281d1cbff0151f43810087ca5470` (NASA) and `cnt_ee991136b16e91585edc72120e34` (floating). Production IDs may change if a candidate is replaced.
- IDs match `[A-Za-z0-9_-]`, so `?trail=id1,id2` needs no escaping. Resolve each with `GET /api/clips/:id`; 404 body is exactly `{"error":"Clip not found"}`.
- Playback is always `kind: "embed"` for now: render `playback.url` in an `<iframe>` with `allow="autoplay; encrypted-media; fullscreen; picture-in-picture"` and `allowfullscreen`. Instagram `/embed/` pages show a poster and may require a tap or send the viewer to Instagram; TikTok `player/v1` supports `postMessage` controls and has per-domain usage limits. Keep the thumbnail, **Open original** (`sourceUrl`) and navigation usable if the iframe fails.
- Thumbnails come from `social-catalog-static.oriane.xyz` with `Access-Control-Allow-Origin: *` and one-year caching, so they are WebGL-safe.
- If `X-Pursuer-Catalog` is present, show a visible "dev content" marker.

## Blockers and known risks

- Root clip risk: Oriane frames from 0 to 21.9s of the 28.2s Mercedes reel show the Race Support Room and Signify lighting, not a wind tunnel. The final 6s must be watched. Backups are listed in `ingest/graph.json` `reviewNotes`.
- Oriane has no transcripts for any of the three clips; relevance evidence is captions and frames only.
- Relevance of both questions awaits human sign-off.
- Embed playback has not been tested on any phone. TikTok documents per-domain usage limits for its Embed Player and there are public reports of 403 errors (code 2001) on some browsers; Instagram embeds fail for accounts that disabled embeds.
- The `connection` labels in `ingest/graph.json` are proposals awaiting review.

## Acceptance checks

- Daily endpoint returns the same root across requests and the Dubai midnight boundary works with an injected clock.
- Both first-fork targets resolve and match their parent questions; leaf arrays are empty.
- Missing ID returns the exact 404 response; historical IDs survive daily rotation and restart.
- Catalog rejects duplicate IDs, dangling links, invalid fields and unusable daily IDs.
- API response conforms to v1; CORS allows frontend origin and deployment configuration works.
- No provider call is required to serve a warm catalog; provider outage does not break existing metadata responses.
- Actual mobile playback and shared-link replay tested on two devices; report restrictions and expiring URLs separately.
- Run tests and build; distinguish automated tests from human verification.

## Build order

1. Confirm Oriane access and playback feasibility; coordinate source IDs and URLs with frontend.
2. Scaffold API and validate graph fixtures (test-only synthetic records, never demo content).
3. Publish real verified three-clip catalog and deterministic daily schedule.
4. Deploy and hand off public origin, root ID and both target IDs.
5. Verify two-device sharing and historical replay; extend graph only if stable.

## Handoff

`Raaed | feat/backend + commit | ready behavior | checks run | dependencies | blockers`

Include API origin, startup commands, environment names, root and target IDs, playback kinds and verified devices. Document any rights, expiry, embed or provider limitations. No claims of dynamic recommendations when the choices are curated.
