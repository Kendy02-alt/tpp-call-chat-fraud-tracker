# TPP Call & Chat Tracker for Fraud Prevention

A React web app for the Third Party Platform (TikTok Shop) order-control team. It shows:

- which orders still need a confirmation call;
- which orders are new and have never been called;
- whether the tracker is up to date.

Each order can also hold proof photos and videos, which other departments can watch.

**Live site:** https://kendy02-alt.github.io/tpp-call-chat-fraud-tracker/

## Where the data lives

The app stores no order data in this repository or on GitHub Pages. It talks only to a Google Apps Script ([`apps-script/Code.gs`](apps-script/Code.gs)) installed in the BTY workbook. No Google Cloud project is used.

| Data | Location |
|---|---|
| Orders, calls, chats, verifier | Google Sheet **Order Control Monitoring System**, tab `Chat_Call_Tracker` (read only) |
| Every input from the app (proof log) | Google Sheet [BTY workbook](https://docs.google.com/spreadsheets/d/1qpFo7kuB3HMfa19M1T8XGmZA5pK4YgUJ1dTLAbYyrCc/edit), tab `Proofs` (rows are marked *Removed*, never deleted) |
| Proof files | Drive folder *TPP Call & Chat Tracker – Proof Videos*, owned by the script's account |

**Access is by PIN**, stored in the script's *Project Settings → Script Properties* (never in this repository):

- `VIEW_PIN`: see the tracker and watch proof.
- `EDIT_PIN`: also add and remove proof.

To change a PIN, edit the value there. Everyone then enters the new PIN, with no redeploy needed. To watch a proof video, a person also needs to be signed in to Google with access to the proof folder.

## Features

- **Update status:** shows *Updated* or *Not updated* (no update in over 24 h) with the last update time, alerts for stale and new open orders, and the latest call logged. The page refreshes itself every 5 minutes.
- **KPIs:** need a call now · new (never called) · confirmed · denied · no answer · orders tracked.
- **Orders that need action:** tagged NEW / NOT UPDATED / UPDATED.
- **Charts:** orders per day by call outcome, and call coverage per day.
- **All tracked orders:** search, plus filters for outcome, verifier and proof.
- **Proof (photo / video):** a column after *Verified by*. With the editor PIN, *+ Add* uploads a file (up to 25 MB) or saves a link, such as a Drive link for a bigger video. *View* plays the proof inside the page.
- **Date filter:** Today, Last 7 days, This month, Last month, or custom dates.

## One-time setup: the Apps Script backend

1. In the BTY workbook, go to **Extensions → Apps Script** and paste in `apps-script/Code.gs`.
2. Run `setup()` once and allow the permissions. It creates the PINs, the `Proofs` tab and the proof folder, and writes them to the execution log.
3. Go to **Deploy → New deployment → Web app**, with *Execute as: Me* and *Who has access: Anyone*. The script itself rejects any request without a valid PIN.
4. Paste the web app URL into `scriptUrl` in `app/src/config.ts` and commit. The site redeploys by itself.

After you change `Code.gs`, use **Deploy → Manage deployments → Edit → New version** so the URL stays the same.

## Deployment

On every push to `main`, [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) tests and builds `app/`, then publishes it to GitHub Pages. In **Settings → Pages**, the source must be set to **GitHub Actions**.

## Local development

```bash
cd app
npm install
npm run dev      # http://localhost:5173/tpp-call-chat-fraud-tracker/
npm test         # parsing and calculation tests (synthetic data only)
```


## Repository layout

```
app/                   React + Vite app (deployed to GitHub Pages)
  src/config.ts        sheet IDs, proof folder, limits
  src/tracker.ts       parsing and calculations (tested in tracker.test.ts)
  src/api.ts           calls to the Apps Script backend (PIN access)
  src/App.tsx          page layout, tables, filters
  src/Charts.tsx       bar and line charts
  src/Proofs.tsx       proof column, upload and viewer
apps-script/Code.gs    backend in the BTY workbook (reads the tracker, saves every input)
dashboard/             earlier Claude artifact version (reference)
docs/tracker-sheet.md  Chat_Call_Tracker columns, formulas and data rules
scripts/               MC/QLP hold screening from a Seller Center export
```

## Privacy and rules

- Never commit order exports, tracker copies, customer names, phone numbers or proof files. Keep this repository private.
- The Pages site and the script URL are public, but no data comes back without a valid PIN. Share PINs only with the departments involved, and change them if they leak.
- TikTok Seller Center use is read-only. No order changes, and no stored credentials.
- Update *Status Checked On* (column K) on every daily update, or the page shows *Not updated*.

## Live BTY data and order search

- The backend also returns the BTY workbook's HOLD_FOR_VERIFICATION and CALL_RECON_REGISTER tabs. The app merges them on every load: call results entered in BTY show on the site (marked "BTY"), hold-list orders not yet in the tracker tab are added (tagged FROM BTY), and confirmed-vs-denied disagreements are flagged.
- "Find an order" at the top accepts one or many order IDs (or 4+ digits of one) and searches the tracker plus every order in the BTY workbook. Press `/` to jump to it; order IDs in the tables are clickable; `#order=<id>` links open straight to an order.
