---
name: pursuer-liquid
description: Implement the selectable organic media surface for PURSUER's Show trail view.
---

Use the exact UniverseProps contract in BRIEF.md. Export Universe and its props from frontend/src/universe/index.ts. Communicate dependency versions to Yousef first.

1. Lay out one readable media region per visited stop. Use stable IDs and keep a region in place when focus changes.
2. Blend neighboring silhouettes into a single volume. Let the logo's lime edge follow focus. Do not draw the edges array as lines. Keep distortion outside the legible center of each thumbnail.
3. Resolve tap or keyboard selection to onSelect(id). Dragging should never accidentally select. Provide equivalent DOM buttons and a still fallback without WebGL or motion.
4. Fit one, two and many stops on resize. Cap pixel density, pause when hidden and release textures, listeners and frame callbacks on unmount. Never fetch API data in this component.
5. Hand off actual phone results, dependency versions and any thumbnail CORS issues.

Optional pack: maxime-heckel-shaders, twelve-principles-of-animation, fixing-motion-performance.
