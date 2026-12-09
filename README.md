# TPP Call & Chat Tracker for Fraud Prevention

A React web app for the Third Party Platform (TikTok Shop) order-control team. It shows:

- which orders still need a confirmation call;
- which orders are new and have never been called;
- whether the tracker is up to date.

Each order can also hold proof photos and videos, which other departments can watch.

**Live site:** https://kendy02-alt.github.io/tpp-call-chat-fraud-tracker/

## Where the data lives

No order data is stored in this repository or on GitHub Pages. Each visitor signs in with Google, and the page reads and writes Google directly from their browser.

| Data | Location |
|---|---|
| Orders, calls, chats, verifier | Google Sheet **Order Control Monitoring System**, tab `Chat_Call_Tracker` (read live) |
| Proof log (one row per photo, video or link) | Google Sheet [BTY workbook](https://docs.google.com/spreadsheets/d/1qpFo7kuB3HMfa19M1T8XGmZA5pK4YgUJ1dTLAbYyrCc/edit), tab `Proofs` (created on the first save; rows are marked *Removed*, never deleted) |
| Proof files | Google Drive folder [TPP Call & Chat Tracker – Proof Videos](https://drive.google.com/drive/folders/1Aanzrvp9ixEN_rWPqlXzHMoBDt8CHc9v) |

Access follows Google sharing:

- **To view the tracker:** Viewer access to the Order Control sheet.
- **To add or remove proof:** Editor access to the BTY workbook and the proof folder.
- **To watch proof videos:** at least Viewer access to the proof folder.

All sheet IDs, the folder, the stale-hours limit and the refresh interval are set in [`app/src/config.ts`](app/src/config.ts).

## Features

- **Update status:** shows *Updated* or *Not updated* (no update in over 24 h) with the last update time, alerts for stale and new open orders, and the latest call logged. The page refreshes itself every 5 minutes.
- **KPIs:** need a call now · new (never called) · confirmed · denied · no answer · orders tracked.
- **Orders that need action:** tagged NEW / NOT UPDATED / UPDATED.
- **Charts:** orders per day by call outcome, and call coverage per day.
- **All tracked orders:** search, plus filters for outcome, verifier and proof.
- **Proof (photo / video):** a column after *Verified by*. *+ Add* uploads a file (up to 200 MB) to the Drive folder or saves a link. *View* plays the proof inside the page.
- **Date filter:** Today, Last 7 days, This month, Last month, or custom dates.

## One-time setup: Google sign-in

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project and enable the **Google Sheets API** and the **Google Drive API**.
2. Set up the **OAuth consent screen**. While the app is in *Testing*, add each user as a test user.
3. Go to **Credentials → Create credentials → OAuth client ID → Web application**, with Authorized JavaScript origin `https://kendy02-alt.github.io`.
4. Add the client ID in either of these places:
   - In this repo, under **Settings → Secrets and variables → Actions → Variables**, create the variable `GOOGLE_CLIENT_ID`. Then re-run the deploy workflow.
   - Or paste it into `googleClientId` in `app/src/config.ts` and commit.

Until the client ID is set, the site shows these setup steps instead of the tracker.

## Deployment

On every push to `main`, [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) tests and builds `app/`, then publishes it to GitHub Pages. In **Settings → Pages**, the source must be set to **GitHub Actions**.

## Local development

```bash
cd app
npm install
npm run dev      # http://localhost:5173/tpp-call-chat-fraud-tracker/
npm test         # parsing and calculation tests (synthetic data only)
```

For local sign-in, add `http://localhost:5173` as an Authorized JavaScript origin as well.

## Repository layout

```
app/                   React + Vite app (deployed to GitHub Pages)
  src/config.ts        sheet IDs, proof folder, limits
  src/tracker.ts       parsing and calculations (tested in tracker.test.ts)
  src/google.ts        Google sign-in, Sheets and Drive calls
  src/App.tsx          page layout, tables, filters
  src/Charts.tsx       bar and line charts
  src/Proofs.tsx       proof column, upload and viewer
dashboard/             earlier Claude artifact version (reference)
docs/tracker-sheet.md  Chat_Call_Tracker columns, formulas and data rules
scripts/               MC/QLP hold screening from a Seller Center export
```

## Privacy and rules

- Never commit order exports, tracker copies, customer names, phone numbers or proof files. Keep this repository private.
- The Pages site itself is public, but it shows no data until a person with sheet access signs in.
- TikTok Seller Center use is read-only. No order changes, and no stored credentials.
- Update *Status Checked On* (column K) on every daily update, or the page shows *Not updated*.
