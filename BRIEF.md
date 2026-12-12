# PURSUER | Same video. Different rabbit holes.

Gather the Feeds | Doom Scroll track | Yousef, Rashed (@r8sh3d) and Raaed

**Team start:** Read [AGENTS.md](AGENTS.md) for parallel ownership, handoffs and the [shared skill set](.agents/skills/). Each role has a project skill in this repo. The [optional installer](scripts/install-skills.mjs) adds 61 more design skills for authorized collaborators.

**Pitch:** Watch a short video, pick the question it makes you ask, and follow the answer into another video. Send a friend your trail so they can take the turn you missed.

## What the audience should understand

Imagine a friend sends you an F1 clip. You wonder what happens inside a wind tunnel. Your friend wants to know if a person could float in one. The usual next swipe has no idea which question you meant. In PURSUER, that question picks the next clip.

You leave with something you can explain to someone else, the original sources, and a way back to the moment your interests split. The 3D map earns its place when you want to revisit that decision.

## The experience

On first entry, the original 2.75-second PURSUER logo plays on black while the first clip loads. Tap to skip; bypass it for reduced motion and return visits. Two questions let you steer without typing a search. Each answer is another creator's video. **Show trail** pulls back to reveal one living shape made from the clips you chose. Tap an earlier clip to try the other question. **Share trail** sends the route, not just the last video.

## Visual direction: one living surface

The logo is the reference. Rounded white forms run together, black dots make letters, and lime peeks out at the edges. Carry that behavior into the product: near-black space, off-white touch targets, dot-matrix labels, sharp lime feedback. Keep actual footage in full color. No stars, orbit lines, separate planets or glowing network diagrams.

In the trail, neighboring media bulge out of the same soft mass. Two related regions stretch toward each other until they share a liquid neck. Move closer to a region and its thumbnail becomes readable; select it to reopen that exact clip. Let the surface settle while reading. With motion disabled, preserve the same choices in a still, accessible layout.

The reason to come back tomorrow: everyone gets the same starting clip, but your friends will follow questions you didn't. Prove that with two phones before building profiles or a friends feed.

First priority: a playable fork, a way back, and a link that works on another device. Then extend each branch by one more question. The map should be useful even with two stops. Never add fake nodes to fill space.

## Who builds what

Yousef is hands-on with the frontend and owns the final experience. His agent pairs with him. Rashed builds one isolated component, not a second app. Raaed owns the backend.

| Owner | Branch | Write scope | First handoff |
| --- | --- | --- | --- |
| Yousef | `feat/frontend` | `frontend/` except `src/universe/` | React + TypeScript + Vite shell, player, question choices, navigation, share links and integration |
| Rashed | `feat/universe` | `frontend/src/universe/` only | Importable `Universe` component with selectable nodes and fit-to-view |
| Raaed | `feat/backend` | `backend/` only | Real Oriane clips, verified question links and two read endpoints |

Start from the latest `origin/main`. Check for existing work before switching branches. Keep changes in your scope. Yousef owns the frontend manifest and lockfile; request dependencies by name and version instead of editing those files in parallel. Agree on contract changes together before changing a field. At handoff, send the branch, run command, checks passed and known gaps. Never commit keys.

## Shared contract (v1)

These are build targets, not live endpoints. Yousef sets `VITE_API_BASE_URL` to Raaed's API origin (empty for same origin). Raaed allows the frontend dev origin `http://localhost:5173`. No Oriane credentials in the browser.

- `GET /api/daily` returns today's `Clip`. Keep the same starting clip for everyone on the same Dubai calendar day.
- `GET /api/clips/:id` returns a `Clip` by stable Oriane content ID, even after the daily pick changes. Unknown IDs return 404 with `{ "error": "Clip not found" }`.
- A question's `targetId` must resolve before the question is offered. An empty `questions` array ends a branch. Show **Show trail** and **Share trail** there.

```ts
type Clip = {
  id: string;
  title: string;
  creator: string; // handle without @
  platform: "instagram" | "tiktok" | "youtube";
  views: number;
  publishedAt: string; // ISO 8601
  sourceUrl: string; // original post
  thumbnailUrl: string;
  playback: { kind: "video" | "embed"; url: string };
  questions: { text: string; targetId: string; connection: string }[];
};
```

`video` means browser-playable media, `embed` means an authorized embeddable player. A post permalink is not a video URL. Verify actual playback first. If it fails, keep the attributed thumbnail, **Open original** and navigation available. Don't count a thumbnail as a playable demo.

Yousef owns the active path. Encode the ordered clip IDs as `?trail=id1,id2,id3` using URL-safe IDs. On open, resolve those IDs and validate each step against its parent's questions. If a step is missing, keep the valid prefix and explain where playback stopped. Reopening a stop moves the cursor; choosing a new question there creates a new route without changing the shared link. Only explicitly shared paths leave the device as links.

Rashed exports a named `Universe` and `UniverseProps` from `frontend/src/universe/index.ts`. The parent supplies a sized container and owns the close and share controls. The component fills the container and never fetches the API.

```ts
export type UniverseProps = {
  nodes: { id: string; title: string; thumbnailUrl: string }[];
  edges: { from: string; to: string; connection: string }[];
  activeId: string;
  onSelect: (id: string) => void;
};
```

Edges point from the source clip to its question's `targetId`. The `connection` is a short label such as "Wind tunnels". Nodes and edges are data, not drawing instructions. Use adjacency to blend nearby regions of the surface, never to draw lines. Render only supplied stops. Keep thumbnails recognizable and the active region edged in lime.

