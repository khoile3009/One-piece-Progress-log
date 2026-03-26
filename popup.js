// Popup controller — wires up UI to API + stats

let currentStats = null;
let rawData = null;
let currentSortCol = 'matches';
let currentSortDir = 'desc';

document.addEventListener('DOMContentLoaded', () => {
  const fetchBtn = document.getElementById('fetchBtn');
  const statusEl = document.getElementById('status');
  const dashboard = document.getElementById('dashboard');
  const gameFilter = document.getElementById('gameFilter');
  const opponentSort = document.getElementById('opponentSort');

  // Load from IndexedDB (migrate from chrome.storage.local on first run)
  (async () => {
    try {
      await tournamentDB.init();
      await tournamentDB.migrateFromChromeStorage();
      rawData = await tournamentDB.getAllEvents();
      if (rawData.length > 0) {
        showDashboard(rawData);
        const lastSync = await tournamentDB.getMeta('lastSync');
        fetchBtn.textContent = 'Sync New';
        fetchBtn.title = lastSync ? `Last sync: ${new Date(lastSync).toLocaleString()}` : '';
      }
    } catch (err) {
      console.error('[BandaiTCG] DB load error:', err);
    }
  })();

  fetchBtn.addEventListener('click', async () => {
    const isFullRefresh = fetchBtn.dataset.mode === 'full';
    fetchBtn.disabled = true;
    fetchBtn.textContent = 'Loading...';
    statusEl.style.display = 'block';
    dashboard.style.display = 'none';

    try {
      const token = await getAuthToken();
      if (!token) {
        showStatus('Not logged in. Please open <b>bandai-tcg-plus.com</b> and log in first, then try again.');
        fetchBtn.disabled = false;
        fetchBtn.textContent = rawData?.length ? 'Sync New' : 'Fetch Data';
        return;
      }

      const api = new BandaiAPI(token);

      if (isFullRefresh) {
        await tournamentDB.clearAll();
        showStatus('<div class="spinner"></div><p>Full refresh — fetching all events...</p>');
        const allData = await api.getAllData('', (msg) => {
          showStatus(`<div class="spinner"></div><p>${msg}</p>`);
        });
        await tournamentDB.saveEvents(allData);
      } else {
        const storedIds = await tournamentDB.getStoredEventIds();
        const newData = await api.syncNewData(storedIds, (msg) => {
          showStatus(`<div class="spinner"></div><p>${msg}</p>`);
        });
        if (newData.length > 0) {
          await tournamentDB.saveEvents(newData);
        }
      }

      await tournamentDB.setMeta('lastSync', new Date().toISOString());
      rawData = await tournamentDB.getAllEvents();
      showDashboard(rawData);
      fetchBtn.textContent = 'Sync New';
      fetchBtn.dataset.mode = '';
    } catch (err) {
      showStatus(`Error: ${err.message}. Make sure you're logged into bandai-tcg-plus.com.`);
      console.error(err);
      fetchBtn.textContent = 'Retry';
    }

    fetchBtn.disabled = false;
  });

  // Full refresh button
  document.getElementById('fullRefreshBtn').addEventListener('click', () => {
    fetchBtn.dataset.mode = 'full';
    fetchBtn.click();
  });

  // Game filter
  gameFilter.addEventListener('change', () => {
    if (!rawData) return;
    showDashboard(rawData, gameFilter.value);
  });

  // Opponent search
  document.getElementById('opponentSearch').addEventListener('input', () => {
    if (currentStats) renderOpponentTable(currentStats, currentSortCol, currentSortDir);
  });

  // Opponent sort
  opponentSort.addEventListener('change', () => {
    if (!currentStats) return;
    currentSortCol = opponentSort.value;
    currentSortDir = 'desc';
    renderOpponentTable(currentStats, currentSortCol, currentSortDir);
    updateSortHeaders();
  });

  // CSV export
  document.getElementById('exportBtn').addEventListener('click', () => {
    if (!currentStats || !rawData) return;
    const csv = exportToCSV(currentStats, rawData);
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bandai_tcg_stats_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  });

  // Tabs
  document.querySelectorAll('[data-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-tab]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const tab = btn.dataset.tab;
      document.getElementById('tab-opponents').style.display = tab === 'opponents' ? '' : 'none';
      document.getElementById('tab-events').style.display = tab === 'events' ? '' : 'none';
      document.getElementById('opponentSort').style.display = tab === 'opponents' ? '' : 'none';
    });
  });

  // Sortable column headers
  document.querySelectorAll('th.sortable').forEach(th => {
    th.addEventListener('click', () => {
      const col = th.dataset.sort;
      if (currentSortCol === col) {
        currentSortDir = currentSortDir === 'desc' ? 'asc' : 'desc';
      } else {
        currentSortCol = col;
        currentSortDir = col === 'name' ? 'asc' : 'desc';
      }
      if (currentStats) renderOpponentTable(currentStats, currentSortCol, currentSortDir);
      updateSortHeaders();
    });
  });

  // Modal close handlers
  ['h2hModal', 'eventModal'].forEach(id => {
    const overlay = document.getElementById(id);
    overlay.querySelector('.modal-close').addEventListener('click', () => overlay.classList.remove('active'));
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.classList.remove('active'); });
  });
});

