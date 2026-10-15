// Stats computation from raw tournament data

// Category from undocumented API fields: organizer_type 3 = Bandai-official
// events (Regionals, Treasure Cup), series_type 2 = premier store series
// (Store Championship, Store Qualifier). Release events share the same field
// values as regular store tournaments, so they're split by title.
function getEventCategory(event) {
    if (Number(event.organizer_type) === 3 || event.is_area_championship)
        return "Official / Premier";
    if (Number(event.series_type) === 2) return "Store Premier";
    const title =
        `${event.event_series_title || ""} ${event.title || ""}`.toLowerCase();
    if (title.includes("release") || title.includes("pre-release"))
        return "Release Event";
    return "Store Tournament";
}

function computeStats(tournamentData) {
    const stats = {
        totalEvents: 0,
        totalRounds: 0,
        totalWins: 0,
        totalLosses: 0,
        totalDraws: 0,
        totalByes: 0,
        events: [],
        opponents: {},
        monthlyStats: {},
    };

    for (const { event, history } of tournamentData) {
        if (!history || !history.rounds || history.rounds.length === 0)
            continue;

        stats.totalEvents++;

        const eventDate = event.start_datetime || "";
        const monthKey = eventDate.substring(0, 7);
        const eventTitle =
            event.event_series_title || event.title || "Unknown Event";
        const eventId = event.event_id || event.id || event.eventId;

        if (!stats.monthlyStats[monthKey]) {
            stats.monthlyStats[monthKey] = {
                wins: 0,
                losses: 0,
                draws: 0,
                events: 0,
            };
        }
        stats.monthlyStats[monthKey].events++;

        let eventWins = 0,
            eventLosses = 0,
            eventDraws = 0;

        for (const round of history.rounds) {
            if (round.is_by_win) {
                stats.totalByes++;
                continue;
            }

            stats.totalRounds++;
            const result = getRoundResult(round);

            if (result === "win") {
                stats.totalWins++;
                eventWins++;
                stats.monthlyStats[monthKey].wins++;
            } else if (result === "loss") {
                stats.totalLosses++;
                eventLosses++;
                stats.monthlyStats[monthKey].losses++;
            } else {
                stats.totalDraws++;
                eventDraws++;
                stats.monthlyStats[monthKey].draws++;
            }

            // Track opponents by membership number
            const opponents =
                round.opponent_users && round.opponent_users.length > 0
                    ? round.opponent_users
                    : [
                          {
                              membership_number: null,
                              player_name: "Unknown Opponent",
                          },
                      ];

            for (const opp of opponents) {
                const oppId =
                    opp.membership_number ||
                    opp.player_name ||
                    "Unknown (Event expired so cannot fetch players data, or BYE)";
                if (!stats.opponents[oppId]) {
                    stats.opponents[oppId] = {
                        wins: 0,
                        losses: 0,
                        draws: 0,
                        events: new Set(),
                        latestName: "",
                        latestDate: "",
                    };
                }
                if (eventDate >= stats.opponents[oppId].latestDate) {
                    stats.opponents[oppId].latestName =
                        opp.player_name || oppId;
                    stats.opponents[oppId].latestDate = eventDate;
                }
                stats.opponents[oppId].events.add(eventId);
                if (result === "win") stats.opponents[oppId].wins++;
                else if (result === "loss") stats.opponents[oppId].losses++;
                else stats.opponents[oppId].draws++;
            }
        }

        const totalPlayed = eventWins + eventLosses + eventDraws;

        stats.events.push({
            id: eventId || "unknown",
            title: eventTitle,
            category: getEventCategory(event),
            date: eventDate,
            wins: eventWins,
            losses: eventLosses,
            draws: eventDraws,
            rank: history.user?.rank,
            matchPoints: history.user?.match_point,
            totalRounds: totalPlayed,
            winRate: totalPlayed > 0 ? (eventWins / totalPlayed) * 100 : 0,
        });
    }

    // Sort events by date ascending for trend computation
    stats.events.sort((a, b) => a.date.localeCompare(b.date));

    // Compute rolling win rate trend (over events, chronological)
    let cumWins = 0,
        cumLosses = 0,
        cumDraws = 0;
    stats.eventTrend = stats.events.map((evt) => {
        cumWins += evt.wins;
        cumLosses += evt.losses;
        cumDraws += evt.draws;
        const total = cumWins + cumLosses + cumDraws;
        return {
            ...evt,
            cumulativeWinRate: total > 0 ? (cumWins / total) * 100 : 0,
        };
    });

    // Compute streaks
    stats.streaks = computeStreaks(tournamentData);

    // Opponent list
    stats.opponentList = Object.entries(stats.opponents)
        .map(([id, data]) => ({
            id,
            name: data.latestName || id,
            wins: data.wins,
            losses: data.losses,
            draws: data.draws,
            totalMatches: data.wins + data.losses + data.draws,
            eventCount: data.events.size,
            winRate: (data.wins / (data.wins + data.losses + data.draws)) * 100,
        }))
        .sort((a, b) => b.totalMatches - a.totalMatches);

    // Day-of-week performance
    stats.dayOfWeek = computeDayOfWeekStats(tournamentData);

    // Recent form (last N matches)
    stats.recentForm = computeRecentForm(tournamentData);

    // Head-to-head timeline per opponent
    stats.h2hTimeline = computeH2HTimeline(tournamentData);

    // Per-event round detail (for event popup)
    stats.eventRounds = computeEventRounds(tournamentData);

    // Player achievement tags
    stats.playerTags = computePlayerTags(stats, tournamentData);

    // Reverse events for display (most recent first)
    stats.events.sort((a, b) => b.date.localeCompare(a.date));

    return stats;
}

