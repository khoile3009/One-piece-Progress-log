# Bandai TCG Tournament Stats

A Chrome extension that analyzes your Bandai TCG tournament performance with detailed statistics, charts, and opponent tracking. Works with data from [bandai-tcg-plus.com](https://www.bandai-tcg-plus.com).

## Features

- **Overall Stats** -- Win rate, record (W-L-D), best finish, streaks, and more
- **Opponent Tracking** -- Sortable table of all opponents with head-to-head records, win rates, and click-through match history
- **Performance Charts** -- Win rate trends (cumulative, per-event, monthly), monthly breakdown, win rate by event size
- **Day-of-Week & Round Analysis** -- See which days and round positions you perform best in
- **Recent Form** -- Visual indicator of your last 10/20 match results vs career average
- **Game Filtering** -- Filter all stats by specific Bandai TCG game titles (Digimon, One Piece, Dragon Ball, etc.)
- **CSV Export** -- Export full match history for external analysis
- **Incremental Sync** -- Only fetches new events after the first load, powered by IndexedDB local storage

## Installation

1. Clone or download this repository
2. Open `chrome://extensions/` in Chrome
3. Enable **Developer mode** (top-right toggle)
4. Click **Load unpacked** and select this directory
5. (Optional) Pin the extension to your toolbar

## Usage

1. Log into [bandai-tcg-plus.com](https://www.bandai-tcg-plus.com) in a browser tab
2. Click the extension icon to open the dashboard
3. Click **Fetch Data** (first time) or **Sync New** (subsequent times)
4. Use the game filter dropdown to focus on a specific game
5. Click any opponent row in the dashboard for a full head-to-head breakdown
6. Use **Full Refresh** to re-download all events from scratch if needed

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
├── popup.html / js      Compact popup UI (720px)
├── dashboard.html / js  Full dashboard UI (1200px max-width)
└── icons/               Extension icons (16, 48, 128px)
```

## How It Works

1. **Auth** -- The extension reads your login token from `bandai-tcg-plus.com`'s localStorage
2. **Fetch** -- Calls the Bandai TCG Plus API to retrieve your event list and match histories
3. **Store** -- Each event is saved individually in IndexedDB, keyed by event ID
4. **Sync** -- On subsequent refreshes, only new events are fetched (compares API event list against stored IDs)
5. **Compute** -- `computeStats()` processes all stored events into aggregated statistics
6. **Render** -- Dashboard and popup display the computed stats with charts and sortable tables

## Permissions

| Permission | Reason |
|---|---|
| `storage` | Persist tournament data in IndexedDB |
| `activeTab` | Access the active tab for token extraction |
| `scripting` | Inject scripts to read the auth token |
| `https://api.bandai-tcg-plus.com/*` | Fetch tournament data from the API |
| `https://www.bandai-tcg-plus.com/*` | Read auth token from the website |

## Tech

- Manifest V3 Chrome Extension
- Vanilla JS (no frameworks or build tools)
- IndexedDB for persistent local storage with incremental sync
- Canvas-based charts (dashboard) and DOM-based charts (popup)
