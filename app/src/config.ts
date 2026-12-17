// All settings for the tracker. Edit this file on GitHub and commit to main:
// the site rebuilds and redeploys by itself.

export const CONFIG = {
  /**
   * Web app URL of the Apps Script in the BTY workbook (Extensions > Apps Script > Deploy).
   * All reads and inputs go through it; no Google Cloud project is needed.
   */
  scriptUrl: 'https://script.google.com/macros/s/AKfycbzOBzodRdxLzxBJzOqm3dQfcdV3MqtgK0NelqtW6H5kU7k_Vq-bcdi_rfiVg0c0f2Cl/exec',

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

  /** Drive folder (owned by the Apps Script account) that holds proof files. Share it with the departments that review proof. */
  proofFolderUrl: 'https://drive.google.com/drive/folders/15caka9YSWU3tQbVQuuZBjlIkVL_Ktplr',
  maxUploadMb: 25,

  /** The page shows "Not updated" when the newest "Status Checked On" is older than this. */
  staleHours: 24,
  // High volume orders: at or above this amount (PHP), or more than this many units.
  highValuePhp: 8000,
  highUnits: 5,
  /** Reload the data on its own every N minutes while the page is open. */
  autoRefreshMinutes: 5,
  /** How often (seconds) the page asks whether either sheet changed; it reloads right away when one did. */
  changeCheckSeconds: 20,
};