function computeStreaks(tournamentData) {
    // Flatten all rounds chronologically
    const allResults = [];
    const sorted = [...tournamentData]
        .filter((d) => d.history?.rounds?.length)
        .sort((a, b) =>
            (a.event.start_datetime || "").localeCompare(
                b.event.start_datetime || "",
            ),
        );

    for (const { event, history } of sorted) {
        for (const round of history.rounds) {
            if (round.is_by_win) continue;
            allResults.push(getRoundResult(round));
        }
    }

    let currentStreak = { type: null, count: 0 };
    let longestWin = 0;
    let longestLoss = 0;

    for (const result of allResults) {
        if (result === currentStreak.type) {
            currentStreak.count++;
        } else {
            currentStreak = { type: result, count: 1 };
        }
        if (currentStreak.type === "win")
            longestWin = Math.max(longestWin, currentStreak.count);
        if (currentStreak.type === "loss")
            longestLoss = Math.max(longestLoss, currentStreak.count);
    }

    return {
        current: currentStreak,
        longestWin,
        longestLoss,
    };
}

function getRoundResult(round) {
    if (round.is_both_win) return "win";
    if (round.is_both_lose) return "loss";
    if (round.win_count > round.lose_count) return "win";
    if (round.win_count < round.lose_count) return "loss";
    return "draw";
}

function getWinRate(wins, losses, draws) {
    const total = wins + losses + draws;
    if (total === 0) return "0.0";
    return ((wins / total) * 100).toFixed(1);
}

// Day-of-week performance stats
function computeDayOfWeekStats(tournamentData) {
    const days = {};
    const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    dayNames.forEach((d) => {
        days[d] = { wins: 0, losses: 0, draws: 0, events: 0 };
    });

    for (const { event, history } of tournamentData) {
        if (!history || !history.rounds || history.rounds.length === 0)
            continue;
        const dateStr = event.start_datetime || "";
        if (!dateStr) continue;

        const dayIndex = new Date(dateStr).getDay();
        const dayName = dayNames[dayIndex];
        days[dayName].events++;

        for (const round of history.rounds) {
            if (round.is_by_win) continue;
            const result = getRoundResult(round);
            if (result === "win") days[dayName].wins++;
            else if (result === "loss") days[dayName].losses++;
            else days[dayName].draws++;
        }
    }

    return days;
}