async function getAuthToken() {
  console.log('[BandaiTCG] Getting auth token...');

  // Find a bandai tab
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  let tabId = null;

  if (tabs[0]?.url?.includes('bandai-tcg-plus.com')) {
    tabId = tabs[0].id;
  } else {
    const bandaiTabs = await chrome.tabs.query({ url: 'https://www.bandai-tcg-plus.com/*' });
    console.log('[BandaiTCG] Found bandai tabs:', bandaiTabs.length);
    if (bandaiTabs.length > 0) tabId = bandaiTabs[0].id;
  }

  if (!tabId) {
    console.error('[BandaiTCG] No bandai tab found');
    return null;
  }

  console.log('[BandaiTCG] Extracting token from tab', tabId);

  try {
    // Execute in the MAIN world so we have access to the page's localStorage
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: () => {
        const keys = {};
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          keys[k] = (localStorage.getItem(k) || '').substring(0, 80);
        }
        console.log('[BandaiTCG] localStorage keys:', JSON.stringify(keys, null, 2));
        return localStorage.getItem('userToken');
      }
    });

    const token = results?.[0]?.result;
    console.log('[BandaiTCG] Token extracted, exists:', !!token, 'length:', token?.length || 0);
    return token || null;
  } catch (e) {
    console.error('[BandaiTCG] executeScript failed:', e.message);
    return null;
  }
}

function showStatus(html) {
  const el = document.getElementById('status');
  el.style.display = 'block';
  el.innerHTML = html;
}

