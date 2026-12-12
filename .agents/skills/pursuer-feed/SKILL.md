---
name: pursuer-feed
description: Build and verify the PURSUER intro, player, question branching and link replay.
---

Use BRIEF.md v1. Keep a single ordered path and a separate active cursor. Revisiting an earlier clip must not shorten the shared path until the viewer chooses another question.

- Load the daily clip during the original muted, inline logo video. Exit on end, skip, error or timeout. Do not delay reduced-motion users or replay on each navigation.
- Use white controls, lime active edges, a pixel label and readable non-pixel body copy. Check real short-video controls in Mobbin before adding more chrome.
- Show creator, platform, views and date for every clip. Keep the original link reachable even if embedding fails.
- Pass the visited stops to Rashed's component; navigation, URL state and sharing stay in the parent. Do not fetch speculative clips in the renderer.
- Verify a fresh shared link, backtrack and alternate branch, broken ID, keyboard access, small phone and desktop. Run `npm run build` in frontend.

Optional pack: better-writing, better-accessibility, arknow-motion, fixing-motion-performance.
