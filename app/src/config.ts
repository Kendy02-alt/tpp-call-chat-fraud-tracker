// All settings for the tracker. Edit this file on GitHub and commit to main:
// the site rebuilds and redeploys by itself.

export const CONFIG = {
  /**
   * Google OAuth Web client ID (ends with .apps.googleusercontent.com).
   * Create it in Google Cloud Console > APIs & Services > Credentials, with
   * Authorized JavaScript origin https://kendy02-alt.github.io
   * A client ID is not a secret; it is safe to keep here.
   * The VITE_GOOGLE_CLIENT_ID build variable, if set, takes priority.
   */
  googleClientId: (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) || '' /* ← paste the client ID between these quotes */,

  /** Where the call & chat tracker rows live (read live on every load). */
  tracker: {
    spreadsheetId: '1DLpMwiA8t-oUS6x9TVe90cbEUltBOe63_IgsRNaL7y0',
    range: 'Chat_Call_Tracker!A4:U',
    sheetUrl: 'https://docs.google.com/spreadsheets/d/1DLpMwiA8t-oUS6x9TVe90cbEUltBOe63_IgsRNaL7y0/edit#gid=7004',
  },

  /** Where the proof log is kept: one row per photo, video or link. The tab is created on first use. */
  proofs: {
    spreadsheetId: '1qpFo7kuB3HMfa19M1T8XGmZA5pK4YgUJ1dTLAbYyrCc',
    tab: 'Proofs',
    sheetUrl: 'https://docs.google.com/spreadsheets/d/1qpFo7kuB3HMfa19M1T8XGmZA5pK4YgUJ1dTLAbYyrCc/edit',
  },

  /** Google Drive folder that holds uploaded proof files. Share it with the departments that review proof. */
  proofFolderId: '1Aanzrvp9ixEN_rWPqlXzHMoBDt8CHc9v',
  proofFolderUrl: 'https://drive.google.com/drive/folders/1Aanzrvp9ixEN_rWPqlXzHMoBDt8CHc9v',
  maxUploadMb: 200,

  /** The page shows "Not updated" when the newest "Status Checked On" is older than this. */
  staleHours: 24,
  /** Reload the data on its own every N minutes while the page is open. */
  autoRefreshMinutes: 5,
};

export const SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file',
].join(' ');
