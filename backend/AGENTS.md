# AGENTS.md — PURSUER backend

## Authority and ownership

Read ../BRIEF.md, ../AGENTS.md, ../.agents/skills/pursuer-media/SKILL.md and README.md before coding. The root brief is the shared contract. Work only in backend/ on feat/backend. Check git status, branch and upstream; preserve existing work. Do not edit root docs, frontend, universe, or other owners' lockfiles. Do not commit, push or open PR unless explicitly asked. Communicate contract changes before implementing them.

## Mission

Deliver a real, playable, attributed three-clip fork with stable IDs, deterministic Dubai-day selection and historical replay. Prefer a small reliable catalog over broad recommendations. No fake demo data, fabricated view counts, guessed provider endpoints or unsupported claims of verification.

## Implementation sequence

1. Inspect current files and actual Oriane documentation/credentials availability. Use known candidate URLs or actual content IDs. Confirm provider rights, allowed playback and URL expiry. Use basic projections before full transcripts/frames. Never request secrets in prompts or print them.
2. Establish the read API and runtime Clip validation. Use the existing stack if present; otherwise use the proposed Node/TypeScript/Fastify stack in README. Keep app construction separate from listening so tests can inject a catalog and clock.
3. Implement an isolated ingestion adapter and persistent catalog. Review question relevance with evidence, require target resolution and genuine metadata. Keep unverified candidates out of the served catalog. Synthetic records are permitted only in clearly marked automated tests.
4. Implement GET /api/daily and GET /api/clips/:id exactly as BRIEF.md. Select daily root using Asia/Dubai calendar date, deterministically across instances. Preserve old content IDs when changing the daily root. Unknown IDs return 404 with {"error":"Clip not found"}.
5. Configure allowed CORS origins, keep provider credentials server-side, and make the API work without live Oriane calls during the demo. Use authorized media or embed URLs only. No scraping workarounds, unrestricted media proxy or unauthorized downloads. Report expiring URLs and implement permitted refresh if needed.
6. Test before handing off. Prioritize verified playback and cross-device replay before adding depth or automation.

## Discovery engine boundary

Phases 1 to 4 discovery, recommendations, curiosity and feedback scoring live only in `src/discovery/` as offline libraries. Do not import them from Fastify routes or the demo request path. `GET /api/daily` and `GET /api/clips/:id` keep serving only the validated catalog. Discovery candidates are not v1 clips: their playback is always marked `verification: "unverified"` until the existing human relevance and two-phone playback gates pass.

Keep Oriane discovery cheap by default: deterministic query planning, basic projections for channel searches, one batched default-projection detail fetch for the shortlisted top-K, response caching, timeouts, a concurrency cap and explicit `metadata.creditsConsumed` budget accounting. Enforce budgets with the measured worst-case reserves (`limit * 2` basic, `topK * 24` default detail, `2` per asset) before launching requests; cap row counts and stop when exhausted. Caption, transcript and on-screen-text searches may use `includesExactly` and `includesFuzzy`, but keep those clauses flat within Oriane's maximum query depth of two and strip generic question phrasing so core topic terms lead the search. Balance text-channel row allocation so caption cannot starve transcript or on-screen-text lanes. Visual similarity requires a reusable asset from `POST /rest/assets` and must be skipped when outside budget. Never assume transcript, on-screen text, frame analysis or any other optional Oriane field exists.

`GET /api/search`, `POST /api/recommendations`, `POST /api/curiosity` and `POST /api/feedback` remain documented proposals only: no routes, no demo-path provider calls and no feedback/user-profile/session persistence. The Product-approved offline ranking defaults are configurable `45/30/15/5/5` weights for relevance, quality, freshness, creator diversity and novelty.

## Contract invariants

- Exact v1 Clip fields and types from BRIEF.md; no unapproved additions or renames.
- Stable actual Oriane IDs, compatible with URL sharing; creator without @; real views; ISO 8601 dates.
- Every question links to a present, relevant clip; terminal nodes return an empty questions array.
- Validate duplicate IDs, dangling links, metadata and daily root references before publishing.
- Distinguish browser-playable video, authorized embed and original permalink. Never use a thumbnail or permalink as a substitute for playable media.
- Do not store user trails, profiles or sessions; frontend owns these.
- Retain older catalog entries; never delete them simply because they are no longer daily roots.

## Tests and definition of done

Add automated tests for both first-fork branches, exact 404, schema validation, Dubai midnight, deterministic fallback, historical replay, CORS and invalid catalog rejection. Run documented test and build commands. Human-check both videos and root on two phones and test shared-link replay with frontend. Do not report a check as passed unless actually executed. Document missing credentials, platform restrictions and unverified playback.

## Handoff

Report `Raaed | feat/backend + commit | ready behavior | checks run | dependencies | blockers`. Include origin, IDs, playback kinds, run commands and environment names (never values). Keep README synchronized with actual implementation. If provider access is blocked, deliver tested API scaffolding with test-only fixtures and clearly report that the real playable demo remains blocked.
