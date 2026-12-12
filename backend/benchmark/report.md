# Pursuer Discovery Engine — Phase 5 benchmark report

Generated: 2026-12-12T12:04:12.705Z against the live Oriane API.

## Totals

- Queries planned / executed: 22 / 22
- Live fetches: 22 (cache hits: 0)
- Credits consumed (sum of provider `metadata.creditsConsumed`): **440** (cap 600)
- Mean fetch latency: 3579 ms
- Mean duplicate rate within raw responses: 0.0%
- Stopped early by credit cap: no

## Ranker comparison (same fetched candidates for every ranker)

| Ranker | Playback-eligible share of top lists | Mean top-5 overlap with raw Oriane order | Mean rank latency (ms) |
| --- | --- | --- | --- |
| raw-oriane | 100.0% | 1.00 | 0 |
| lexical | 100.0% | 0.46 | 0.73 |
| lexical-mmr | 100.0% | 0.47 | 9.55 |
| multichannel-mmr | 100.0% | 0.47 | 9.09 |

## Per-query detail

| Query | Rows | Unique | Dupe rate | Credits | Fetch latency (ms) | Cache |
| --- | --- | --- | --- | --- | --- | --- |
| What happens inside a wind tunnel? | 10 | 10 | 0% | 20 | 4507 | live |
| Could a person float in a vertical wind tunnel? | 10 | 10 | 0% | 20 | 5649 | live |
| What did NASA test in the wind tunnel? | 10 | 10 | 0% | 20 | 4002 | live |
| How does a Formula 1 car create downforce? | 10 | 10 | 0% | 20 | 2878 | live |
| Why do planes leave white trails in the sky? | 10 | 10 | 0% | 20 | 6249 | live |
| How do bees know where to find flowers? | 10 | 10 | 0% | 20 | 4211 | live |
| What makes the northern lights glow? | 10 | 10 | 0% | 20 | 2811 | live |
| How deep can a human dive without equipment? | 10 | 10 | 0% | 20 | 7074 | live |
| Why does the moon look bigger near the horizon? | 10 | 10 | 0% | 20 | 2362 | live |
| How do octopuses change color so fast? | 10 | 10 | 0% | 20 | 5235 | live |
| What happens if you drop a ball inside a moving train? | 10 | 10 | 0% | 20 | 3580 | live |
| How does a vaccine train your immune system? | 10 | 10 | 0% | 20 | 2126 | live |
| Why do we get goosebumps? | 10 | 10 | 0% | 20 | 5280 | live |
| How do magnets levitate trains? | 10 | 10 | 0% | 20 | 721 | live |
| What causes a sonic boom? | 10 | 10 | 0% | 20 | 6430 | live |
| How do spiders walk on ceilings? | 10 | 10 | 0% | 20 | 1793 | live |
| Why is the sky blue but sunsets are red? | 10 | 10 | 0% | 20 | 1987 | live |
| How does a jet engine work? | 10 | 10 | 0% | 20 | 4144 | live |
| Can sharks smell blood from miles away? | 10 | 10 | 0% | 20 | 2537 | live |
| What happens to your body in zero gravity? | 10 | 10 | 0% | 20 | 1786 | live |
| How do fireflies light up? | 10 | 10 | 0% | 20 | 1609 | live |
| Why do volcano eruptions create lightning? | 10 | 10 | 0% | 20 | 1768 | live |

## What is deliberately not in this report

Relevance quality metrics require human relevance labels. The labelling file
(`benchmark/labelling.jsonl`) is generated from this run; quality metrics are computed
only after humans fill in the `relevance` column.
