---
name: meta-ads
description: >
  Meta Ads (Facebook/Instagram) performance analysis for Spanish clients.
  Pulls campaign, hourly, opportunity-score, auction-ranking, and anomaly data
  via the project's MCP tools and runs a deep audit (Pixel/CAPI health, EMQ,
  learning state, auction competitiveness). Activate when the user says "meta
  ads", "facebook ads", "instagram ads", "pixel", "CAPI", "EMQ", "learning
  limited", or "Meta audit".
---

# Meta Ads Analysis — Spain

Entry point for any Meta/Facebook/Instagram Ads request. Delegates the deep
audit to the **audit-meta** agent; this skill resolves inputs, pulls a quick
snapshot, and routes.

All thresholds come from `.claude/references/benchmarks-spain.md`.

## Required Inputs

- `client_id` — resolve via `list_clients`. Best-guess match on label; flag if
  ambiguous.
- `date_range_start` / `date_range_end` (ISO) — default last 14 days.
- Fail fast with a clear error block on missing input — do **not** prompt.

## Read First

1. `.claude/references/benchmarks-spain.md`
2. `.claude/references/compliance-eu-spain.md` — Meta EU Consent Policy + CMP
   requirements

## Data Collection (parallel MCP calls)

- `get_meta_campaign_performance`
- `get_meta_hourly_performance` (dayparting + spend concentration)
- `get_meta_opportunity_score` (account-level optimization opportunities)
- `get_meta_auction_rankings` (auction competitiveness)
- `get_meta_anomaly_signal` (spend / performance anomaly detection)

## Routing

- **Quick question**: answer inline from pulled data. No report file.
- **Full audit**: launch the **audit-meta** agent with `client_id` + date
  range. It writes the scored report and returns the path.

## Critical Checks (severity ×5 — dominate any score)

- M-PX1 Pixel installed + firing · M-PX2 CAPI active · M-PX3 Event dedup ≥ 90%
- M-PX4 EMQ (Purchase) ≥ 8.0 · M-ST1 Learning Limited < 30% · M-AN1 no severe
  anomaly flags

> Pixel/CAPI/EMQ are account-configuration checks — confirm in Meta Events
> Manager. The MCP tools surface performance, opportunity, auction, and anomaly
> signals, not raw pixel diagnostics.

## Hard Rules (mirror audit-meta)

- Use EU Special Ad Category rules only — never US
- Flag Offline Conversions API as FAIL (discontinued May 2025)
- Flag missing CMP integration as Critical (Meta EU Consent Policy)
- Weight ROAS / CPA above CTR / CVR when metrics disagree

## Output

Full audits write to
`./reports/<client_id>/<YYYY-MM-DD>-meta-audit/META-ADS-REPORT.md`, first line:

```
SCORE: <0-100>/100 GRADE: <A|B|C|D|F> CLIENT: <client_id> PLATFORM: meta_ads PERIOD: <start>..<end>
```