// Recent form: performance over last N matches
function computeRecentForm(tournamentData) {
    const allResults = [];
    const sorted = [...tournamentData]
        .filter((d) => d.history?.rounds?.length)
        .sort((a, b) =>
            (a.event.start_datetime || "").localeCompare(
                b.event.start_datetime || "",
            ),
        );

    for (const { event, history } of sorted) {
        for (const round of history.rounds) {
            if (round.is_by_win) continue;
            allResults.push(getRoundResult(round));
        }
    }

    function calcForm(n) {
        const slice = allResults.slice(-n);
        const wins = slice.filter((r) => r === "win").length;
        const losses = slice.filter((r) => r === "loss").length;
        const draws = slice.length - wins - losses;
        const total = slice.length;
        return {
            wins,
            losses,
            draws,
            total,
            winRate: total > 0 ? (wins / total) * 100 : 0,
        };
    }

    const overallWinRate =
        allResults.length > 0
            ? (allResults.filter((r) => r === "win").length /
                  allResults.length) *
              100
            : 0;

    return {
        last5: calcForm(5),
        last10: calcForm(10),
        last20: calcForm(20),
        overall: overallWinRate,
        recentResults: allResults.slice(-20), // last 20 match results for visual display
    };
}

// Head-to-head timeline: for each opponent, get chronological match list
function computeH2HTimeline(tournamentData) {
    const timeline = {};
    const sorted = [...tournamentData]
        .filter((d) => d.history?.rounds?.length)
        .sort((a, b) =>
            (a.event.start_datetime || "").localeCompare(
                b.event.start_datetime || "",
            ),
        );

    for (const { event, history } of sorted) {
        const eventDate = event.start_datetime || "";
        const eventTitle =
            event.event_series_title || event.title || "Unknown Event";

        for (const round of history.rounds) {
            if (round.is_by_win) continue;
            const result = getRoundResult(round);
            const opponents =
                round.opponent_users && round.opponent_users.length > 0
                    ? round.opponent_users
                    : [
                          {
                              membership_number: null,
                              player_name: "Unknown Opponent",
                          },
                      ];

            for (const opp of opponents) {
                const oppId =
                    opp.membership_number || opp.player_name || "Unknown";
                if (!timeline[oppId]) timeline[oppId] = [];
                timeline[oppId].push({
                    date: eventDate,
                    event: eventTitle,
                    round: round.round_no,
                    result,
                });
            }
        }
    }

    return timeline;
}

// Per-event round detail for event click popups
function computeEventRounds(tournamentData) {
    const eventRounds = {};
    const sorted = [...tournamentData]
        .filter((d) => d.history?.rounds?.length)
        .sort((a, b) =>
            (a.event.start_datetime || "").localeCompare(
                b.event.start_datetime || "",
            ),
        );

    for (const { event, history } of sorted) {
        const eventId = event.event_id || event.id || event.eventId;
        if (!eventId) continue;

        const rounds = [];
        for (const round of history.rounds) {
            const oppNames = (round.opponent_users || []).map(
                (o) => o.player_name || o.membership_number || "Unknown",
            );
            rounds.push({
                round: round.round_no,
                result: round.is_by_win ? "bye" : getRoundResult(round),
                isBye: !!round.is_by_win,
                opponents: oppNames.join(", ") || "Unknown",
                winCount: round.win_count || 0,
                loseCount: round.lose_count || 0,
            });
        }
        eventRounds[eventId] = rounds;
    }

    return eventRounds;
}

