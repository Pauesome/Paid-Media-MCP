---
name: tiktok-ads
description: >
  TikTok Ads performance analysis for Spanish clients. Pulls campaign, ad-level
  (2s/6s hold), hourly, auction-ranking, and anomaly data via the project's MCP
  tools and runs a deep audit (hook strength, creative performance, Smart
  Performance Campaigns, auction competitiveness). Activate when the user says
  "tiktok ads", "hook rate", "hold rate", "2 second hold", "creative fatigue",
  "Smart Performance Campaign", or "TikTok audit".
---

# TikTok Ads Analysis — Spain

Entry point for any TikTok Ads request. Delegates the deep audit to the
**audit-tiktok** agent; this skill resolves inputs, pulls a quick snapshot, and
routes.

All thresholds come from `.claude/references/benchmarks-spain.md`.

## Required Inputs

- `client_id` — resolve via `list_clients`. Best-guess match on label; flag if
  ambiguous.
- `date_range_start` / `date_range_end` (ISO) — default last 14 days.
- Fail fast with a clear error block on missing input — do **not** prompt.

## Read First

1. `.claude/references/benchmarks-spain.md`
2. `.claude/references/compliance-eu-spain.md` — TikTok EU consent +
   restricted-category rules (alcohol, gambling, financial services, healthcare)
3. `.claude/references/platform-specs.md` — TikTok creative specs + hook
   standards

## Data Collection (parallel MCP calls)

- `get_tiktok_campaign_performance`
- `get_tiktok_ad_performance` (`video_watched_2s` / `video_watched_6s` +
  creative time series)
- `get_tiktok_hourly_performance` (dayparting + spend concentration)
- `get_tiktok_auction_rankings` (auction competitiveness)
- `get_tiktok_anomaly_signal` (spend / performance anomaly detection)

## Routing

- **Quick question**: answer inline from pulled data. No report file.
- **Full audit**: launch the **audit-tiktok** agent with `client_id` + date
  range. It writes the scored report and returns the path.

## Hook Detection (use actual time-series — never guess from CTR)

For each ad with spend > €100:
```
hold_rate_2s = video_watched_2s / impressions
hold_rate_6s = video_watched_6s / impressions
IF hold_rate_2s < 0.30 → WEAK_HOOK
IF hold_rate_2s ≥ 0.30 AND hold_rate_6s < 0.10 → STRONG_HOOK_WEAK_BODY
```
Ads with < €100 spend in the period: skip, insufficient data.

## Critical Checks (severity ×5)

- TT-CR2 2s hold ≥ 30% on top-spend ads · TT-CR3 < 20% of spend on ads with
  `below_average_count >= 1` · TT-AN1 no `severe` anomaly flags

## Hard Rules (mirror audit-tiktok)

- Use EU restricted-category rules — never US
- Verify Pixel + Events API active in TikTok Events Manager; missing Events API
  is Critical (configuration check — confirm in platform, not from data)
- Watermarks from Reels/Shorts = creative-flag finding (TikTok deprioritizes)
- Weight ROAS / CPA above CTR / CVR when metrics disagree

## Output

Full audits write to
`./reports/<client_id>/<YYYY-MM-DD>-tiktok-audit/TIKTOK-ADS-REPORT.md`, first
line:

```
SCORE: <0-100>/100 GRADE: <A|B|C|D|F> CLIENT: <client_id> PLATFORM: tiktok_ads PERIOD: <start>..<end>
```
