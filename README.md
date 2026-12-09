# TPP Call & Chat Tracker for Fraud Prevention

A live dashboard for the Third Party Platform (TikTok Shop) order-control team. It shows which orders still need a confirmation call, which are new and have never been called, and whether the tracker is up to date. It also holds proof photos and videos for each order, so other departments can review them.

**Live dashboard:** https://claude.ai/artifact/WfNPN1qzPCqqQPuirVwCL1 (Claude artifact; access is managed in Claude)

## What's in the dashboard

- **Update status:** shows *Updated* or *Not updated* (no update in over 24 h), with the last update time, the latest call logged, and alerts for stale and new open orders.
- **KPIs:** need a call now · new (never called) · confirmed · denied · no answer · orders tracked.
- **Orders that need action:** open orders with NEW / NOT UPDATED / UPDATED tags, contact details, last call result, next action and verifier.
- **Charts:** orders per day by call outcome, and call coverage per day.
- **All tracked orders:** search plus outcome and verifier filters.
- **Proof (photo / video):** after *Verified by*. Editors use *+ Add* to upload a photo or video (up to 20 MB) or paste a Drive link. Everyone with access can use *View* to watch it.
- **Date filter:** applies to the whole page (Today, Last 7 days, This month, Last month, or custom dates).

## Repository layout

```
dashboard/
  index.html            page code (loader, calcs, drawings) — runs inside the Claude "Data" dashboard type
  datasets/tracker.json live Google Sheets query (Chat_Call_Tracker!A4:U)
  datasets/proofs.json  saved rows for proof uploads (data/proofs/items)
  params.json           default date filter
docs/
  tracker-sheet.md      tab layout, auto formulas, data rules
scripts/
  hold_screening.py     MC (multiple checkout) and QLP (quantity limit) screening from a Seller Center export
```

## Data source

Google Sheet **Order Control Monitoring System**, tab `Chat_Call_Tracker`. Each viewer's own Google access loads it live. Alternatively, the owner can share their connector in the dashboard's *Sources* panel.

## Privacy

- This repository holds **code only**. Never commit order exports, tracker copies, customer names, phone numbers or proof videos.
- Keep the repository **private**.

## Rules

- TikTok Seller Center use is read-only. No order changes, no stored credentials.
- Fill in *Status Checked On* (column K) on every daily update, or the dashboard shows *Not updated*.