function showDashboard(data, gameFilter = '') {
  const filtered = gameFilter
    ? data.filter(d => (d.event.game_title_language || d.event.game_title || '') === gameFilter)
    : data;

  currentStats = computeStats(filtered);
  const stats = currentStats;

  // Populate game filter dropdown
  const allGames = [...new Set(data.map(d => d.event.game_title_language || d.event.game_title || 'Unknown'))].sort();
  const gameSelect = document.getElementById('gameFilter');
  const currentVal = gameSelect.value;
  gameSelect.innerHTML = '<option value="">All Games</option>';
  allGames.forEach(g => {
    const opt = document.createElement('option');
    opt.value = g;
    opt.textContent = g;
    if (g === currentVal) opt.selected = true;
    gameSelect.appendChild(opt);
  });

  document.getElementById('status').style.display = 'none';
  document.getElementById('dashboard').style.display = 'block';

  // Summary cards
  document.getElementById('totalEvents').textContent = stats.totalEvents;
  document.getElementById('totalRounds').textContent = `${stats.totalRounds} rounds`;
  document.getElementById('winRate').textContent = `${getWinRate(stats.totalWins, stats.totalLosses, stats.totalDraws)}%`;
  document.getElementById('record').textContent = `${stats.totalWins}-${stats.totalLosses}-${stats.totalDraws}`;

  // Best rank
  const rankedEvents = stats.events.filter(e => e.rank != null);
  if (rankedEvents.length > 0) {
    const best = rankedEvents.reduce((a, b) => (a.rank <= b.rank ? a : b));
    document.getElementById('bestRank').textContent = `#${best.rank}`;
    document.getElementById('bestRankEvent').textContent = truncate(best.title, 20);
  } else {
    document.getElementById('bestRank').textContent = '-';
    document.getElementById('bestRankEvent').textContent = '-';
  }

  // Average rank
  if (rankedEvents.length > 0) {
    const avg = rankedEvents.reduce((s, e) => s + e.rank, 0) / rankedEvents.length;
    document.getElementById('avgRank').textContent = avg.toFixed(1);
    document.getElementById('avgWinRate').textContent = `across ${rankedEvents.length} events`;
  }

  // Show export button
  document.getElementById('exportBtn').style.display = 'inline-block';

  // Monthly chart
  renderMonthlyChart(stats);

  // Recent form strip
  renderRecentFormPopup(stats);

  // Day of week mini
  renderDayOfWeekMini(stats);

  // Tags
  renderPlayerTags(stats);

  // Tables
  renderOpponentTable(stats, currentSortCol, currentSortDir);
  renderEventTable(stats);
  updateSortHeaders();
}

function renderMonthlyChart(stats) {
  const container = document.getElementById('monthlyChart');
  container.innerHTML = '';

  const months = Object.keys(stats.monthlyStats).sort();
  if (months.length === 0) {
    container.innerHTML = '<p class="empty-msg">No data yet</p>';
    return;
  }

  const maxTotal = Math.max(...months.map(m => {
    const s = stats.monthlyStats[m];
    return s.wins + s.losses + s.draws;
  }));

  const maxHeight = 120;

  months.forEach(month => {
    const s = stats.monthlyStats[month];
    const total = s.wins + s.losses + s.draws;
    const scale = maxTotal > 0 ? maxHeight / maxTotal : 0;

    const group = document.createElement('div');
    group.className = 'bar-group';

    const tooltip = document.createElement('div');
    tooltip.className = 'bar-tooltip';
    tooltip.textContent = `${getWinRate(s.wins, s.losses, s.draws)}%`;

    const stack = document.createElement('div');
    stack.className = 'bar-stack';

    if (s.wins > 0) {
      const bar = document.createElement('div');
      bar.className = 'bar-segment';
      bar.style.height = `${s.wins * scale}px`;
      bar.style.background = 'var(--green)';
      bar.title = `${s.wins} wins`;
      stack.appendChild(bar);
    }
    if (s.draws > 0) {
      const bar = document.createElement('div');
      bar.className = 'bar-segment';
      bar.style.height = `${s.draws * scale}px`;
      bar.style.background = 'var(--yellow)';
      bar.title = `${s.draws} draws`;
      stack.appendChild(bar);
    }
    if (s.losses > 0) {
      const bar = document.createElement('div');
      bar.className = 'bar-segment';
      bar.style.height = `${s.losses * scale}px`;
      bar.style.background = 'var(--red)';
      bar.title = `${s.losses} losses`;
      stack.appendChild(bar);
    }

    const label = document.createElement('div');
    label.className = 'bar-label';
    // Format: Jan '25
    const [y, m] = month.split('-');
    const monthNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    label.textContent = `${monthNames[parseInt(m)-1]} '${y.slice(2)}`;

    group.appendChild(tooltip);
    group.appendChild(stack);
    group.appendChild(label);
    container.appendChild(group);
  });
}