## Prompts for the three Astra sessions

### Yousef | Frontend pairing

```text
Read BRIEF.md in raedmessgt/Pursuer. I'm Yousef, building the frontend
with you. Work on feat/frontend. Check my current changes before editing
and preserve them. Own frontend/ except src/universe/. Start with one
full-bleed playable clip and two questions on a phone. Use Mobbin for
player and sharing references. Keep the creator, platform, views and date
readable. Implement the v1 API adapter, backtracking, share URL and replay.
Use a simple clickable trail until Rashed's named Universe export lands.
Do not implement his renderer or Raaed's backend. Test on mobile and desktop,
including a shared link opened in a fresh browser. Report blockers early.
```

### Rashed | Interactive universe

```text
Read BRIEF.md in raedmessgt/Pursuer. Work on feat/universe exclusively in
frontend/src/universe/. Build the named React Universe export using the
exact v1 props. Tell Yousef which packages you need before integration.
Start with two recognizable media thumbnails embedded in one morphing
surface. Use metaball blending, not a star map. Fit the shape on open.
Make selecting an earlier stop effortless by touch, mouse or keyboard.
Add responsive depth and gentle deformation only after
selection works. Provide a usable reduced-motion and non-WebGL fallback.
Test one node, two nodes and a longer route. Don't build a feed, fetch
data, edit global CSS or change the frontend package files.
```

### Raaed | Backend and content

```text
Read BRIEF.md in raedmessgt/Pursuer. Work on feat/backend in backend/ only.
Implement GET /api/daily and GET /api/clips/:id against the v1 Clip shape.
First verify the three Oriane candidates below and tell Yousef which media
actually play on mobile, the API origin and the starting ID. Keep keys
server-side. Cache real results, preserve attribution, and resolve every
question to a clip that answers it. Curate the first fork before expanding
recommendations. Test both paths, a missing ID and replay after the daily
pick changes. Provide a run command and example environment variable names.
```

## 75-second live demo

Suggested roles: Yousef narrates and takes the room's vote. Rashed drives the projected phone. Raaed opens the shared link on a second phone. Keep one voice until the reveal.

| Time | What the room sees | What to say |
| --- | --- | --- |
| 0-10s | Start inside a Mercedes F1 Reel. Pause on the wind tunnel. | Yousef: "We sent the same F1 clip to two friends. One ended up at NASA. The other went indoor skydiving. Which way would you go?" |
| 10-22s | Show two questions: "What did NASA test?" and "Could I float in there?" | "Hands up for NASA. Now, who wants to try floating?" Pause. Take the winning option. |
| 22-36s | The chosen clip plays. Keep its creator and platform readable. | NASA: "A wind tunnel can test an idea. NASA wanted to see if it worked in flight." Floating: "Turn the airflow upward and a person can float. That's indoor skydiving." |
| 36-48s | Tap **Show trail**. The two videos merge into a single flowing shape. Touch the F1 region, then tap **Share trail**. | "I can send Raaed the exact moment that got me curious." |
| 48-64s | Raaed opens the link, returns to the F1 clip and picks the other question. Project his screen or show both devices side by side. | Raaed: "I wanted to see the other answer." Let the second clip play. |
| 64-75s | Hold both trails side by side with the same starting frame. | Yousef: "Tomorrow everyone starts with a new clip. The part I want to see is where my friends end up." |

If the room is quiet, choose NASA first. Don't narrate gestures or introduce the stack before the audience has made a choice. If live sharing fails, show a labeled rehearsal recording of the second device.

## Real source candidates

Oriane search snapshot, 12 Dec 2026. Captions and metadata checked; watch each clip before choosing the exact cut. Confirm the question is answered on screen or in the source caption. Verify playback on both phones. Replace any weak match rather than scripting around it.

| Role | Original | Published | Views at lookup |
| --- | --- | --- | ---: |
| Start | [@mercedesamgf1, Instagram](https://www.instagram.com/reel/DQWaeQqjeps/) | 28 Oct 2025 | 6,536,858 |
| NASA flight research | [@galaxies, Instagram](https://www.instagram.com/reel/DT_tW8ODK5r/) | 27 Jan 2026 | 208,426 |
| Indoor skydiving | [@thedrop.jhb, TikTok](https://www.tiktok.com/@thedrop.jhb/video/7702147248003616021) | 29 Oct 2026 | 267,000 |

## What to build first

- One daily starting clip. No signup or map tutorial. Keep creator, platform, views and date visible on every post.
- Two questions with playable answers. Review each link against actual captions or transcripts. If asked, distinguish curated choices from live recommendations.
- A trail that reopens any stop. A shared link preserves the original choices; friends can take a different path without changing the sender's trail.
- Use Mobbin to compare how real short-video players handle playback and link sharing. Test whether a first-time viewer can see both questions without losing the video.
- Leave profiles, streaks, live multiplayer and free-flight controls out of the pitch. Show a second daily starting clip only if it works.

## Test before presenting

Hand the phone to someone outside the team without explaining it. Can they choose a question, explain why the next video appeared, and find the other path? Ask, "What would you send a friend?" If they only remember the effect, show the choice earlier.

Daily use is a hypothesis. Give testers a second starting clip the next day. Count who comes back voluntarily and who opens a friend's branch. Watch time alone won't tell us whether they cared about the answer.
