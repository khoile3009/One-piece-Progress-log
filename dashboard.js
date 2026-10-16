// Dashboard controller

let currentStats = null;
let rawData = null;
let dashSortCol = "matches";
let dashSortDir = "desc";

// Hit regions for clickable chart bars: { canvasId: [{ x, y, w, h, label, events }] }
const chartHitRegions = {};

const CATEGORY_ORDER = [
    "Store Tournament",
    "Release Event",
    "Store Premier",
    "Official / Premier",
];
const CATEGORY_CLASS = {
    "Store Tournament": "cat-store",
    "Release Event": "cat-release",
    "Store Premier": "cat-premier",
    "Official / Premier": "cat-official",
};

const COLORS = {
    green: "#4ecca3",
    red: "#e94560",
    yellow: "#f5c542",
    blue: "#4a9eff",
    grid: "#1c1c32",
    text: "#7a7a9a",
    line: "#e94560",
    fill: "rgba(233, 69, 96, 0.1)",
};

document.addEventListener("DOMContentLoaded", () => {
    const fetchBtn = document.getElementById("fetchBtn");
    const fullRefreshBtn = document.getElementById("fullRefreshBtn");
    const gameFilter = document.getElementById("gameFilter");

    // Load from IndexedDB (migrate from chrome.storage.local on first run)
    (async () => {
        try {
            await tournamentDB.init();
            await tournamentDB.migrateFromChromeStorage();
            rawData = await tournamentDB.getAllEvents();
            if (rawData.length > 0) {
                showDashboard(rawData);
                const lastSync = await tournamentDB.getMeta("lastSync");
                fetchBtn.textContent = "Sync New";
                if (lastSync) {
                    fetchBtn.title = `Last sync: ${new Date(lastSync).toLocaleString()}`;
                }
            }
        } catch (err) {
            console.error("[BandaiTCG] DB load error:", err);
        }
    })();

    fetchBtn.addEventListener("click", () => doSync(false));

    fullRefreshBtn.addEventListener("click", () => {
        if (
            confirm("This will re-download all events from scratch. Continue?")
        ) {
            doSync(true);
        }
    });

    async function doSync(fullRefresh) {
        fetchBtn.disabled = true;
        fullRefreshBtn.disabled = true;
        fetchBtn.textContent = "Loading...";
        showStatus('<div class="spinner"></div><p>Connecting...</p>');

        try {
            const token = await getAuthToken();
            if (!token) {
                showStatus(
                    "Not logged in. Open <b>bandai-tcg-plus.com</b> in another tab and log in first.",
                );
                fetchBtn.disabled = false;
                fullRefreshBtn.disabled = false;
                fetchBtn.textContent = rawData?.length
                    ? "Sync New"
                    : "Fetch Data";
                return;
            }

            const api = new BandaiAPI(token);

            if (fullRefresh) {
                // Do not wipe existing data: saveEvents() merges fetched history
                // with stored history and preserves non-censored player names/IDs
                // when the API returns censored data for the same rounds.
                showStatus(
                    '<div class="spinner"></div><p>Full refresh — fetching all events...</p>',
                );
                const allData = await api.getAllData("", (msg) => {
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

            await tournamentDB.setMeta("lastSync", new Date().toISOString());
            rawData = await tournamentDB.getAllEvents();
            showDashboard(rawData);
            fetchBtn.textContent = "Sync New";
        } catch (err) {
            showStatus(`Error: ${err.message}`);
            console.error(err);
            fetchBtn.textContent = "Retry";
        }
        fetchBtn.disabled = false;
        fullRefreshBtn.disabled = false;
    }

    gameFilter.addEventListener("change", () => {
        if (rawData) showDashboard(rawData);
    });

    document.getElementById("categoryFilter").addEventListener("change", () => {
        if (rawData) showDashboard(rawData);
    });

    // Opponent search
    document.getElementById("opponentSearch").addEventListener("input", () => {
        if (currentStats)
            renderOpponentTable(currentStats, dashSortCol, dashSortDir);
    });

    // Sortable opponent column headers
    document.querySelectorAll("th.sortable-dash").forEach((th) => {
        th.addEventListener("click", () => {
            const col = th.dataset.sort;
            if (dashSortCol === col) {
                dashSortDir = dashSortDir === "desc" ? "asc" : "desc";
            } else {
                dashSortCol = col;
                dashSortDir = col === "name" ? "asc" : "desc";
            }
            if (currentStats)
                renderOpponentTable(currentStats, dashSortCol, dashSortDir);
            updateDashSortHeaders();
        });
    });

    // Trend chart toggle
    document.querySelectorAll("[data-trend]").forEach((btn) => {
        btn.addEventListener("click", () => {
            document
                .querySelectorAll("[data-trend]")
                .forEach((b) => b.classList.remove("active"));
            btn.classList.add("active");
            if (currentStats) drawTrendChart(currentStats, btn.dataset.trend);
        });
    });

    // Recent form toggle
    document.querySelectorAll("[data-form]").forEach((btn) => {
        btn.addEventListener("click", () => {
            document
                .querySelectorAll("[data-form]")
                .forEach((b) => b.classList.remove("active"));
            btn.classList.add("active");
            if (currentStats)
                renderRecentForm(currentStats, parseInt(btn.dataset.form));
        });
    });

    // CSV export
    document.getElementById("exportBtn").addEventListener("click", () => {
        if (!currentStats || !rawData) return;
        const csv = exportToCSV(currentStats, rawData);
        const blob = new Blob([csv], { type: "text/csv" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `bandai_tcg_stats_${new Date().toISOString().slice(0, 10)}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    });

    // PDF export: print dialog with the @media print stylesheet applied;
    // the user picks "Save as PDF" as the destination
    document.getElementById("exportPdfBtn").addEventListener("click", () => {
        window.print();
    });

    // JSON export: download full IndexedDB backup
    document.getElementById("exportJsonBtn").addEventListener("click", async () => {
        try {
            const records = await tournamentDB.exportAllEvents();
            const json = JSON.stringify(records, null, 2);
            const blob = new Blob([json], { type: "application/json" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `bandai_tcg_backup_${new Date().toISOString().slice(0, 10)}.json`;
            a.click();
            URL.revokeObjectURL(url);
        } catch (err) {
            showStatus(`Export error: ${err.message}`);
            console.error(err);
        }
    });

    // PNG export: render stats + trend chart + achievement tags to a PNG image
    document.getElementById("exportPngBtn").addEventListener("click", async () => {
        if (!currentStats) return;
        try {
            const s = currentStats;
            const width = 900;
            const height = 900;

            const offCanvas = document.createElement("canvas");
            offCanvas.width = width;
            offCanvas.height = height;
            const ctx = offCanvas.getContext("2d");

            // ── Palette ──
            const BG = "#0b0b14";
            const SURFACE = "#141422";
            const BORDER = "#2a2a44";
            const TEXT = "#e8e8f0";
            const DIM = "#7a7a9a";
            const ACCENT = "#e94560";
            const GREEN = "#4ecca3";
            const YELLOW = "#f5c542";
            const BLUE = "#4a9eff";
            const RED = "#e94560";

            // ── Helpers ──
            const wrapText = (ctx, text, x, y, maxWidth, lineHeight) => {
                const words = text.split(" ");
                let line = "";
                let lines = [];
                for (let n = 0; n < words.length; n++) {
                    const testLine = line + words[n] + " ";
                    const metrics = ctx.measureText(testLine);
                    if (metrics.width > maxWidth && n > 0) {
                        lines.push(line);
                        line = words[n] + " ";
                    } else {
                        line = testLine;
                    }
                }
                lines.push(line);
                lines.forEach((l, i) => ctx.fillText(l, x, y + i * lineHeight));
                return lines.length;
            };

            const roundedRect = (ctx, x, y, w, h, r) => {
                ctx.beginPath();
                ctx.moveTo(x + r, y);
                ctx.lineTo(x + w - r, y);
                ctx.quadraticCurveTo(x + w, y, x + w, y + r);
                ctx.lineTo(x + w, y + h - r);
                ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
                ctx.lineTo(x + r, y + h);
                ctx.quadraticCurveTo(x, y + h, x, y + h - r);
                ctx.lineTo(x, y + r);
                ctx.quadraticCurveTo(x, y, x + r, y);
                ctx.closePath();
            };

            const tagChip = (ctx, x, y, label, color) => {
                const pad = 6;
                const textW = ctx.measureText(label).width;
                const chipW = textW + pad * 2;
                const chipH = 22;
                roundedRect(ctx, x, y, chipW, chipH, 11);
                ctx.fillStyle = color;
                ctx.fill();
                ctx.fillStyle = "#0b0b14";
                ctx.font = "bold 11px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
                ctx.fillText(label, x + pad, y + pad + 8);
            };

            // ── Background ──
            ctx.fillStyle = BG;
            ctx.fillRect(0, 0, width, height);

            // Subtle grid pattern
            ctx.strokeStyle = BORDER;
            ctx.lineWidth = 1;
            for (let i = 40; i < width; i += 40) {
                ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, height); ctx.stroke();
            }
            for (let i = 40; i < height; i += 40) {
                ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(width, i); ctx.stroke();
            }

            // ── Header ──
            ctx.fillStyle = TEXT;
            ctx.font = "bold 24px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
            ctx.fillText("Bandai TCG", 40, 55);
            ctx.fillStyle = ACCENT;
            ctx.fillText("Tournament Stats", 190, 55);

            ctx.fillStyle = DIM;
            ctx.font = "14px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
            ctx.fillText(`Generated ${new Date().toLocaleDateString()}`, 40, 75);

            // ── Summary Row ──
            const startY = 110;
            const cardW = (width - 80 - 30) / 3;
            const statCards = [
                { label: "Events Played", value: s.totalEvents, color: BLUE },
                { label: "Rounds Played", value: s.totalRounds, color: TEXT },
                { label: "Win Rate", value: `${getWinRate(s.totalWins, s.totalLosses, s.totalDraws)}%`, color: s.totalWins / (s.totalWins + s.totalLosses + s.totalDraws) >= 0.5 ? GREEN : RED },
                { label: "Record", value: `${s.totalWins}W - ${s.totalLosses}L - ${s.totalDraws}D`, color: TEXT },
                { label: "Unique Opponents", value: s.opponentList.length, color: BLUE },
                { label: "Best Streak", value: `${Math.max(s.streaks.longestWin, s.streaks.longestLoss)}`, color: YELLOW },
            ];

            statCards.forEach((card, i) => {
                const col = i % 3;
                const row = Math.floor(i / 3);
                const x = 40 + col * (cardW + 15);
                const y = startY + row * 75;
                roundedRect(ctx, x, y, cardW, 60, 10);
                ctx.fillStyle = SURFACE;
                ctx.fill();
                ctx.strokeStyle = BORDER;
                ctx.stroke();

                ctx.fillStyle = DIM;
                ctx.font = "10px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
                ctx.fillText(card.label, x + 15, y + 22);

                ctx.fillStyle = card.color;
                ctx.font = "bold 20px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
                ctx.fillText(String(card.value), x + 15, y + 48);
            });

            const summaryEndY = startY + Math.ceil(statCards.length / 3) * 75 + 20;

            // ── Player Tags ──
            const tags = s.playerTags || [];
            ctx.fillStyle = TEXT;
            ctx.font = "bold 16px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
            ctx.fillText("Achievements", 40, summaryEndY + 25);

            if (tags.length > 0) {
                const tagXStart = 40;
                let tagX = tagXStart;
                let tagY = summaryEndY + 50;
                let rowHeight = 0;

                tags.forEach(tag => {
                    const pad = 8;
                    const textW = ctx.measureText(tag.label).width;
                    const chipW = textW + pad * 2 + 20; // + icon space
                    const chipH = 30;

                    if (tagX + chipW > width - 40) {
                        tagX = tagXStart;
                        tagY += rowHeight + 12;
                        rowHeight = 0;
                    }

                    // Icon
                    ctx.font = "16px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
                    ctx.fillText(tag.icon, tagX + 6, tagY + chipH / 2 + 5);

                    roundedRect(ctx, tagX + 22, tagY, chipW - 22, chipH, 12);
                    ctx.fillStyle = tag.color;
                    ctx.fill();
                    ctx.fillStyle = "#0b0b14";
                    ctx.font = "bold 11px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
                    ctx.fillText(tag.label, tagX + 32, tagY + chipH / 2 + 5);

                    tagX += chipW + 10;
                    rowHeight = Math.max(rowHeight, chipH);
                });
            } else {
                ctx.fillStyle = DIM;
                ctx.font = "14px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
                ctx.fillText("No achievements yet.", 40, summaryEndY + 55);
            }

            const tagsEndY = summaryEndY + (tags.length > 0 ? 100 : 60) + 30;

            // ── Win Rate Chart ──
            ctx.fillStyle = TEXT;
            ctx.font = "bold 16px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
            ctx.fillText("Win Rate Trend", 40, tagsEndY + 25);

            const trendCanvas = document.getElementById("trendChart");
            if (trendCanvas && trendCanvas.getContext) {
                const chartW = width - 80;
                const chartH = 200;
                ctx.drawImage(trendCanvas, 40, tagsEndY + 35, chartW, chartH);
            }

            // ── Footer ──
            ctx.fillStyle = DIM;
            ctx.font = "11px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
            ctx.fillText("Generated with Bandai TCG Tournament Stats extension", 40, height - 20);
            ctx.fillText(`Data as of ${new Date().toLocaleString()}`, width - 300, height - 20);

            // Download
            const url = offCanvas.toDataURL("image/png");
            const downloadLink = document.createElement("a");
            downloadLink.href = url;
            downloadLink.download = `bandai_tcg_stats_${new Date().toISOString().slice(0, 10)}.png`;
            downloadLink.click();
            URL.revokeObjectURL(url);
        } catch (err) {
            showStatus(`Export error: ${err.message}`);
            console.error(err);
        }
    });

    // JSON import: trigger hidden file input
    document.getElementById("importJsonBtn").addEventListener("click", () => {
        document.getElementById("importJsonInput").click();
    });

    // JSON import: read file, parse, merge into IndexedDB, refresh dashboard
    document.getElementById("importJsonInput").addEventListener("change", async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        try {
            const text = await file.text();
            const records = JSON.parse(text);
            if (!Array.isArray(records)) throw new Error("Invalid JSON format: expected an array");

            const result = await tournamentDB.importEvents(records);
            rawData = await tournamentDB.getAllEvents();
            showDashboard(rawData);
            showStatus(`Imported ${result.imported} event${result.imported !== 1 ? 's' : ''}.`);
        } catch (err) {
            showStatus(`Import error: ${err.message}`);
            console.error(err);
        }
        e.target.value = '';
    });

    // H2H modal
    document.getElementById("h2hClose").addEventListener("click", () => {
        document.getElementById("h2hModal").classList.remove("active");
    });
    document.getElementById("h2hModal").addEventListener("click", (e) => {
        if (e.target === e.currentTarget) {
            e.currentTarget.classList.remove("active");
        }
    });

    // Event detail modal
    document.getElementById("eventModalClose").addEventListener("click", () => {
        document.getElementById("eventModal").classList.remove("active");
    });
    document.getElementById("eventModal").addEventListener("click", (e) => {
        if (e.target === e.currentTarget) {
            e.currentTarget.classList.remove("active");
        }
    });

    // Games list modal
    document.getElementById("gamesModalClose").addEventListener("click", () => {
        document.getElementById("gamesModal").classList.remove("active");
    });
    document.getElementById("gamesModal").addEventListener("click", (e) => {
        if (e.target === e.currentTarget) {
            e.currentTarget.classList.remove("active");
        }
    });

    // Canvas click handlers for chart bars
    ["monthlyChart", "dayOfWeekChart", "sizeChart", "categoryChart"].forEach(
        (canvasId) => {
            document.getElementById(canvasId).addEventListener("click", (e) => {
                const regions = chartHitRegions[canvasId];
                if (!regions || !regions.length) return;
                const rect = e.target.getBoundingClientRect();
                const mx = e.clientX - rect.left;
                const my = e.clientY - rect.top;
                for (const r of regions) {
                    if (
                        mx >= r.x &&
                        mx <= r.x + r.w &&
                        my >= r.y &&
                        my <= r.y + r.h
                    ) {
                        showGamesModal(r.label, r.events);
                        break;
                    }
                }
            });
        },
    );
});

// ── Auth ──

async function getAuthToken() {
    // First check if we already have a cached token from the content script
    const cached = await chrome.storage.session.get(["authToken"]);
    if (cached.authToken) return cached.authToken;

    // Ask the content script on bandai-tcg-plus.com to extract the token
    const tabs = await chrome.tabs.query({
        url: "https://www.bandai-tcg-plus.com/*",
    });
    if (tabs.length === 0) return null;

    try {
        const response = await chrome.tabs.sendMessage(tabs[0].id, {
            type: "REQUEST_TOKEN",
        });
        if (response?.token) {
            chrome.storage.session.set({ authToken: response.token });
            return response.token;
        }
    } catch (e) {
        console.error("[BandaiTCG] Token request failed:", e.message);
    }
    return null;
}

// ── UI ──

function showStatus(html) {
    document.getElementById("status").style.display = "block";
    document.getElementById("status").innerHTML = html;
    document.getElementById("dashboard").style.display = "none";
}

function showDashboard(data) {
    const gameFilterVal = document.getElementById("gameFilter").value;
    const categoryFilterVal = document.getElementById("categoryFilter").value;

    const filtered = data.filter(
        (d) =>
            (!gameFilterVal ||
                (d.event.game_title_language || d.event.game_title || "") ===
                    gameFilterVal) &&
            (!categoryFilterVal ||
                getEventCategory(d.event) === categoryFilterVal),
    );

    currentStats = computeStats(filtered);
    const s = currentStats;

    // Populate game filter
    const allGames = [
        ...new Set(
            data.map(
                (d) =>
                    d.event.game_title_language ||
                    d.event.game_title ||
                    "Unknown",
            ),
        ),
    ].sort();
    const sel = document.getElementById("gameFilter");
    const cur = sel.value;
    sel.innerHTML = '<option value="">All Games</option>';
    allGames.forEach((g) => {
        const opt = document.createElement("option");
        opt.value = g;
        opt.textContent = g;
        if (g === cur) opt.selected = true;
        sel.appendChild(opt);
    });

    // Populate category filter
    const allCategories = [
        ...new Set(data.map((d) => getEventCategory(d.event))),
    ].sort((a, b) => CATEGORY_ORDER.indexOf(a) - CATEGORY_ORDER.indexOf(b));
    const catSel = document.getElementById("categoryFilter");
    const curCat = catSel.value;
    catSel.innerHTML = '<option value="">All Event Types</option>';
    allCategories.forEach((c) => {
        const opt = document.createElement("option");
        opt.value = c;
        opt.textContent = c;
        if (c === curCat) opt.selected = true;
        catSel.appendChild(opt);
    });

    document.getElementById("status").style.display = "none";
    document.getElementById("dashboard").style.display = "block";

    // Summary cards
    document.getElementById("totalEvents").textContent = s.totalEvents;
    document.getElementById("totalRounds").textContent =
        `${s.totalRounds} rounds played`;
    document.getElementById("winRate").textContent =
        `${getWinRate(s.totalWins, s.totalLosses, s.totalDraws)}%`;
    document.getElementById("record").textContent =
        `${s.totalWins}W - ${s.totalLosses}L - ${s.totalDraws}D`;

    // Streak
    const streak = s.streaks.current;
    const streakEl = document.getElementById("currentStreak");
    if (streak.type === "win") {
        streakEl.innerHTML = `<span class="color-green">${streak.count}W</span>`;
    } else if (streak.type === "loss") {
        streakEl.innerHTML = `<span class="color-red">${streak.count}L</span>`;
    } else if (streak.type === "draw") {
        streakEl.textContent = `${streak.count}D`;
    } else {
        streakEl.textContent = "-";
    }
    document.getElementById("streakDetail").textContent =
        `Best: ${s.streaks.longestWin}W | Worst: ${s.streaks.longestLoss}L`;

    // Best rank
    const ranked = s.events.filter((e) => e.rank != null);
    if (ranked.length > 0) {
        const best = ranked.reduce((a, b) => (a.rank <= b.rank ? a : b));
        document.getElementById("bestRank").textContent = `#${best.rank}`;
        document.getElementById("bestRankEvent").textContent = truncate(
            best.title,
            28,
        );
    } else {
        document.getElementById("bestRank").textContent = "-";
        document.getElementById("bestRankEvent").textContent = "-";
    }

    // Opponents
    document.getElementById("uniqueOpponents").textContent =
        s.opponentList.length;
    const repeats = s.opponentList.filter((o) => o.eventCount > 1).length;
    document.getElementById("repeatOpponents").textContent =
        `${repeats} faced multiple times`;

    // Recent form card
    const form10 = s.recentForm.last10;
    const formEl = document.getElementById("recentForm");
    const formDiff = form10.winRate - s.recentForm.overall;
    let formColor, arrowClass;
    if (formDiff > 5) {
        formColor = "color-green";
        arrowClass = "form-up";
    } else if (formDiff < -5) {
        formColor = "color-red";
        arrowClass = "form-down";
    } else {
        formColor = "";
        arrowClass = "form-neutral";
    }
    formEl.className = `value ${formColor}`;
    formEl.innerHTML = `${form10.winRate.toFixed(0)}%<span class="form-arrow ${arrowClass}">${formDiff > 5 ? "\u2191" : formDiff < -5 ? "\u2193" : "\u2192"}</span>`;
    document.getElementById("recentFormDetail").textContent =
        `${form10.wins}W-${form10.losses}L vs ${s.recentForm.overall.toFixed(0)}% overall`;

    // Show export buttons
    document.getElementById("exportBtn").style.display = "inline-block";
    document.getElementById("exportPdfBtn").style.display = "inline-block";
    document.getElementById("exportJsonBtn").style.display = "inline-block";
    document.getElementById("exportPngBtn").style.display = "inline-block";

    // Charts
    const activeMode =
        document.querySelector("[data-trend].active")?.dataset.trend ||
        "cumulative";
    drawTrendChart(s, activeMode);
    drawMonthlyChart(s);
    drawSizeChart(s);
    drawCategoryChart(s);
    drawDayOfWeekChart(s);
    renderPlayerTags(s);

    // Recent form strip
    const activeFormN = parseInt(
        document.querySelector("[data-form].active")?.dataset.form || "10",
    );
    renderRecentForm(s, activeFormN);

    // Tables
    renderOpponentTable(s, dashSortCol, dashSortDir);
    updateDashSortHeaders();
    renderEventTable(s);
}

// ── Charts ──

function setupCanvas(canvasId) {
    const canvas = document.getElementById(canvasId);
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    // Skip resizing when the canvas isn't laid out (hidden/zero-size window):
    // writing a 0 bitmap height would zero the aspect-derived CSS height for good.
    if (rect.width > 0 && rect.height > 0) {
        canvas.width = rect.width * dpr;
        canvas.height = rect.height * dpr;
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);
    return { ctx, w: rect.width, h: rect.height };
}

function drawTrendChart(stats, mode) {
    const { ctx, w, h } = setupCanvas("trendChart");
    const pad = { top: 20, right: 20, bottom: 40, left: 45 };
    const cw = w - pad.left - pad.right;
    const ch = h - pad.top - pad.bottom;

    let points = [];

    if (mode === "cumulative") {
        points = stats.eventTrend.map((e, i) => ({
            x: i,
            y: e.cumulativeWinRate,
            label: formatDateShort(e.date),
            detail: `${e.cumulativeWinRate.toFixed(1)}%`,
        }));
    } else if (mode === "per-event") {
        points = stats.eventTrend.map((e, i) => ({
            x: i,
            y: e.winRate,
            label: formatDateShort(e.date),
            detail: `${e.winRate.toFixed(0)}%`,
        }));
    } else if (mode === "monthly") {
        const months = Object.keys(stats.monthlyStats).sort();
        points = months.map((m, i) => {
            const s = stats.monthlyStats[m];
            const wr =
                s.wins + s.losses + s.draws > 0
                    ? (s.wins / (s.wins + s.losses + s.draws)) * 100
                    : 0;
            const [y, mo] = m.split("-");
            return {
                x: i,
                y: wr,
                label: `${shortMonth(parseInt(mo))} '${y.slice(2)}`,
                detail: `${wr.toFixed(1)}%`,
            };
        });
    }

    if (points.length === 0) {
        ctx.fillStyle = COLORS.text;
        ctx.font = "13px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("No data yet", w / 2, h / 2);
        return;
    }

    const maxY = 100;
    const xScale = points.length > 1 ? cw / (points.length - 1) : cw;

    // Grid + labels
    ctx.strokeStyle = COLORS.grid;
    ctx.lineWidth = 1;
    ctx.fillStyle = COLORS.text;
    ctx.font = "11px sans-serif";
    ctx.textAlign = "right";

    for (let pct = 0; pct <= 100; pct += 25) {
        const y = pad.top + ch - (pct / maxY) * ch;
        ctx.beginPath();
        ctx.moveTo(pad.left, y);
        ctx.lineTo(w - pad.right, y);
        ctx.stroke();
        ctx.fillText(`${pct}%`, pad.left - 8, y + 4);
    }

    // 50% reference line
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.setLineDash([4, 4]);
    const y50 = pad.top + ch - (50 / maxY) * ch;
    ctx.beginPath();
    ctx.moveTo(pad.left, y50);
    ctx.lineTo(w - pad.right, y50);
    ctx.stroke();
    ctx.setLineDash([]);

    // Line
    ctx.strokeStyle = COLORS.line;
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.beginPath();

    const coords = points.map((p, i) => ({
        px: pad.left + (points.length > 1 ? i * xScale : cw / 2),
        py: pad.top + ch - (p.y / maxY) * ch,
    }));

    // Fill under line
    ctx.beginPath();
    ctx.moveTo(coords[0].px, pad.top + ch);
    coords.forEach((c) => ctx.lineTo(c.px, c.py));
    ctx.lineTo(coords[coords.length - 1].px, pad.top + ch);
    ctx.closePath();
    ctx.fillStyle = COLORS.fill;
    ctx.fill();

    // Line stroke
    ctx.beginPath();
    coords.forEach((c, i) =>
        i === 0 ? ctx.moveTo(c.px, c.py) : ctx.lineTo(c.px, c.py),
    );
    ctx.strokeStyle = COLORS.line;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Dots
    coords.forEach((c, i) => {
        ctx.beginPath();
        ctx.arc(c.px, c.py, 3, 0, Math.PI * 2);
        ctx.fillStyle = COLORS.line;
        ctx.fill();
    });

    // X labels (show subset to avoid overlap)
    ctx.fillStyle = COLORS.text;
    ctx.font = "10px sans-serif";
    ctx.textAlign = "center";
    const maxLabels = Math.floor(cw / 60);
    const step = Math.max(1, Math.ceil(points.length / maxLabels));
    points.forEach((p, i) => {
        if (i % step === 0 || i === points.length - 1) {
            ctx.fillText(p.label, coords[i].px, h - pad.bottom + 16);
        }
    });

    // End value label
    const last = points[points.length - 1];
    const lastCoord = coords[coords.length - 1];
    ctx.fillStyle = COLORS.line;
    ctx.font = "bold 12px sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(last.detail, lastCoord.px + 8, lastCoord.py + 4);
}

function drawMonthlyChart(stats) {
    const { ctx, w, h } = setupCanvas("monthlyChart");
    const pad = { top: 10, right: 10, bottom: 40, left: 35 };
    const months = Object.keys(stats.monthlyStats).sort();
    chartHitRegions["monthlyChart"] = [];

    if (months.length === 0) {
        ctx.fillStyle = COLORS.text;
        ctx.font = "13px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("No data yet", w / 2, h / 2);
        return;
    }

    // Group events by month
    const eventsByMonth = {};
    stats.events.forEach((evt) => {
        const mk = (evt.date || "").substring(0, 7);
        if (!eventsByMonth[mk]) eventsByMonth[mk] = [];
        eventsByMonth[mk].push(evt);
    });

    const cw = w - pad.left - pad.right;
    const ch = h - pad.top - pad.bottom;
    const barWidth = Math.min(40, (cw / months.length) * 0.7);
    const gap = (cw - barWidth * months.length) / (months.length + 1);

    const maxVal = Math.max(
        ...months.map((m) => {
            const s = stats.monthlyStats[m];
            return s.wins + s.losses + s.draws;
        }),
    );

    months.forEach((m, i) => {
        const s = stats.monthlyStats[m];
        const total = s.wins + s.losses + s.draws;
        const x = pad.left + gap + i * (barWidth + gap);

        const wH = (s.wins / maxVal) * ch;
        const lH = (s.losses / maxVal) * ch;
        const dH = (s.draws / maxVal) * ch;
        const totalH = wH + lH + dH;

        let yPos = pad.top + ch;

        ctx.fillStyle = COLORS.green;
        ctx.fillRect(x, yPos - wH, barWidth, wH);
        yPos -= wH;

        ctx.fillStyle = COLORS.yellow;
        ctx.fillRect(x, yPos - dH, barWidth, dH);
        yPos -= dH;

        ctx.fillStyle = COLORS.red;
        ctx.fillRect(x, yPos - lH, barWidth, lH);

        const wr = total > 0 ? ((s.wins / total) * 100).toFixed(0) : "0";
        ctx.fillStyle = COLORS.text;
        ctx.font = "10px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(`${wr}%`, x + barWidth / 2, yPos - lH - 4);

        const [y, mo] = m.split("-");
        const label = `${shortMonth(parseInt(mo))} '${y.slice(2)}`;
        ctx.fillText(label, x + barWidth / 2, h - pad.bottom + 16);

        chartHitRegions["monthlyChart"].push({
            x,
            y: pad.top + ch - totalH,
            w: barWidth,
            h: totalH,
            label: `${shortMonth(parseInt(mo))} 20${y.slice(2)}`,
            events: eventsByMonth[m] || [],
        });
    });
}

function drawSizeChart(stats) {
    const { ctx, w, h } = setupCanvas("sizeChart");
    const pad = { top: 10, right: 20, bottom: 20, left: 10 };
    chartHitRegions["sizeChart"] = [];

    // Bucket events by number of rounds
    const buckets = {};
    const eventsByBucket = {};
    stats.events.forEach((e) => {
        let label;
        const r = e.totalRounds;
        if (r <= 3) label = "1-3 rounds";
        else if (r <= 5) label = "4-5 rounds";
        else if (r <= 7) label = "6-7 rounds";
        else label = "8+ rounds";

        if (!buckets[label]) {
            buckets[label] = { wins: 0, losses: 0, draws: 0, events: 0 };
            eventsByBucket[label] = [];
        }
        buckets[label].wins += e.wins;
        buckets[label].losses += e.losses;
        buckets[label].draws += e.draws;
        buckets[label].events++;
        eventsByBucket[label].push(e);
    });

    const order = ["1-3 rounds", "4-5 rounds", "6-7 rounds", "8+ rounds"];
    const labels = order.filter((l) => buckets[l]);

    if (labels.length === 0) {
        ctx.fillStyle = COLORS.text;
        ctx.font = "13px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("No data yet", w / 2, h / 2);
        return;
    }

    const cw = w - pad.left - pad.right;
    const ch = h - pad.top - pad.bottom;
    const rowH = Math.min(36, ch / labels.length);

    labels.forEach((label, i) => {
        const b = buckets[label];
        const total = b.wins + b.losses + b.draws;
        const wr = total > 0 ? b.wins / total : 0;
        const lr = total > 0 ? b.losses / total : 0;
        const y = pad.top + i * rowH + rowH * 0.2;
        const barH = rowH * 0.45;
        const maxBarW = cw * 0.55;
        const labelX = pad.left;
        const barX = pad.left + cw * 0.28;

        ctx.fillStyle = COLORS.text;
        ctx.font = "12px sans-serif";
        ctx.textAlign = "left";
        ctx.fillText(label, labelX, y + barH / 2 + 4);

        ctx.fillStyle = COLORS.grid;
        ctx.fillRect(barX, y, maxBarW, barH);

        ctx.fillStyle = COLORS.green;
        ctx.fillRect(barX, y, maxBarW * wr, barH);

        ctx.fillStyle = COLORS.red;
        ctx.fillRect(barX + maxBarW * wr, y, maxBarW * lr, barH);

        ctx.fillStyle = COLORS.text;
        ctx.font = "11px sans-serif";
        ctx.textAlign = "left";
        ctx.fillText(
            `${(wr * 100).toFixed(0)}% (${b.events} events)`,
            barX + maxBarW + 8,
            y + barH / 2 + 4,
        );

        chartHitRegions["sizeChart"].push({
            x: barX,
            y,
            w: maxBarW,
            h: barH,
            label,
            events: eventsByBucket[label],
        });
    });
}

// ── Day of Week Chart ──

function drawDayOfWeekChart(stats) {
    const { ctx, w, h } = setupCanvas("dayOfWeekChart");
    const pad = { top: 10, right: 10, bottom: 40, left: 35 };
    const dayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const dayIndexMap = {
        Mon: 1,
        Tue: 2,
        Wed: 3,
        Thu: 4,
        Fri: 5,
        Sat: 6,
        Sun: 0,
    };
    const data = dayNames.map((d) => stats.dayOfWeek[d]);
    const hasData = data.some((d) => d.wins + d.losses + d.draws > 0);
    chartHitRegions["dayOfWeekChart"] = [];

    if (!hasData) {
        ctx.fillStyle = COLORS.text;
        ctx.font = "13px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("No data yet", w / 2, h / 2);
        return;
    }

    // Group events by day of week
    const eventsByDay = {};
    dayNames.forEach((d) => {
        eventsByDay[d] = [];
    });
    stats.events.forEach((evt) => {
        if (!evt.date) return;
        const dayIdx = new Date(evt.date).getDay();
        const dayName = dayNames.find((d) => dayIndexMap[d] === dayIdx);
        if (dayName) eventsByDay[dayName].push(evt);
    });

    const cw = w - pad.left - pad.right;
    const ch = h - pad.top - pad.bottom;
    const maxVal = Math.max(...data.map((d) => d.wins + d.losses + d.draws));
    const barWidth = Math.min(40, (cw / dayNames.length) * 0.7);
    const gap = (cw - barWidth * dayNames.length) / (dayNames.length + 1);

    dayNames.forEach((day, i) => {
        const d = data[i];
        const total = d.wins + d.losses + d.draws;
        if (total === 0) return;

        const x = pad.left + gap + i * (barWidth + gap);
        const wH = (d.wins / maxVal) * ch;
        const lH = (d.losses / maxVal) * ch;
        const dH = (d.draws / maxVal) * ch;
        const totalH = wH + lH + dH;

        let yPos = pad.top + ch;

        ctx.fillStyle = COLORS.green;
        ctx.fillRect(x, yPos - wH, barWidth, wH);
        yPos -= wH;

        ctx.fillStyle = COLORS.yellow;
        ctx.fillRect(x, yPos - dH, barWidth, dH);
        yPos -= dH;

        ctx.fillStyle = COLORS.red;
        ctx.fillRect(x, yPos - lH, barWidth, lH);

        const wr = total > 0 ? ((d.wins / total) * 100).toFixed(0) : "0";
        ctx.fillStyle = COLORS.text;
        ctx.font = "10px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(`${wr}%`, x + barWidth / 2, yPos - lH - 4);

        ctx.fillText(day, x + barWidth / 2, h - pad.bottom + 16);

        ctx.fillStyle = "rgba(255,255,255,0.3)";
        ctx.font = "9px sans-serif";
        ctx.fillText(`${d.events}ev`, x + barWidth / 2, h - pad.bottom + 28);

        chartHitRegions["dayOfWeekChart"].push({
            x,
            y: pad.top + ch - totalH,
            w: barWidth,
            h: totalH,
            label: day,
            events: eventsByDay[day],
        });
    });
}

// ── Player Tags ──

function renderPlayerTags(stats) {
    const container = document.getElementById("playerTags");
    const panel = document.getElementById("tagsPanel");
    container.innerHTML = "";

    const tags = stats.playerTags || [];
    if (tags.length === 0) {
        panel.style.display = "none";
        return;
    }

    panel.style.display = "";
    tags.forEach((tag) => {
        const el = document.createElement("div");
        el.className = "player-tag";
        el.style.borderColor = tag.color + "44";
        el.innerHTML = `<span class="tag-icon">${tag.icon}</span><span class="tag-label" style="color:${tag.color}">${tag.label}</span><span class="tag-tooltip">${esc(tag.desc)}</span>`;
        container.appendChild(el);
    });
}

function drawCategoryChart(stats) {
    const { ctx, w, h } = setupCanvas("categoryChart");
    const pad = { top: 10, right: 20, bottom: 20, left: 10 };
    chartHitRegions["categoryChart"] = [];

    const buckets = {};
    const eventsByBucket = {};
    stats.events.forEach((e) => {
        const label = e.category || "Store Tournament";
        if (!buckets[label]) {
            buckets[label] = { wins: 0, losses: 0, draws: 0, events: 0 };
            eventsByBucket[label] = [];
        }
        buckets[label].wins += e.wins;
        buckets[label].losses += e.losses;
        buckets[label].draws += e.draws;
        buckets[label].events++;
        eventsByBucket[label].push(e);
    });

    const labels = CATEGORY_ORDER.filter((l) => buckets[l]);

    if (labels.length === 0) {
        ctx.fillStyle = COLORS.text;
        ctx.font = "13px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("No data yet", w / 2, h / 2);
        return;
    }

    const cw = w - pad.left - pad.right;
    const ch = h - pad.top - pad.bottom;
    const rowH = Math.min(36, ch / labels.length);

    labels.forEach((label, i) => {
        const b = buckets[label];
        const total = b.wins + b.losses + b.draws;
        const wr = total > 0 ? b.wins / total : 0;
        const lr = total > 0 ? b.losses / total : 0;
        const y = pad.top + i * rowH + rowH * 0.2;
        const barH = rowH * 0.45;
        const maxBarW = cw * 0.55;
        const labelX = pad.left;
        const barX = pad.left + cw * 0.28;

        ctx.fillStyle = COLORS.text;
        ctx.font = "12px sans-serif";
        ctx.textAlign = "left";
        ctx.fillText(label, labelX, y + barH / 2 + 4);

        ctx.fillStyle = COLORS.grid;
        ctx.fillRect(barX, y, maxBarW, barH);

        ctx.fillStyle = COLORS.green;
        ctx.fillRect(barX, y, maxBarW * wr, barH);

        ctx.fillStyle = COLORS.red;
        ctx.fillRect(barX + maxBarW * wr, y, maxBarW * lr, barH);

        ctx.fillStyle = COLORS.text;
        ctx.font = "11px sans-serif";
        ctx.textAlign = "left";
        ctx.fillText(
            `${(wr * 100).toFixed(0)}% (${b.events} event${b.events !== 1 ? "s" : ""})`,
            barX + maxBarW + 8,
            y + barH / 2 + 4,
        );

        chartHitRegions["categoryChart"].push({
            x: barX,
            y,
            w: maxBarW,
            h: barH,
            label,
            events: eventsByBucket[label],
        });
    });
}

// ── Event Detail Modal ──

function showEventModal(evt) {
    if (!currentStats) return;
    const rounds = currentStats.eventRounds[evt.id] || [];

    const modal = document.getElementById("eventModal");
    document.getElementById("eventModalTitle").textContent = truncate(
        evt.title,
        50,
    );

    const wrColor = evt.winRate >= 50 ? "var(--green)" : "var(--red)";
    document.getElementById("eventModalSummary").innerHTML = `
    <div style="margin-bottom:8px;color:var(--text-dim)">${formatDateShort(evt.date)}${evt.rank != null ? ` \u2022 Rank #${evt.rank}` : ""}</div>
    ${evt.category ? `<span class="tag ${CATEGORY_CLASS[evt.category] || "cat-store"}" style="margin-right:8px">${evt.category}</span>` : ""}
    <span class="tag tag-win">${evt.wins}W</span>
    <span class="tag tag-loss">${evt.losses}L</span>
    ${evt.draws ? `<span class="tag tag-draw">${evt.draws}D</span>` : ""}
    <span style="margin-left:8px;color:${wrColor};font-weight:600">${evt.winRate.toFixed(0)}% win rate</span>
  `;

    const container = document.getElementById("eventModalRounds");
    container.innerHTML = "";

    if (rounds.length === 0) {
        container.innerHTML =
            '<div style="color:var(--text-dim);padding:12px;">No round data available</div>';
    } else {
        rounds.forEach((r) => {
            const div = document.createElement("div");
            div.className = "h2h-match";
            let rClass, rLabel;
            if (r.isBye) {
                rClass = "";
                rLabel = "BYE";
            } else if (r.result === "win") {
                rClass = "h2h-win";
                rLabel = "W";
            } else if (r.result === "loss") {
                rClass = "h2h-loss";
                rLabel = "L";
            } else {
                rClass = "h2h-draw";
                rLabel = "D";
            }

            div.innerHTML = `
        <div class="h2h-result ${rClass}" style="${r.isBye ? "background:var(--surface2);color:var(--text-dim)" : ""}">${rLabel}</div>
        <div class="h2h-info">
          <div class="h2h-event">R${r.round || "?"} vs ${esc(r.opponents)}</div>
          <div class="h2h-date">${r.isBye ? "Bye" : `${r.winCount}-${r.loseCount}`}</div>
        </div>
      `;
            container.appendChild(div);
        });
    }

    modal.classList.add("active");
}

// ── Games List Modal (from chart clicks) ──

function showGamesModal(label, events) {
    const modal = document.getElementById("gamesModal");
    document.getElementById("gamesModalTitle").textContent = label;

    const totalW = events.reduce((s, e) => s + e.wins, 0);
    const totalL = events.reduce((s, e) => s + e.losses, 0);
    const totalD = events.reduce((s, e) => s + e.draws, 0);
    const total = totalW + totalL + totalD;
    const wr = total > 0 ? ((totalW / total) * 100).toFixed(0) : 0;

    document.getElementById("gamesModalSummary").innerHTML = `
    <span class="tag tag-win">${totalW}W</span>
    <span class="tag tag-loss">${totalL}L</span>
    ${totalD ? `<span class="tag tag-draw">${totalD}D</span>` : ""}
    <span style="margin-left:8px;color:${totalW >= totalL ? "var(--green)" : "var(--red)"};font-weight:600">${wr}%</span>
    <span style="color:var(--text-dim);margin-left:8px;">${events.length} event${events.length !== 1 ? "s" : ""}</span>
  `;

    const container = document.getElementById("gamesModalList");
    container.innerHTML = "";

    const sorted = [...events].sort((a, b) =>
        (b.date || "").localeCompare(a.date || ""),
    );
    sorted.forEach((evt) => {
        const div = document.createElement("div");
        div.className = "h2h-match";
        div.style.cursor = "pointer";
        const wrEvt = evt.winRate >= 50;
        div.innerHTML = `
      <div class="h2h-result ${wrEvt ? "h2h-win" : "h2h-loss"}" style="font-size:10px">${evt.winRate.toFixed(0)}%</div>
      <div class="h2h-info">
        <div class="h2h-event">${esc(truncate(evt.title, 45))}</div>
        <div class="h2h-date">${formatDateShort(evt.date)} &middot; ${evt.wins}W-${evt.losses}L${evt.draws ? "-" + evt.draws + "D" : ""}${evt.rank != null ? " &middot; #" + evt.rank : ""}</div>
      </div>
    `;
        div.addEventListener("click", () => {
            modal.classList.remove("active");
            showEventModal(evt);
        });
        container.appendChild(div);
    });

    modal.classList.add("active");
}

// ── Recent Form Visualization ──

function renderRecentForm(stats, n) {
    const strip = document.getElementById("recentFormStrip");
    strip.innerHTML = "";

    const results = stats.recentForm.recentResults.slice(-n);
    results.forEach((r, i) => {
        const dot = document.createElement("div");
        dot.className = `form-dot form-dot-${r}`;
        dot.textContent = r === "win" ? "W" : r === "loss" ? "L" : "D";
        dot.title = `Match ${results.length - i} ago`;
        strip.appendChild(dot);
    });

    // Comparison text
    const comp = document.getElementById("formComparison");
    const form =
        n === 20
            ? stats.recentForm.last20
            : n === 10
              ? stats.recentForm.last10
              : stats.recentForm.last5;
    const diff = form.winRate - stats.recentForm.overall;
    const arrow = diff > 0 ? "\u2191" : diff < 0 ? "\u2193" : "\u2192";
    const color =
        diff > 5
            ? "var(--green)"
            : diff < -5
              ? "var(--red)"
              : "var(--text-dim)";
    comp.innerHTML = `Last ${n}: <strong style="color:${color}">${form.winRate.toFixed(1)}% ${arrow}</strong> (${form.wins}W-${form.losses}L-${form.draws}D) vs <strong>${stats.recentForm.overall.toFixed(1)}%</strong> overall`;
}

// ── H2H Modal ──

function showH2HModal(oppId, oppName) {
    if (!currentStats) return;
    const timeline = currentStats.h2hTimeline[oppId] || [];
    if (timeline.length === 0) return;

    const modal = document.getElementById("h2hModal");
    document.getElementById("h2hTitle").textContent = `vs ${oppName}`;

    // Summary
    const wins = timeline.filter((m) => m.result === "win").length;
    const losses = timeline.filter((m) => m.result === "loss").length;
    const draws = timeline.length - wins - losses;
    const wr =
        timeline.length > 0 ? ((wins / timeline.length) * 100).toFixed(0) : 0;
    document.getElementById("h2hSummary").innerHTML = `
    <span class="tag tag-win">${wins}W</span>
    <span class="tag tag-loss">${losses}L</span>
    ${draws ? `<span class="tag tag-draw">${draws}D</span>` : ""}
    <span style="margin-left:8px;color:${wins >= losses ? "var(--green)" : "var(--red)"};font-weight:600">${wr}% win rate</span>
    <span style="color:var(--text-dim);margin-left:8px;">${timeline.length} total matches</span>
  `;

    // Match list
    const container = document.getElementById("h2hMatches");
    container.innerHTML = "";
    [...timeline].reverse().forEach((m) => {
        const div = document.createElement("div");
        div.className = "h2h-match";
        const rClass =
            m.result === "win"
                ? "h2h-win"
                : m.result === "loss"
                  ? "h2h-loss"
                  : "h2h-draw";
        const rLabel =
            m.result === "win" ? "W" : m.result === "loss" ? "L" : "D";
        div.innerHTML = `
      <div class="h2h-result ${rClass}">${rLabel}</div>
      <div class="h2h-info">
        <div class="h2h-event">${esc(truncate(m.event, 45))}${m.round ? ` (R${m.round})` : ""}</div>
        <div class="h2h-date">${formatDateShort(m.date)}</div>
      </div>
    `;
        container.appendChild(div);
    });

    modal.classList.add("active");
}

// ── Tables ──

function renderOpponentTable(stats, sortBy = "matches", sortDir = "desc") {
    const tbody = document.getElementById("opponentTable");
    tbody.innerHTML = "";

    const query = (document.getElementById("opponentSearch")?.value || "")
        .toLowerCase()
        .trim();
    let list = [...stats.opponentList];
    if (query) {
        list = list.filter(
            (o) =>
                o.name.toLowerCase().includes(query) ||
                o.id.toLowerCase().includes(query),
        );
    }
    const dir = sortDir === "asc" ? 1 : -1;

    if (sortBy === "name") {
        list.sort((a, b) => dir * a.name.localeCompare(b.name));
    } else if (sortBy === "matches") {
        list.sort((a, b) => dir * (a.totalMatches - b.totalMatches));
    } else if (sortBy === "winrate") {
        list.sort((a, b) => dir * (a.winRate - b.winRate));
    } else if (sortBy === "events") {
        list.sort((a, b) => dir * (a.eventCount - b.eventCount));
    }

    list.forEach((opp, i) => {
        const tr = document.createElement("tr");
        tr.className = "clickable-row";
        tr.innerHTML = `
      <td style="color:var(--text-dim);font-weight:600">${i + 1}</td>
      <td>
        <span class="opp-name">${esc(opp.name)}</span>
        ${opp.id !== opp.name ? `<br><span class="opp-id">${esc(opp.id)}</span>` : ""}
      </td>
      <td>${opp.totalMatches}</td>
      <td>
        <span class="tag tag-win">${opp.wins}W</span>
        <span class="tag tag-loss">${opp.losses}L</span>
        ${opp.draws ? `<span class="tag tag-draw">${opp.draws}D</span>` : ""}
      </td>
      <td style="color:${opp.winRate >= 50 ? "var(--green)" : "var(--red)"}">${opp.winRate.toFixed(0)}%</td>
      <td>${opp.eventCount}</td>
    `;
        tr.addEventListener("click", () => showH2HModal(opp.id, opp.name));
        tbody.appendChild(tr);
    });

    if (list.length === 0) {
        tbody.innerHTML =
            '<tr><td colspan="6" class="empty-msg">No opponent data</td></tr>';
    }
}

function updateDashSortHeaders() {
    document.querySelectorAll("th.sortable-dash").forEach((th) => {
        th.classList.remove("sort-asc", "sort-desc");
        if (th.dataset.sort === dashSortCol) {
            th.classList.add(dashSortDir === "asc" ? "sort-asc" : "sort-desc");
        }
    });
}

function renderEventTable(stats) {
    const tbody = document.getElementById("eventTable");
    tbody.innerHTML = "";

    stats.events.forEach((evt) => {
        const tr = document.createElement("tr");
        tr.className = "clickable-event";
        tr.innerHTML = `
      <td style="white-space:nowrap;color:var(--text-dim)">${formatDateShort(evt.date)}</td>
      <td title="${esc(evt.title)}">${esc(truncate(evt.title, 30))}</td>
      <td><span class="tag ${CATEGORY_CLASS[evt.category] || "cat-store"}">${evt.category}</span></td>
      <td>
        <span class="tag tag-win">${evt.wins}W</span>
        <span class="tag tag-loss">${evt.losses}L</span>
        ${evt.draws ? `<span class="tag tag-draw">${evt.draws}D</span>` : ""}
      </td>
      <td style="color:${evt.winRate >= 50 ? "var(--green)" : "var(--red)"}">${evt.winRate.toFixed(0)}%</td>
      <td class="rank">${evt.rank != null ? "#" + evt.rank : "-"}</td>
    `;
        tr.addEventListener("click", () => showEventModal(evt));
        tbody.appendChild(tr);
    });

    if (stats.events.length === 0) {
        tbody.innerHTML =
            '<tr><td colspan="6" class="empty-msg">No events</td></tr>';
    }
}

// ── Helpers ──

function truncate(s, n) {
    return !s ? "" : s.length > n ? s.slice(0, n) + "..." : s;
}

function formatDateShort(d) {
    if (!d) return "-";
    try {
        return new Date(d).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            year: "2-digit",
        });
    } catch {
        return d.slice(0, 10);
    }
}

function shortMonth(n) {
    return (
        [
            "Jan",
            "Feb",
            "Mar",
            "Apr",
            "May",
            "Jun",
            "Jul",
            "Aug",
            "Sep",
            "Oct",
            "Nov",
            "Dec",
        ][n - 1] || "?"
    );
}

function esc(s) {
    const d = document.createElement("div");
    d.textContent = s || "";
    return d.innerHTML;
}