function renderOpponentTable(stats, sortBy = 'matches', sortDir = 'desc') {
  const tbody = document.getElementById('opponentTable');
  tbody.innerHTML = '';

  const query = (document.getElementById('opponentSearch')?.value || '').toLowerCase().trim();
  let opponents = [...stats.opponentList];
  if (query) {
    opponents = opponents.filter(o => o.name.toLowerCase().includes(query) || o.id.toLowerCase().includes(query));
  }
  const dir = sortDir === 'asc' ? 1 : -1;
  if (sortBy === 'name') {
    opponents.sort((a, b) => dir * a.name.localeCompare(b.name));
  } else if (sortBy === 'matches') {
    opponents.sort((a, b) => dir * (a.totalMatches - b.totalMatches));
  } else if (sortBy === 'losses') {
    opponents.sort((a, b) => dir * (a.losses - b.losses) || a.winRate - b.winRate);
  } else if (sortBy === 'winrate') {
    opponents.sort((a, b) => dir * (a.winRate - b.winRate));
  } else if (sortBy === 'events') {
    opponents.sort((a, b) => dir * (a.eventCount - b.eventCount));
  }

  opponents.forEach(opp => {
    const tr = document.createElement('tr');
    tr.className = 'clickable-row';
    tr.innerHTML = `
      <td>${escHtml(opp.name)}${opp.id !== opp.name ? `<br><span style="font-size:10px;color:var(--text-dim)">${escHtml(opp.id)}</span>` : ''}</td>
      <td>${opp.totalMatches}</td>
      <td class="record">
        <span class="tag tag-win">${opp.wins}W</span>
        <span class="tag tag-loss">${opp.losses}L</span>
        ${opp.draws ? `<span class="tag tag-draw">${opp.draws}D</span>` : ''}
      </td>
      <td style="color:${opp.winRate >= 50 ? 'var(--green)' : 'var(--red)'}">${opp.winRate.toFixed(0)}%</td>
      <td>${opp.eventCount}</td>
    `;
    tr.addEventListener('click', () => showH2HPopup(opp.id, opp.name));
    tbody.appendChild(tr);
  });

  if (opponents.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty-msg">No opponent data</td></tr>';
  }
}

function updateSortHeaders() {
  document.querySelectorAll('th.sortable').forEach(th => {
    th.classList.remove('sort-asc', 'sort-desc');
    if (th.dataset.sort === currentSortCol) {
      th.classList.add(currentSortDir === 'asc' ? 'sort-asc' : 'sort-desc');
    }
  });
}

function renderEventTable(stats) {
  const tbody = document.getElementById('eventTable');
  tbody.innerHTML = '';

  stats.events.forEach(evt => {
    const wr = getWinRate(evt.wins, evt.losses, evt.draws);
    const tr = document.createElement('tr');
    tr.className = 'clickable-event';
    tr.innerHTML = `
      <td style="white-space:nowrap;color:var(--text-dim)">${formatDate(evt.date)}</td>
      <td title="${escHtml(evt.title)}">${escHtml(truncate(evt.title, 35))}</td>
      <td class="record">
        <span class="tag tag-win">${evt.wins}W</span>
        <span class="tag tag-loss">${evt.losses}L</span>
        ${evt.draws ? `<span class="tag tag-draw">${evt.draws}D</span>` : ''}
      </td>
      <td style="color:${wr >= 50 ? 'var(--green)' : 'var(--red)'}">${wr}%</td>
      <td class="rank">${evt.rank != null ? '#' + evt.rank : '-'}</td>
    `;
    tr.addEventListener('click', () => showEventPopup(evt));
    tbody.appendChild(tr);
  });

  if (stats.events.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty-msg">No events found</td></tr>';
  }
}

