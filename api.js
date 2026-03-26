// API service layer for Bandai TCG Plus
const API_BASE = 'https://api.bandai-tcg-plus.com';

class BandaiAPI {
  constructor(token) {
    this.token = token;
    console.log('[BandaiTCG] API initialized, token length:', token?.length || 0);
  }

  async apiFetch(path, params = {}) {
    const url = new URL(`${API_BASE}${path}`);
    Object.entries(params).forEach(([k, v]) => {
      if (Array.isArray(v)) {
        v.forEach(item => url.searchParams.append(`${k}[]`, item));
      } else if (v !== undefined && v !== null && v !== '') {
        url.searchParams.set(k, v);
      }
    });

    console.log('[BandaiTCG] Fetching:', url.toString());

    const res = await window.fetch(url.toString(), {
      headers: { 'X-Authentication': this.token }
    });

    console.log('[BandaiTCG] Response:', res.status, path);

    if (!res.ok) throw new Error(`API error: ${res.status} for ${path}`);
    const data = await res.json();
    if (!data.success) throw new Error(`API returned failure for ${path}`);
    return data.success;
  }

  // Fetch all events (handles pagination)
  async getAllEvents(gameTitleId = '') {
    const limit = 50;
    let offset = 0;
    let allEvents = [];

    while (true) {
      const data = await this.apiFetch('/api/user/my/event', {
        selected_tab: 3,
        past_event_display_flg: 1,
        favorite: 0,
        game_title_id: gameTitleId,
        limit,
        offset
      });

      allEvents = allEvents.concat(data.events || []);
      if (!data.events || data.events.length < limit || allEvents.length >= data.total) {
        break;
      }
      offset += limit;
    }

    return allEvents;
  }

  // Fetch match history for an event
  async getEventHistory(eventId) {
    try {
      return await this.apiFetch(`/api/user/event/${eventId}/history`);
    } catch (e) {
      // Try battle royale format
      try {
        return await this.apiFetch(`/api/user/event/${eventId}/history/battle_royale`);
      } catch (e2) {
        // Try auto-matching format
        try {
          const data = await this.apiFetch(`/api/user/event/${eventId}/automatching/history`);
          // Normalize auto-matching format to match swiss format
          if (data.match_history) {
            data.rounds = data.match_history.map((m, i) => ({
              round_no: i + 1,
              win_count: m.win_count,
              lose_count: m.opponent_win_count,
              draw_count: 0,
              is_by_win: false,
              opponent_users: [{
                player_name: m.opponent_name,
                membership_number: m.opponent_membership_number
              }]
            }));
          }
          return data;
        } catch (e3) {
          console.warn(`Could not fetch history for event ${eventId}`, e3);
          return null;
        }
      }
    }
  }

  // Fetch all data: events + their histories
  async getAllData(gameTitleId = '', onProgress = () => {}) {
    onProgress('Fetching events...');
    const events = await this.getAllEvents(gameTitleId);
    onProgress(`Found ${events.length} events. Fetching match histories...`);

    // Log first event to see field names
    if (events.length > 0) {
      console.log('[BandaiTCG] Sample event object keys:', Object.keys(events[0]));
      console.log('[BandaiTCG] Sample event object:', JSON.stringify(events[0], null, 2));
    }

    const results = [];
    for (let i = 0; i < events.length; i++) {
      const event = events[i];
      const eventId = event.event_id || event.id || event.eventId || event.event_schedule_id;
      onProgress(`Fetching history ${i + 1}/${events.length}: ${event.title || event.event_series_title || 'Event'}`);

      if (!eventId) {
        console.warn('[BandaiTCG] No event ID found, keys:', Object.keys(event));
        console.warn('[BandaiTCG] Event object:', JSON.stringify(event).substring(0, 500));
        results.push({ event, history: null });
        continue;
      }

      const history = await this.getEventHistory(eventId);
      results.push({ event, history });

      // Small delay to avoid rate limiting
      if (i < events.length - 1) {
        await new Promise(r => setTimeout(r, 200));
      }
    }

    return results;
  }

  // Incremental sync: only fetch events not already in the database
  async syncNewData(storedEventIds, onProgress = () => {}) {
    onProgress('Checking for new events...');
    const allEvents = await this.getAllEvents('');

    const storedCount = storedEventIds.size;
    const newEvents = allEvents.filter(event => {
      const eventId = event.event_id || event.id || event.eventId || event.event_schedule_id;
      return eventId && !storedEventIds.has(String(eventId));
    });
    console.log(`[BandaiTCG] ${allEvents.length} total events, ${storedCount} stored, ${newEvents.length} new`);

    if (newEvents.length === 0) {
      onProgress('All events up to date!');
      return [];
    }

    onProgress(`Found ${newEvents.length} new event${newEvents.length > 1 ? 's' : ''}. Fetching histories...`);

    const results = [];
    for (let i = 0; i < newEvents.length; i++) {
      const event = newEvents[i];
      const eventId = event.event_id || event.id || event.eventId || event.event_schedule_id;
      onProgress(`Fetching ${i + 1}/${newEvents.length}: ${event.title || event.event_series_title || 'Event'}`);

      const history = await this.getEventHistory(eventId);
      results.push({ event, history });

      if (i < newEvents.length - 1) {
        await new Promise(r => setTimeout(r, 200));
      }
    }

    return results;
  }
}
