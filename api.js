// API service layer for Bandai TCG Plus
const API_BASE = 'https://api.bandai-tcg-plus.com';

class BandaiAPI {
  constructor(token) {
    this.token = token;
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

    const res = await window.fetch(url.toString(), {
      headers: { 'X-Authentication': this.token }
    });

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
      try {
        return await this.apiFetch(`/api/user/event/${eventId}/history/battle_royale`);
      } catch (e2) {
        try {
          const data = await this.apiFetch(`/api/user/event/${eventId}/automatching/history`);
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

    const results = [];
    for (let i = 0; i < events.length; i++) {
      const event = events[i];
      const eventId = event.event_id || event.id || event.eventId || event.event_schedule_id;
      onProgress(`Fetching history ${i + 1}/${events.length}: ${event.title || event.event_series_title || 'Event'}`);

      if (!eventId) {
        results.push({ event, history: null });
        continue;
      }

      const history = await this.getEventHistory(eventId);
      results.push({ event, history });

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

    const newEvents = allEvents.filter(event => {
      const eventId = event.event_id || event.id || event.eventId || event.event_schedule_id;
      return eventId && !storedEventIds.has(String(eventId));
    });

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