// Player achievement tags based on stats
function computePlayerTags(stats, tournamentData) {
    const tags = [];

    if (stats.totalEvents === 0) return tags;

    const wr =
        stats.totalRounds > 0 ? (stats.totalWins / stats.totalRounds) * 100 : 0;

    // Champion - has a #1 finish
    const firstPlace = stats.events.filter((e) => e.rank === 1);
    if (firstPlace.length > 0) {
        tags.push({
            label: "Champion",
            icon: "\uD83C\uDFC6",
            color: "#f5c542",
            desc: `${firstPlace.length} first place finish${firstPlace.length > 1 ? "es" : ""}`,
        });
    }

    // Podium Finisher - top 3 finish
    const podiums = stats.events.filter((e) => e.rank != null && e.rank <= 3);
    if (podiums.length >= 3) {
        tags.push({
            label: "Podium Regular",
            icon: "\uD83E\uDD47",
            color: "#4ecca3",
            desc: `${podiums.length} top-3 finishes`,
        });
    }

    // Undefeated Run - at least one event with 0 losses
    const undefeated = stats.events.filter(
        (e) => e.losses === 0 && e.totalRounds >= 3,
    );
    if (undefeated.length > 0) {
        tags.push({
            label: "Undefeated Run",
            icon: "\uD83D\uDD25",
            color: "#4ecca3",
            desc: `${undefeated.length} event${undefeated.length > 1 ? "s" : ""} with zero losses`,
        });
    }

    // 1-Loss Merchant - majority of events have exactly 1 loss
    const oneLossEvents = stats.events.filter(
        (e) => e.losses === 1 && e.totalRounds >= 3,
    );
    if (
        oneLossEvents.length >= 3 &&
        oneLossEvents.length / stats.totalEvents >= 0.4
    ) {
        tags.push({
            label: "1-Loss Merchant",
            icon: "\uD83D\uDE44",
            color: "#f5c542",
            desc: `${oneLossEvents.length}/${stats.totalEvents} events with exactly 1 loss`,
        });
    }

    // Slow Starter - loses round 1 frequently
    let r1Losses = 0,
        r1Total = 0;
    for (const { history } of tournamentData) {
        if (!history?.rounds?.length) continue;
        const r1 = history.rounds.find((r) => r.round_no === 1 && !r.is_by_win);
        if (r1) {
            r1Total++;
            if (getRoundResult(r1) === "loss") r1Losses++;
        }
    }
    if (r1Total >= 5 && r1Losses / r1Total >= 0.5) {
        tags.push({
            label: "Slow Starter",
            icon: "\uD83D\uDC22",
            color: "#e94560",
            desc: `Loses round 1 in ${((r1Losses / r1Total) * 100).toFixed(0)}% of events`,
        });
    }

    // Hot Streak
    if (stats.streaks.longestWin >= 7) {
        tags.push({
            label: "On Fire",
            icon: "\uD83D\uDD25",
            color: "#e94560",
            desc: `${stats.streaks.longestWin}-game win streak`,
        });
    } else if (stats.streaks.longestWin >= 5) {
        tags.push({
            label: "Hot Streak",
            icon: "\u26A1",
            color: "#f5c542",
            desc: `${stats.streaks.longestWin}-game win streak`,
        });
    }

    // Rising Star - recent form much better than overall
    if (stats.recentForm.last10.total >= 10) {
        const diff = stats.recentForm.last10.winRate - stats.recentForm.overall;
        if (diff >= 15) {
            tags.push({
                label: "Rising Star",
                icon: "\uD83D\uDE80",
                color: "#4ecca3",
                desc: `Last 10: ${stats.recentForm.last10.winRate.toFixed(0)}% vs ${stats.recentForm.overall.toFixed(0)}% career`,
            });
        } else if (diff <= -15) {
            tags.push({
                label: "Slumping",
                icon: "\uD83D\uDCC9",
                color: "#e94560",
                desc: `Last 10: ${stats.recentForm.last10.winRate.toFixed(0)}% vs ${stats.recentForm.overall.toFixed(0)}% career`,
            });
        }
    }

    // Veteran
    if (stats.totalEvents >= 50) {
        tags.push({
            label: "Legend",
            icon: "\u2B50",
            color: "#f5c542",
            desc: `${stats.totalEvents} events played`,
        });
    } else if (stats.totalEvents >= 20) {
        tags.push({
            label: "Veteran",
            icon: "\uD83C\uDF96\uFE0F",
            color: "#4a9eff",
            desc: `${stats.totalEvents} events played`,
        });
    }

    // Road Warrior - plays a lot of events per month
    const months = Object.keys(stats.monthlyStats);
    if (months.length > 0) {
        const avgPerMonth = stats.totalEvents / months.length;
        if (avgPerMonth >= 4) {
            tags.push({
                label: "Road Warrior",
                icon: "\uD83D\uDE97",
                color: "#4a9eff",
                desc: `${avgPerMonth.toFixed(1)} events/month average`,
            });
        }
    }

    // Draw Magnet
    if (
        stats.totalRounds >= 20 &&
        stats.totalDraws / stats.totalRounds >= 0.1
    ) {
        tags.push({
            label: "Draw Magnet",
            icon: "\uD83E\uDD1D",
            color: "#f5c542",
            desc: `${((stats.totalDraws / stats.totalRounds) * 100).toFixed(0)}% draw rate`,
        });
    }

    // Rival - has an opponent faced 5+ times
    const bigRivals = stats.opponentList.filter((o) => o.totalMatches >= 5);
    if (bigRivals.length > 0) {
        const top = bigRivals[0];
        tags.push({
            label: "Rivalry",
            icon: "\u2694\uFE0F",
            color: "#e94560",
            desc: `Faced ${top.name} ${top.totalMatches} times`,
        });
    }

    // Weekend Warrior - most games on Sat/Sun
    if (stats.dayOfWeek) {
        const sat = stats.dayOfWeek["Sat"];
        const sun = stats.dayOfWeek["Sun"];
        const weekendGames =
            sat.wins +
            sat.losses +
            sat.draws +
            (sun.wins + sun.losses + sun.draws);
        if (weekendGames > 0 && weekendGames / stats.totalRounds >= 0.8) {
            tags.push({
                label: "Weekend Warrior",
                icon: "\uD83C\uDF1F",
                color: "#4a9eff",
                desc: `${((weekendGames / stats.totalRounds) * 100).toFixed(0)}% of games on weekends`,
            });
        }
    }

    // Dominator - >65% win rate with 20+ games
    if (stats.totalRounds >= 20 && wr >= 65) {
        tags.push({
            label: "Dominator",
            icon: "\uD83D\uDCAA",
            color: "#4ecca3",
            desc: `${wr.toFixed(0)}% win rate across ${stats.totalRounds} games`,
        });
    }

    // Iron Will - long loss streak is short despite many games
    if (stats.totalRounds >= 30 && stats.streaks.longestLoss <= 2) {
        tags.push({
            label: "Iron Will",
            icon: "\uD83D\uDEE1\uFE0F",
            color: "#4a9eff",
            desc: `Never lost more than ${stats.streaks.longestLoss} in a row over ${stats.totalRounds} games`,
        });
    }

    return tags;
}

