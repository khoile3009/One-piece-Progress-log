// IndexedDB storage layer for incremental tournament data

const DB_NAME = 'BandaiTCGStats';
const DB_VERSION = 1;
const STORE_NAME = 'events';
const META_STORE = 'meta';

class TournamentDB {
  constructor() {
    this.db = null;
  }

  async init() {
    if (this.db) return;

    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'eventId' });
          store.createIndex('gameTitle', 'gameTitle', { unique: false });
          store.createIndex('date', 'date', { unique: false });
        }
        if (!db.objectStoreNames.contains(META_STORE)) {
          db.createObjectStore(META_STORE, { keyPath: 'key' });
        }
      };

      request.onsuccess = (e) => {
        this.db = e.target.result;
        resolve();
      };

      request.onerror = (e) => reject(e.target.error);
    });
  }

  // Get all stored event IDs
  async getStoredEventIds() {
    await this.init();
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const request = store.getAllKeys();
      request.onsuccess = () => resolve(new Set(request.result));
      request.onerror = (e) => reject(e.target.error);
    });
  }

  // Save an array of { event, history } records
  async saveEvents(records) {
    await this.init();
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);

      for (const record of records) {
        const rawId = record.event.event_id || record.event.id || record.event.eventId || record.event.event_schedule_id;
        if (!rawId) continue;
        const eventId = String(rawId);

        store.put({
          eventId,
          gameTitle: record.event.game_title_language || record.event.game_title || 'Unknown',
          date: record.event.start_datetime || '',
          event: record.event,
          history: record.history,
        });
      }

      tx.oncomplete = () => resolve();
      tx.onerror = (e) => reject(e.target.error);
    });
  }

  // Get all events, optionally filtered by game title
  async getAllEvents(gameFilter = '') {
    await this.init();
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const results = [];

      let request;
      if (gameFilter) {
        const index = store.index('gameTitle');
        request = index.openCursor(IDBKeyRange.only(gameFilter));
      } else {
        request = store.openCursor();
      }

      request.onsuccess = (e) => {
        const cursor = e.target.result;
        if (cursor) {
          results.push({ event: cursor.value.event, history: cursor.value.history });
          cursor.continue();
        } else {
          resolve(results);
        }
      };
      request.onerror = (e) => reject(e.target.error);
    });
  }

  // Get all unique game titles
  async getGameTitles() {
    await this.init();
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(STORE_NAME, 'readonly');
      const index = tx.objectStore(STORE_NAME).index('gameTitle');
      const request = index.openKeyCursor(null, 'nextunique');
      const titles = [];

      request.onsuccess = (e) => {
        const cursor = e.target.result;
        if (cursor) {
          titles.push(cursor.key);
          cursor.continue();
        } else {
          resolve(titles.sort());
        }
      };
      request.onerror = (e) => reject(e.target.error);
    });
  }

  // Get total event count
  async getEventCount() {
    await this.init();
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(STORE_NAME, 'readonly');
      const request = tx.objectStore(STORE_NAME).count();
      request.onsuccess = () => resolve(request.result);
      request.onerror = (e) => reject(e.target.error);
    });
  }

  // Set metadata (e.g., last sync timestamp)
  async setMeta(key, value) {
    await this.init();
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(META_STORE, 'readwrite');
      tx.objectStore(META_STORE).put({ key, value });
      tx.oncomplete = () => resolve();
      tx.onerror = (e) => reject(e.target.error);
    });
  }

  // Get metadata
  async getMeta(key) {
    await this.init();
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(META_STORE, 'readonly');
      const request = tx.objectStore(META_STORE).get(key);
      request.onsuccess = () => resolve(request.result?.value || null);
      request.onerror = (e) => reject(e.target.error);
    });
  }

  // Clear all event data (for full refresh)
  async clearAll() {
    await this.init();
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction([STORE_NAME, META_STORE], 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.objectStore(META_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = (e) => reject(e.target.error);
    });
  }

  // Migrate from chrome.storage.local (one-time import)
  async migrateFromChromeStorage() {
    await this.init();
    const count = await this.getEventCount();
    if (count > 0) return false; // already has data

    return new Promise((resolve) => {
      chrome.storage.local.get(['tournamentData'], async (result) => {
        if (result.tournamentData && result.tournamentData.length > 0) {
          await this.saveEvents(result.tournamentData);
          await this.setMeta('lastSync', new Date().toISOString());
          // Clean up old storage
          chrome.storage.local.remove(['tournamentData']);
          resolve(true);
        } else {
          resolve(false);
        }
      });
    });
  }
}

// Singleton instance
const tournamentDB = new TournamentDB();
