# Bandai TCG Tournament Stats

A Chrome extension that analyzes your Bandai TCG tournament performance with detailed statistics, charts, and opponent tracking. Works with data from [bandai-tcg-plus.com](https://www.bandai-tcg-plus.com).

![Dashboard](docs/dashboard.png)

## Installation

Works on any Chromium browser (Chrome, Brave, Edge). No build step and no account needed -- the extension runs entirely on your machine and reads your own tournament data from your bandai-tcg-plus.com login.

1. Download or clone this repository
   ```
   git clone https://github.com/khoile3009/One-piece-Progress-log.git
   ```
2. Open your browser's extension page
   - **Chrome**: Navigate to `chrome://extensions/`
   - **Brave**: Navigate to `brave://extensions/`
   - **Edge**: Navigate to `edge://extensions/`
3. Enable **Developer mode** using the toggle in the top-right corner
4. Click **Load unpacked**
5. Select the folder you cloned/downloaded (the one containing `manifest.json`)
6. The extension icon should appear in your toolbar. If not, click the puzzle piece icon and pin **Bandai TCG Tournament Stats**

### First run

1. Open [bandai-tcg-plus.com](https://www.bandai-tcg-plus.com) in a tab and **log in**
2. Click the extension icon -- the dashboard opens in a new tab
3. Click **Fetch Data** to pull your tournament history (the first load may take a minute)

See [Usage](#usage) for everything you can do from there.

### Updating

To update to the latest version:
1. Pull the latest changes (`git pull`) or re-download the repository
2. Go back to the extensions page
3. Click the reload icon on the Bandai TCG Tournament Stats card

## Features

- **Overall Stats** -- Win rate, record (W-L-D), best finish, streaks, and more
- **Achievements** -- Auto-generated player tags like "Champion", "1-Loss Merchant", "Hot Streak", "Slow Starter", etc. with hover tooltips
- **Opponent Tracking** -- Searchable, sortable table of all opponents with head-to-head records and win rates. Click any opponent to see full match history
- **Event History** -- Click any event to see round-by-round results with opponent names and game scores
- **Performance Charts** -- Win rate trends (cumulative, per-event, monthly), monthly breakdown, win rate by event size
- **Day-of-Week Analysis** -- See which days you perform best on
- **Recent Form** -- Visual indicator of your last 10/20 match results vs career average
- **Game Filtering** -- Filter all stats by specific Bandai TCG game titles (Digimon, One Piece, Dragon Ball, etc.)
- **Event Type Filtering** -- Filter by event tier: Store Tournament, Release Event, Store Premier, or Official / Premier
- **CSV Export** -- Export full match history for external analysis
- **PDF Export** -- Save the whole dashboard as a PDF via a print-friendly layout
- **Incremental Sync** -- Only fetches new events after the first load, powered by IndexedDB local storage

## Usage

1. Open [bandai-tcg-plus.com](https://www.bandai-tcg-plus.com) in a browser tab and **log in**
2. Click the extension icon to open the dashboard
3. Click **Fetch Data** -- this pulls all your tournament history (first time may take a minute)
4. On subsequent visits, click **Sync New** to only fetch new events since last sync
5. Use the **game filter** dropdown to focus on a specific game (One Piece, Digimon, etc.)
6. **Click any opponent** to see your full head-to-head history against them
7. **Click any event** to see the round-by-round breakdown
8. **Search** for specific opponents using the search box in the opponents table
9. Use **Full Refresh** if you need to re-download all events from scratch
10. Use **Export CSV** to download your data for spreadsheets or external analysis
11. Use **Export PDF** to save the dashboard as a PDF (pick "Save as PDF" in the print dialog)

## Project Structure

```
bandai_tcg_statistics/
├── manifest.json        Chrome extension config (Manifest V3)
├── background.js        Service worker -- opens dashboard on icon click
├── content.js           Content script injected on bandai-tcg-plus.com
├── page_script.js       Extracts auth token from page localStorage
├── api.js               API client for Bandai TCG Plus (BandaiAPI class)
├── db.js                IndexedDB storage layer (TournamentDB class)
├── stats.js             Statistics computation engine
├── dashboard.html / js  Full dashboard UI (1200px max-width)
└── icons/               Extension icons (16, 48, 128px)
```

## How It Works

1. **Auth** -- The extension reads your login token from `bandai-tcg-plus.com`'s localStorage
2. **Fetch** -- Calls the Bandai TCG Plus API to retrieve your event list and match histories
3. **Store** -- Each event is saved individually in IndexedDB, keyed by event ID
4. **Sync** -- On subsequent refreshes, only new events are fetched (compares API event list against stored IDs)
5. **Compute** -- `computeStats()` processes all stored events into aggregated statistics
6. **Render** -- The dashboard displays the computed stats with charts and sortable tables

## Permissions

| Permission | Reason |
|---|---|
| `storage` | Persist tournament data in IndexedDB |
| `https://api.bandai-tcg-plus.com/*` | Fetch tournament data from the API |
| `https://www.bandai-tcg-plus.com/*` | Read auth token from the website |

## Tech

- Manifest V3 Chrome Extension
- Vanilla JS (no frameworks or build tools)
- IndexedDB for persistent local storage with incremental sync
- Canvas-based charts
