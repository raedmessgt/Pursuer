---
name: pursuer-media
description: Source and validate Oriane clips and provide PURSUER daily and replay API responses.
---

Work only in backend/. Use BRIEF.md for the Clip schema, source candidates, URL paths and timezone.

- Start with the known content IDs before running broader searches. Use basic projections for metadata and full only for the shortlisted frames or transcripts. Cache results to control credits.
- Check that each answer is supported by its source. Require actual view counts, creator, publication date and platform. Never substitute estimates, thumbnails or post links for playable media.
- Verify video or official embed behavior on a phone. Supply WebGL-compatible thumbnails when allowed. Return stable IDs for older daily clips and ensure every target resolves.
- Test both branches and 404s. Hand off the origin, IDs, playback kinds, run command and any platform restrictions. Keep authentication server-side.
