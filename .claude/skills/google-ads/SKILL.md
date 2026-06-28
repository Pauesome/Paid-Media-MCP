---
name: google-ads
description: >
  Google Ads performance analysis for Spanish clients. Pulls campaign,
  keyword, search-term, and impression-share data via the project's MCP tools
  and runs a deep audit (conversion tracking, wasted spend, structure, Quality
  Score, PMax, bidding). Activate when the user says "google ads", "analyse my
  Google account", "Google Ads audit", "search terms waste", "Quality Score",
  "PMax review", or "impression share".
---

# Google Ads Analysis — Spain

Entry point for any Google Ads request. Delegates the deep audit to the
**audit-google** agent; this skill resolves inputs, pulls a quick snapshot, and
routes.

All thresholds come from `.claude/references/benchmarks-spain.md`. Never invent
benchmarks — cite the reference files.

## Required Inputs

- `client_id` — resolve via `list_clients`. If the user names a client by
  label, match it; if ambiguous, pick the best guess and flag it.
- `date_range_start` / `date_range_end` (ISO) — default last 14 days; minimum 14
  for kill/scale signals.
- Fail fast with a clear error block on missing input — do **not** prompt in a
  loop.

## Read First

1. `.claude/references/benchmarks-spain.md` — thresholds
2. `.claude/references/compliance-eu-spain.md` — GDPR / LOPDGDD / AEPD / Consent
   Mode v2

## Data Collection (parallel MCP calls)

- `get_google_ads_campaign_performance`
- `get_google_ads_search_terms` (`zero_conversions_only=true`, `min_spend=10`)
- `get_google_ads_keywords`
- `get_google_ads_impression_share`
- `get_google_ads_hourly_performance` (optional — dayparting waste)

## Routing

- **Quick question** (single metric, one campaign): answer inline from the
  pulled data. No report file.
- **Full audit** ("audit", "review everything", "score my account"): launch the
  **audit-google** agent with `client_id` + date range. It writes the scored
  report and returns the path.

## Hard Rules (mirror audit-google)

- Wasted-spend flag requires `spend ≥ €10 AND conversions = 0`
- Dedup keywords by `(ad_group_id, keyword_text, match_type)` before analysis
- Only analyse ENABLED campaigns and ad groups
- Flag any campaign on **ECPC** as FAIL (deprecated March 2025)
- Never recommend Broad Match without confirming Smart Bidding is active
- Never recommend BROAD-match negatives — use Exact `[término]` or Phrase
  `"término"`
- Weight ROAS / CPA above CTR / CVR when metrics disagree

## Output

Full audits write to
`./reports/<client_id>/<YYYY-MM-DD>-google-audit/GOOGLE-ADS-REPORT.md`, first
line:

```
SCORE: <0-100>/100 GRADE: <A|B|C|D|F> CLIENT: <client_id> PLATFORM: google_ads PERIOD: <start>..<end>
```