// Export all tournament data as CSV string
function exportToCSV(stats, tournamentData) {
    const rows = [
        [
            "Date",
            "Event",
            "Event Type",
            "Round",
            "Opponent",
            "Opponent ID",
            "Result",
            "Win Count",
            "Lose Count",
            "Rank",
        ],
    ];

    const sorted = [...tournamentData]
        .filter((d) => d.history?.rounds?.length)
        .sort((a, b) =>
            (a.event.start_datetime || "").localeCompare(
                b.event.start_datetime || "",
            ),
        );

    for (const { event, history } of sorted) {
        const eventDate = event.start_datetime || "";
        const eventTitle =
            event.event_series_title || event.title || "Unknown Event";
        const rank = history.user?.rank || "";

        for (const round of history.rounds) {
            if (round.is_by_win) continue;
            const result = getRoundResult(round);
            const opponents =
                round.opponent_users && round.opponent_users.length > 0
                    ? round.opponent_users
                    : [{ membership_number: "", player_name: "Unknown" }];

            for (const opp of opponents) {
                rows.push([
                    eventDate.substring(0, 10),
                    `"${(eventTitle || "").replace(/"/g, '""')}"`,
                    getEventCategory(event),
                    round.round_no || "",
                    `"${(opp.player_name || "").replace(/"/g, '""')}"`,
                    opp.membership_number || "",
                    result,
                    round.win_count || 0,
                    round.lose_count || 0,
                    rank,
                ]);
            }
        }
    }

    return rows.map((r) => r.join(",")).join("\n");
}

// Node-only export for tests; extension pages load this as a plain script.
if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        computeStats,
        getEventCategory,
        getRoundResult,
        getWinRate,
        exportToCSV,
    };
}