function renderRecentFormPopup(stats) {
  const strip = document.getElementById('recentFormStrip');
  strip.innerHTML = '';

  const results = stats.recentForm.recentResults.slice(-10);
  results.forEach(r => {
    const dot = document.createElement('div');
    dot.className = `form-dot form-dot-${r}`;
    dot.textContent = r === 'win' ? 'W' : r === 'loss' ? 'L' : 'D';
    strip.appendChild(dot);
  });

  const form10 = stats.recentForm.last10;
  const diff = form10.winRate - stats.recentForm.overall;
  const arrow = diff > 5 ? '\u2191' : diff < -5 ? '\u2193' : '\u2192';
  const color = diff > 5 ? 'var(--green)' : diff < -5 ? 'var(--red)' : 'var(--text-dim)';
  document.getElementById('formSummary').innerHTML =
    `<span style="color:${color};font-weight:600">${form10.winRate.toFixed(0)}% ${arrow}</span> vs ${stats.recentForm.overall.toFixed(0)}% overall`;
}

function renderDayOfWeekMini(stats) {
  const container = document.getElementById('dayOfWeekMini');
  container.innerHTML = '';

  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const data = days.map(d => stats.dayOfWeek[d]);

  // Find best/worst for coloring
  const rates = data.map(d => {
    const total = d.wins + d.losses + d.draws;
    return total > 0 ? (d.wins / total * 100) : -1;
  });
  const validRates = rates.filter(r => r >= 0);
  const maxRate = validRates.length > 0 ? Math.max(...validRates) : 0;
  const minRate = validRates.length > 0 ? Math.min(...validRates) : 0;

  days.forEach((day, i) => {
    const d = data[i];
    const total = d.wins + d.losses + d.draws;
    const wr = total > 0 ? (d.wins / total * 100) : -1;

    const cell = document.createElement('div');
    cell.className = 'dow-cell';

    if (wr < 0) {
      cell.innerHTML = `<div class="dow-label">${day}</div><div class="dow-value" style="color:var(--text-dim)">-</div>`;
    } else {
      // Color intensity based on win rate
      let bgColor, textColor;
      if (wr >= 60) { bgColor = 'rgba(78,204,163,0.15)'; textColor = 'var(--green)'; }
      else if (wr >= 50) { bgColor = 'rgba(78,204,163,0.08)'; textColor = 'var(--green)'; }
      else if (wr >= 40) { bgColor = 'rgba(245,197,66,0.1)'; textColor = 'var(--yellow)'; }
      else { bgColor = 'rgba(233,69,96,0.12)'; textColor = 'var(--red)'; }

      cell.style.background = bgColor;
      cell.innerHTML = `<div class="dow-label">${day}</div><div class="dow-value" style="color:${textColor}">${wr.toFixed(0)}%</div>`;
      cell.title = `${d.wins}W-${d.losses}L${d.draws ? '-'+d.draws+'D' : ''} (${d.events} events)`;
    }
    container.appendChild(cell);
  });
}

function truncate(str, max) {
  if (!str) return '';
  return str.length > max ? str.substring(0, max) + '...' : str;
}

function formatDate(dateStr) {
  if (!dateStr) return '-';
  try {
    const d = new Date(dateStr);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit' });
  } catch {
    return dateStr.substring(0, 10);
  }
}

function escHtml(str) {
  const div = document.createElement('div');
  div.textContent = str || '';
  return div.innerHTML;
}

function renderPlayerTags(stats) {
  const container = document.getElementById('playerTags');
  const section = document.getElementById('tagsSection');
  container.innerHTML = '';

  const tags = stats.playerTags || [];
  if (tags.length === 0) {
    section.style.display = 'none';
    return;
  }

  section.style.display = '';
  tags.forEach(tag => {
    const el = document.createElement('div');
    el.className = 'player-tag';
    el.innerHTML = `<span class="tag-icon">${tag.icon}</span><span style="color:${tag.color}">${tag.label}</span><span class="tag-tooltip">${escHtml(tag.desc)}</span>`;
    container.appendChild(el);
  });
}

