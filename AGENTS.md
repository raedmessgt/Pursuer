# PURSUER | Working in parallel

Read [BRIEF.md](BRIEF.md) and the skill for your assignment before editing. If your tool does not discover `.agents/skills`, open the linked `SKILL.md` directly. These three skills work without any private repository access.

| Owner | Branch | Scope | Read first |
| --- | --- | --- | --- |
| Yousef | `feat/frontend` | `frontend/` except `src/universe/`, integration and shared docs | [Feed](.agents/skills/pursuer-feed/SKILL.md) |
| Rashed | `feat/universe` | `frontend/src/universe/` | [Liquid trail](.agents/skills/pursuer-liquid/SKILL.md) |
| Raaed | `feat/backend` | `backend/` | [Media](.agents/skills/pursuer-media/SKILL.md) |

## Team protocol

1. Check `git status -sb`, branch and upstream before editing. Keep local work intact. Use separate clones or worktrees for simultaneous agents.
2. Announce your scope and dependency needs in the team's shared channel. Work against the v1 contract in BRIEF.md. Don't edit another owner's files to get around an integration issue.
3. Work independently. Raaed hands over a playable starting ID and API origin; Rashed hands over the named export and package versions; Yousef integrates and checks both branches on two devices.
4. Post a handoff in this format: `owner | branch + commit | ready behavior | checks run | dependencies | blockers`. Tell the team when a contract change is proposed and wait for agreement before implementing it. Agents do not receive each other's messages automatically.
5. No credentials in source, screenshots, prompts or logs. Commit, push or open a PR only when the operator asks. Never overwrite another agent's changes.

## Optional private design library

With Node 22+, GitHub CLI and read access to `youseftrk/design-skills`, run `node scripts/install-skills.mjs` from the root. This installs the pinned 61-skill pack into ignored project directories, not global settings. Reload your agent's skill list. If access is denied, use the three role skills above; never share a token or force-add a private skill. Run the installer separately in each clone.

For frontend preview, run `npm ci` then `npm run dev` inside `frontend/`. Set `VITE_API_BASE_URL` only to a public backend origin. Run `npm run build` before handing off.
