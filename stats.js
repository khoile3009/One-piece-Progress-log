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

// Longest consecutive run of a given result in an array of "win"/"loss"/"draw"
function longestRun(results, resultType) {
    let max = 0;
    let current = 0;
    for (const r of results) {
        if (r === resultType) {
            current++;
            if (current > max) max = current;
        } else {
            current = 0;
        }
    }
    return max;
}

// Current (most recent) consecutive run of a given result, counting from the end
function currentRun(results, resultType) {
    let count = 0;
    for (let i = results.length - 1; i >= 0; i--) {
        if (results[i] === resultType) {
            count++;
        } else {
            break;
        }
    }
    return count;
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

// ── Achievement Tag Configuration ──
// Config-driven tag system. Each entry defines a tag (or a tiered set of tags
// via `levels`). Entries without `levels` emit a single tag when `test` passes.
// Entries with `levels` emit the highest tier whose `threshold` is met.

const TAG_RARITY_COLORS = {
    common:   "#4a9eff", // blue
    uncommon: "#4ecca3", // green
    rare:     "#f5c542", // yellow
    epic:     "#e94560", // red
    legendary:"#a78bfa", // purple
};

// Get known opponents (excluding "Unknown Opponent" / expired event entries)
function getKnownOpponents(opponentList) {
    return opponentList.filter(
        (o) =>
            o.name &&
            o.name !== "Unknown Opponent" &&
            !o.name.startsWith("Unknown ("),
    );
}

const TAG_CONFIG = [
    {
        id: "champion",
        label: "Champion",
        icon: "\uD83C\uDFC6",
        levels: [
            { threshold: 1, rarity: "common", label: "First Blood" },
            { threshold: 3, rarity: "uncommon", label: "Champion" },
            { threshold: 9, rarity: "rare", label: "King of the Hill" },
            { threshold: 27, rarity: "legendary", label: "Undisputed" },
        ],
        test: (stats) => {
            const wins = stats.events.filter((e) => e.rank === 1).length;
            const pct = stats.totalEvents > 0 ? (wins / stats.totalEvents) * 100 : 0;
            // Require both absolute count AND minimum win percentage
            if (wins >= 27 && pct >= 10) return 4;
            if (wins >= 9 && pct >= 5) return 3;
            if (wins >= 3 && pct >= 3) return 2;
            if (wins >= 1 && pct >= 1) return 1;
            return 0;
        },
        desc: (stats) => {
            const n = stats.events.filter((e) => e.rank === 1).length;
            return `${n} first place finish${n > 1 ? "es" : ""}`;
        },
    },
    {
        id: "podium-regular",
        label: "Podium Regular",
        icon: "\uD83E\uDD47",
        levels: [
            { threshold: 3, rarity: "common", label: "Podium Regular" },
            { threshold: 9, rarity: "uncommon", label: "Podium Hunter" },
            { threshold: 27, rarity: "rare", label: "Podium Machine" },
            { threshold: 81, rarity: "legendary", label: "Always on Podium" },
        ],
        test: (stats) => {
            const podiums = stats.events.filter((e) => e.rank != null && e.rank <= 3).length;
            const pct = stats.totalEvents > 0 ? (podiums / stats.totalEvents) * 100 : 0;
            if (podiums >= 81 && pct >= 20) return 4;
            if (podiums >= 27 && pct >= 15) return 3;
            if (podiums >= 9 && pct >= 10) return 2;
            if (podiums >= 3 && pct >= 5) return 1;
            return 0;
        },
        desc: (stats) => {
            const n = stats.events.filter((e) => e.rank != null && e.rank <= 3).length;
            return `${n} top-3 finishes`;
        },
    },
    {
        id: "undefeated-run",
        label: "Undefeated Run",
        icon: "\uD83D\uDD25",
        levels: [
            { threshold: 1, rarity: "common", label: "Clean Sheet" },
            { threshold: 3, rarity: "uncommon", label: "Undefeated Run" },
            { threshold: 9, rarity: "rare", label: "Impervious" },
            { threshold: 27, rarity: "legendary", label: "Untouchable" },
        ],
        test: (stats) => {
            const clean = stats.events.filter((e) => e.losses === 0 && e.totalRounds >= 3).length;
            const pct = stats.totalEvents > 0 ? (clean / stats.totalEvents) * 100 : 0;
            if (clean >= 27 && pct >= 10) return 4;
            if (clean >= 9 && pct >= 5) return 3;
            if (clean >= 3 && pct >= 3) return 2;
            if (clean >= 1 && pct >= 1) return 1;
            return 0;
        },
        desc: (stats) => {
            const n = stats.events.filter((e) => e.losses === 0 && e.totalRounds >= 3).length;
            return `${n} event${n > 1 ? "s" : ""} with zero losses`;
        },
    },
    {
        id: "loss-merchant",
        label: "Loss Merchant",
        icon: "\uD83D\uDE44",
        levels: [
            { threshold: 1, rarity: "common", lossCount: 3, label: "3-Loss Merchant" },
            { threshold: 2, rarity: "uncommon", lossCount: 2, label: "2-Loss Merchant" },
            { threshold: 3, rarity: "rare", lossCount: 1, label: "1-Loss Merchant" },
        ],
        test: (stats) => {
            const oneLoss = stats.events.filter(
                (e) => e.losses === 1 && e.totalRounds >= 3,
            ).length;
            if (oneLoss >= 3 && oneLoss / stats.totalEvents >= 0.4) return 3;
            const twoLoss = stats.events.filter(
                (e) => e.losses === 2 && e.totalRounds >= 3,
            ).length;
            if (twoLoss >= 3 && twoLoss / stats.totalEvents >= 0.4) return 2;
            const threeLoss = stats.events.filter(
                (e) => e.losses === 3 && e.totalRounds >= 3,
            ).length;
            if (threeLoss >= 3 && threeLoss / stats.totalEvents >= 0.4) return 1;
            return 0;
        },
        desc: (stats, level) => {
            const n = stats.events.filter(
                (e) => e.losses === level.lossCount && e.totalRounds >= 3,
            ).length;
            return `${n}/${stats.totalEvents} events with exactly ${level.lossCount} loss${level.lossCount !== 1 ? "es" : ""}`;
        },
    },
    {
        id: "slow-starter",
        label: "Slow Starter",
        icon: "\uD83D\uDC22",
        rarity: "uncommon",
        test: (stats, tournamentData) => {
            let r1Losses = 0,
                r1Total = 0;
            for (const { history } of tournamentData) {
                if (!history?.rounds?.length) continue;
                const r1 = history.rounds.find(
                    (r) => r.round_no === 1 && !r.is_by_win,
                );
                if (r1) {
                    r1Total++;
                    if (getRoundResult(r1) === "loss") r1Losses++;
                }
            }
            return r1Total >= 3 && r1Losses / r1Total >= 0.4;
        },
        desc: (stats, tournamentData) => {
            let r1Losses = 0,
                r1Total = 0;
            for (const { history } of tournamentData) {
                if (!history?.rounds?.length) continue;
                const r1 = history.rounds.find(
                    (r) => r.round_no === 1 && !r.is_by_win,
                );
                if (r1) {
                    r1Total++;
                    if (getRoundResult(r1) === "loss") r1Losses++;
                }
            }
            return `Loses round 1 in ${((r1Losses / r1Total) * 100).toFixed(0)}% of events`;
        },
    },
    {
        id: "win-streak",
        label: "Win Streak",
        icon: "\uD83D\uDD25",
        levels: [
            { threshold: 3, rarity: "common", label: "Career Best" },
            { threshold: 5, rarity: "uncommon", label: "Personal Best" },
            { threshold: 7, rarity: "rare", label: "Peak Performance" },
            { threshold: 10, rarity: "legendary", label: "All-Time Great" },
        ],
        test: (stats) => {
            const streak = stats.streaks.longestWin;
            if (streak >= 10) return 4;
            if (streak >= 7) return 3;
            if (streak >= 5) return 2;
            if (streak >= 3) return 1;
            return 0;
        },
        desc: (stats, level) => `Career best: ${level.threshold}-game win streak`,
    },
    {
        id: "rising-star",
        label: "Rising Star",
        icon: "\uD83D\uDE80",
        rarity: "rare",
        test: (stats) =>
            stats.recentForm.last10.total >= 10 &&
            stats.recentForm.last10.winRate - stats.recentForm.overall >= 15,
        desc: (stats) =>
            `Last 10: ${stats.recentForm.last10.winRate.toFixed(0)}% vs ${stats.recentForm.overall.toFixed(0)}% career`,
    },
    {
        id: "slumping",
        label: "Slumping",
        icon: "\uD83D\uDCC9",
        rarity: "rare",
        test: (stats) =>
            stats.recentForm.last10.total >= 10 &&
            stats.recentForm.overall - stats.recentForm.last10.winRate >= 15,
        desc: (stats) =>
            `Last 10: ${stats.recentForm.last10.winRate.toFixed(0)}% vs ${stats.recentForm.overall.toFixed(0)}% career`,
    },
    {
        id: "tournament-veteran",
        label: "Tournament Veteran",
        icon: "\uD83C\uDF96\uFE0F",
        levels: [
            { threshold: 20, rarity: "common", label: "Regular" },
            { threshold: 50, rarity: "uncommon", label: "Veteran" },
            { threshold: 100, rarity: "rare", label: "Legend" },
            { threshold: 200, rarity: "legendary", label: "Immortal" },
        ],
        test: (stats) => {
            const events = stats.totalEvents;
            if (events >= 200) return 4;
            if (events >= 100) return 3;
            if (events >= 50) return 2;
            if (events >= 20) return 1;
            return 0;
        },
        desc: (stats) => `${stats.totalEvents} events played`,
    },
    {
        id: "road-warrior",
        label: "Road Warrior",
        icon: "\uD83D\uDE97",
        levels: [
            { threshold: 4, rarity: "common", label: "Regular Traveler" },
            { threshold: 8, rarity: "uncommon", label: "Road Warrior" },
            { threshold: 12, rarity: "rare", label: "Road Warrior Elite" },
            { threshold: 16, rarity: "legendary", label: "Perpetual Traveler" },
        ],
        test: (stats) => {
            const months = Object.keys(stats.monthlyStats);
            if (months.length === 0) return 0;
            const avg = stats.totalEvents / months.length;
            if (avg >= 16) return 4;
            if (avg >= 12) return 3;
            if (avg >= 8) return 2;
            if (avg >= 4) return 1;
            return 0;
        },
        desc: (stats) => {
            const months = Object.keys(stats.monthlyStats);
            return `${(stats.totalEvents / months.length).toFixed(1)} events/month average`;
        },
    },
    {
        id: "rival-slayer",
        label: "Rival Slayer",
        icon: "\u2694\uFE0F",
        rarity: "uncommon",
        test: (stats) => {
            const rivals = getKnownOpponents(stats.opponentList).filter(
                (o) => o.totalMatches >= 5,
            );
            return rivals.length > 0 && rivals[0].winRate > 66;
        },
        desc: (stats) => {
            const top = getKnownOpponents(stats.opponentList).filter(
                (o) => o.totalMatches >= 5,
            )[0];
            return `You beat ${top.name} ${top.winRate.toFixed(0)}% of the time (${top.totalMatches} matches)`;
        },
    },
    {
        id: "rival-prey",
        label: "Rival's Prey",
        icon: "\uD83D\uDC23",
        rarity: "rare",
        test: (stats) => {
            const rivals = getKnownOpponents(stats.opponentList).filter(
                (o) => o.totalMatches >= 5,
            );
            return rivals.length > 0 && rivals[0].winRate > 0 && rivals[0].winRate < 33;
        },
        desc: (stats) => {
            const top = getKnownOpponents(stats.opponentList).filter(
                (o) => o.totalMatches >= 5,
            )[0];
            return `${top.name} beats you ${(100 - top.winRate).toFixed(0)}% of the time (${top.totalMatches} matches)`;
        },
    },
    {
        id: "rivalry",
        label: "Rivalry",
        icon: "\u2694\uFE0F",
        rarity: "common",
        test: (stats) => {
            const rivals = getKnownOpponents(stats.opponentList).filter(
                (o) => o.totalMatches >= 5,
            );
            return rivals.length > 0 && rivals[0].winRate >= 33 && rivals[0].winRate <= 66;
        },
        desc: (stats) => {
            const top = getKnownOpponents(stats.opponentList).filter(
                (o) => o.totalMatches >= 5,
            )[0];
            return `Evenly matched vs ${top.name}: ${top.winRate.toFixed(0)}% (${top.totalMatches} matches)`;
        },
    },
    {
        id: "dominator",
        label: "Dominator",
        icon: "\uD83D\uDCAA",
        rarity: "epic",
        test: (stats) =>
            stats.totalRounds >= 20 &&
            (stats.totalWins / stats.totalRounds) * 100 >= 65,
        desc: (stats) =>
            `${((stats.totalWins / stats.totalRounds) * 100).toFixed(0)}% win rate across ${stats.totalRounds} games`,
    },
    {
        id: "iron-will",
        label: "Iron Will",
        icon: "\uD83D\uDEE1\uFE0F",
        rarity: "rare",
        test: (stats) =>
            stats.totalRounds >= 30 && stats.streaks.longestLoss <= 2,
        desc: (stats) =>
            `Never lost more than ${stats.streaks.longestLoss} in a row over ${stats.totalRounds} games`,
    },
    {
        id: "loss-streak",
        label: "Loss Streak",
        icon: "\uD83D\uDC94",
        levels: [
            { threshold: 3, rarity: "common", label: "Career Worst" },
            { threshold: 5, rarity: "uncommon", label: "Personal Low" },
            { threshold: 7, rarity: "rare", label: "All-Time Struggle" },
            { threshold: 10, rarity: "legendary", label: "Darkest Period" },
        ],
        test: (stats) => {
            const streak = stats.streaks.longestLoss;
            if (streak >= 10) return 4;
            if (streak >= 7) return 3;
            if (streak >= 5) return 2;
            if (streak >= 3) return 1;
            return 0;
        },
        desc: (stats, level) => `Career worst: ${level.threshold}-game loss streak`,
    },
    {
        id: "recent-win-streak",
        label: "Recent Win Streak",
        icon: "\uD83D\uDD25",
        levels: [
            { threshold: 3, rarity: "common", label: "Getting Warmed Up" },
            { threshold: 5, rarity: "uncommon", label: "On a Roll" },
            { threshold: 7, rarity: "rare", label: "On Fire" },
            { threshold: 10, rarity: "legendary", label: "Unstoppable" },
        ],
        test: (stats) => {
            const results = stats.recentForm?.recentResults || [];
            const streak = currentRun(results, "win");
            if (streak >= 10) return 4;
            if (streak >= 7) return 3;
            if (streak >= 5) return 2;
            if (streak >= 3) return 1;
            return 0;
        },
        desc: (stats, level) => `Last 20: ${level.threshold}-game win streak`,
    },
    {
        id: "recent-loss-streak",
        label: "Recent Loss Streak",
        icon: "\uD83D\uDC94",
        levels: [
            { threshold: 3, rarity: "common", label: "Rough Patch" },
            { threshold: 5, rarity: "uncommon", label: "Cold Streak" },
            { threshold: 7, rarity: "rare", label: "Rock Bottom" },
            { threshold: 10, rarity: "legendary", label: "Commit to the Bit" },
        ],
        test: (stats) => {
            const results = stats.recentForm?.recentResults || [];
            const streak = currentRun(results, "loss");
            if (streak >= 10) return 4;
            if (streak >= 7) return 3;
            if (streak >= 5) return 2;
            if (streak >= 3) return 1;
            return 0;
        },
        desc: (stats, level) => `Last 20: ${level.threshold}-game loss streak`,
    },
    {
        id: "easy-prey",
        label: "Easy Prey",
        icon: "\uD83D\uDC23",
        rarity: "rare",
        test: (stats) =>
            stats.totalRounds >= 20 &&
            (stats.totalWins / stats.totalRounds) * 100 < 35,
        desc: (stats) =>
            `${((stats.totalWins / stats.totalRounds) * 100).toFixed(0)}% win rate across ${stats.totalRounds} games`,
    },
    {
        id: "hermit",
        label: "Hermit",
        icon: "\uD83D\uDC68\u200D\uD83D\uDD4A\u200D\uD83D\uDC68\u200D\uD83D\uDC68",
        levels: [
            { threshold: 1, rarity: "common", label: "Casual" },
            { threshold: 2, rarity: "uncommon", label: "Hermit" },
            { threshold: 3, rarity: "rare", label: "Ghost" },
            { threshold: 4, rarity: "legendary", label: "Mythical" },
        ],
        test: (stats) => {
            const months = Object.keys(stats.monthlyStats);
            if (months.length === 0) return 0;
            const avg = stats.totalEvents / months.length;
            if (avg < 0.5) return 4;
            if (avg < 1) return 3;
            if (avg < 2) return 2;
            if (avg < 3) return 1;
            return 0;
        },
        desc: (stats) => {
            const months = Object.keys(stats.monthlyStats);
            return `${(stats.totalEvents / months.length).toFixed(2)} events/month average`;
        },
    },
    {
        id: "nemesis",
        label: "Nemesis",
        icon: "\uD83D\uDDFF\uFE0F",
        rarity: "epic",
        test: (stats) => {
            const top = getKnownOpponents(stats.opponentList)[0];
            return top && top.totalMatches >= 5 && top.wins === 0;
        },
        desc: (stats) => {
            const top = getKnownOpponents(stats.opponentList)[0];
            if (!top) return "Nemesis";
            return `You've never beaten ${top.name} in ${top.totalMatches} matches`;
        },
    },
    {
        id: "fast-starter",
        label: "Fast Starter",
        icon: "\u23F3",
        rarity: "uncommon",
        test: (stats, tournamentData) => {
            let r1Wins = 0,
                r1Total = 0;
            for (const { history } of tournamentData) {
                if (!history?.rounds?.length) continue;
                const r1 = history.rounds.find(
                    (r) => r.round_no === 1 && !r.is_by_win,
                );
                if (r1) {
                    r1Total++;
                    if (getRoundResult(r1) === "win") r1Wins++;
                }
            }
            return r1Total >= 3 && r1Wins / r1Total >= 0.6;
        },
        desc: (stats, tournamentData) => {
            let r1Wins = 0,
                r1Total = 0;
            for (const { history } of tournamentData) {
                if (!history?.rounds?.length) continue;
                const r1 = history.rounds.find(
                    (r) => r.round_no === 1 && !r.is_by_win,
                );
                if (r1) {
                    r1Total++;
                    if (getRoundResult(r1) === "win") r1Wins++;
                }
            }
            return `Wins round 1 in ${((r1Wins / r1Total) * 100).toFixed(0)}% of events`;
        },
    },
    {
        id: "hot-streak",
        label: "Hot Streak",
        icon: "\uD83D\uDD25",
        levels: [
            { threshold: 60, rarity: "rare", label: "Hot Streak" },
            { threshold: 80, rarity: "legendary", label: "God Mode" },
        ],
        test: (stats) => {
            const wr = stats.recentForm.last20.winRate;
            if (wr >= 80) return 2;
            if (wr >= 60) return 1;
            return 0;
        },
        desc: (stats, level) => `Last 20: ${stats.recentForm.last20.winRate.toFixed(0)}% win rate`,
    },
    {
        id: "tilting",
        label: "Tilting",
        icon: "\uD83D\uDCAB",
        levels: [
            { threshold: 60, rarity: "rare", label: "Tilting" },
            { threshold: 80, rarity: "legendary", label: "The Yips" },
        ],
        test: (stats) => {
            const lossRate = 100 - stats.recentForm.last20.winRate;
            if (lossRate >= 80) return 2;
            if (lossRate >= 60) return 1;
            return 0;
        },
        desc: (stats, level) => `Last 20: ${stats.recentForm.last20.winRate.toFixed(0)}% win rate`,
    },
    {
        id: "unbeaten-run",
        label: "Unbeaten Run",
        icon: "\uD83D\uDD25",
        rarity: "epic",
        test: (stats) =>
            stats.recentForm.last20.total >= 10 &&
            stats.recentForm.last20.losses === 0,
        desc: (stats) =>
            `Last 20 matches unbeaten (${stats.recentForm.last20.wins}W-${stats.recentForm.last20.draws}D)`,
    },
];

// Player achievement tags based on stats
function computePlayerTags(stats, tournamentData) {
    const tags = [];

    if (stats.totalEvents === 0) return tags;

    for (const def of TAG_CONFIG) {
        let qualified = false;
        let level = null;

        if (def.levels) {
            const value = def.test(stats, tournamentData);
            if (Number.isInteger(value) && value > 0 && value <= def.levels.length) {
                level = def.levels[value - 1];
                qualified = true;
            }
        } else {
            qualified = def.test(stats, tournamentData);
        }

        if (!qualified) continue;

        const rarity = level ? level.rarity : def.rarity;
        const color = TAG_RARITY_COLORS[rarity] || "#7a7a9a";
        const desc = def.desc ? def.desc(stats, def.levels ? level : tournamentData) : "";

        const label = level?.label || def.label;
        tags.push({
            label,
            icon: def.icon,
            color,
            desc,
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
        computePlayerTags,
    };
}