function showH2HPopup(oppId, oppName) {
  if (!currentStats) return;
  const timeline = currentStats.h2hTimeline[oppId] || [];
  if (timeline.length === 0) return;

  document.getElementById('h2hTitle').textContent = `vs ${escHtml(oppName)}`;

  const wins = timeline.filter(m => m.result === 'win').length;
  const losses = timeline.filter(m => m.result === 'loss').length;
  const draws = timeline.length - wins - losses;
  const wr = (wins / timeline.length * 100).toFixed(0);

  document.getElementById('h2hSummary').innerHTML = `
    <span class="tag tag-win">${wins}W</span>
    <span class="tag tag-loss">${losses}L</span>
    ${draws ? `<span class="tag tag-draw">${draws}D</span>` : ''}
    <span style="margin-left:6px;color:${wins >= losses ? 'var(--green)' : 'var(--red)'};font-weight:600">${wr}%</span>
    <span style="color:var(--text-dim);margin-left:6px;font-size:11px">${timeline.length} matches</span>
  `;

  const container = document.getElementById('h2hMatches');
  container.innerHTML = '';
  [...timeline].reverse().forEach(m => {
    const div = document.createElement('div');
    div.className = 'modal-match';
    const cls = m.result === 'win' ? 'mr-win' : m.result === 'loss' ? 'mr-loss' : 'mr-draw';
    const lbl = m.result === 'win' ? 'W' : m.result === 'loss' ? 'L' : 'D';
    div.innerHTML = `
      <div class="modal-result ${cls}">${lbl}</div>
      <div class="modal-info">${escHtml(truncate(m.event, 40))}${m.round ? ` (R${m.round})` : ''}
        <div class="modal-sub">${formatDate(m.date)}</div>
      </div>
    `;
    container.appendChild(div);
  });

  document.getElementById('h2hModal').classList.add('active');
}

function showEventPopup(evt) {
  if (!currentStats) return;
  const rounds = currentStats.eventRounds[evt.id] || [];

  document.getElementById('eventModalTitle').textContent = truncate(evt.title, 40);

  const wrColor = evt.winRate >= 50 ? 'var(--green)' : 'var(--red)';
  document.getElementById('eventModalSummary').innerHTML = `
    <div style="margin-bottom:6px;color:var(--text-dim);font-size:11px">${formatDate(evt.date)}${evt.rank != null ? ` \u2022 Rank #${evt.rank}` : ''}</div>
    <span class="tag tag-win">${evt.wins}W</span>
    <span class="tag tag-loss">${evt.losses}L</span>
    ${evt.draws ? `<span class="tag tag-draw">${evt.draws}D</span>` : ''}
    <span style="margin-left:6px;color:${wrColor};font-weight:600">${evt.winRate.toFixed(0)}%</span>
  `;

  const container = document.getElementById('eventModalRounds');
  container.innerHTML = '';

  if (rounds.length === 0) {
    container.innerHTML = '<div style="color:var(--text-dim);padding:10px;font-size:11px;">No round data</div>';
  } else {
    rounds.forEach(r => {
      const div = document.createElement('div');
      div.className = 'modal-match';
      let cls, lbl;
      if (r.isBye) { cls = ''; lbl = 'BYE'; }
      else if (r.result === 'win') { cls = 'mr-win'; lbl = 'W'; }
      else if (r.result === 'loss') { cls = 'mr-loss'; lbl = 'L'; }
      else { cls = 'mr-draw'; lbl = 'D'; }

      div.innerHTML = `
        <div class="modal-result ${cls}" ${r.isBye ? 'style="background:var(--surface2);color:var(--text-dim)"' : ''}>${lbl}</div>
        <div class="modal-info">R${r.round || '?'} vs ${escHtml(r.opponents)}
          <div class="modal-sub">${r.isBye ? 'Bye' : `Game score: ${r.winCount}-${r.loseCount}`}</div>
        </div>
      `;
      container.appendChild(div);
    });
  }

  document.getElementById('eventModal').classList.add('active');
}
