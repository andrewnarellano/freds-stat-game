const PLAYERS = ["godwin", "ruse", "reem", "indy"];

function keyToName(key) {
  return key.split("_").map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

// ── Scoring helpers ──────────────────────────────────────────────────────────

function scoreClosestToPin(picks, actual) {
  const out = {};
  PLAYERS.forEach(p => out[p] = { score: 0, diff: null });
  if (actual == null) return out;

  const diffs = {};
  PLAYERS.forEach(p => {
    diffs[p] = picks[p] != null ? Math.abs(picks[p] - actual) : Infinity;
  });
  const min = Math.min(...Object.values(diffs));
  if (!isFinite(min)) return out;

  const winners = PLAYERS.filter(p => diffs[p] === min);
  const pts = winners.length === 1 ? 1 : 0.5;
  PLAYERS.forEach(p => out[p] = { score: diffs[p] === min ? pts : 0, diff: diffs[p] });
  return out;
}

function scoreExact(picks, actual) {
  const out = {};
  PLAYERS.forEach(p => out[p] = { score: actual != null && picks[p] === actual ? 1 : 0 });
  return out;
}

function scoreClosestWithoutGoingOver(picks, actual) {
  const out = {};
  PLAYERS.forEach(p => out[p] = { score: 0 });
  if (actual == null) return out;

  const valid = PLAYERS.filter(p => picks[p] != null && picks[p] <= actual);
  if (!valid.length) return out;

  const max = Math.max(...valid.map(p => picks[p]));
  valid.filter(p => picks[p] === max).forEach(w => out[w].score = 1);
  return out;
}

function scoreMultipleChoice(picks, actual) {
  const out = {};
  PLAYERS.forEach(p => out[p] = { score: actual != null && picks[p] === actual ? 1 : 0 });
  return out;
}

function scoreCategory(fact, actual) {
  switch (fact.scoring) {
    case "closest_to_pin":           return scoreClosestToPin(fact.picks, actual);
    case "exact":                    return scoreExact(fact.picks, actual);
    case "closest_without_going_over": return scoreClosestWithoutGoingOver(fact.picks, actual);
    case "multiple_choice":          return scoreMultipleChoice(fact.picks, actual);
    default:                         return {};
  }
}

// ── Data accessors ───────────────────────────────────────────────────────────

function getNestedValue(obj, path) {
  return path.split(".").reduce((acc, k) => (acc != null ? acc[k] : null), obj);
}

function getActualValue(fact, season, manual) {
  if (fact.data_source === "manual") return getNestedValue(manual, fact.data_key);
  return getNestedValue(season, fact.data_key);
}

// ── Draft scoring ─────────────────────────────────────────────────────────────

function scoreDraft(draft, players) {
  const totals = {};
  PLAYERS.forEach(p => totals[p] = { total: 0, breakdown: {} });

  draft.categories.forEach(cat => {
    const picks = draft.picks[cat.id];
    const vals = {};

    PLAYERS.forEach(fred => {
      const pKey = picks[fred];
      const pData = players[pKey];
      if (!pData) { vals[fred] = null; return; }

      if (cat.id === "fg_pct") {
        vals[fred] = (pData.fga_pg != null && pData.fga_pg >= 1) ? pData.fg_pct : null;
      } else if (cat.id === "fg3_pct") {
        vals[fred] = pData.fg3_pct ?? null;
      } else {
        vals[fred] = pData[cat.id] ?? null;
      }
    });

    const hasData = PLAYERS.some(f => vals[f] !== null);

    const sorted = [...PLAYERS].sort((a, b) => {
      const va = vals[a] ?? -Infinity;
      const vb = vals[b] ?? -Infinity;
      return vb - va;
    });

    sorted.forEach((fred, i) => {
      const pts = hasData ? [4, 3, 2, 1][i] : null;
      if (pts != null) totals[fred].total += pts;
      totals[fred].breakdown[cat.id] = {
        player: picks[fred],
        playerName: players[picks[fred]]?.name ?? keyToName(picks[fred]),
        value: vals[fred],
        rank: hasData ? i + 1 : null,
        points: pts,
      };
    });
  });

  return totals;
}

// ── Rendering helpers ─────────────────────────────────────────────────────────

function fmt(val, decimals = 1) {
  if (val == null) return "—";
  return typeof val === "number" ? val.toFixed(decimals) : val;
}

function fmtPct(val) {
  if (val == null) return "—";
  return (val * 100).toFixed(1) + "%";
}

function scoreClass(score) {
  if (score >= 1) return "score-full";
  if (score >= 0.5) return "score-half";
  return "score-zero";
}

function statusBadge(actual) {
  if (actual == null) return '<span class="badge badge-pending">Pending</span>';
  return '<span class="badge badge-live">Live</span>';
}

function rankOrdinal(n) {
  const s = ["th","st","nd","rd"];
  const v = n % 100;
  return n + (s[(v-20)%10] || s[v] || s[0]);
}

// ── Main render ───────────────────────────────────────────────────────────────

async function init() {
  const [predictions, season, manual] = await Promise.all([
    fetch("data/predictions.json").then(r => r.json()),
    fetch("data/season.json").then(r => r.json()),
    fetch("data/manual.json").then(r => r.json()),
  ]);

  const names = predictions.player_display_names;

  // Last updated
  if (season.last_updated) {
    const d = new Date(season.last_updated);
    document.getElementById("last-updated").textContent =
      `Updated ${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })} at ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZoneName: "short" })}`;
  }

  // ── Compute scores ─────────────────────────────────────────────────────────

  const rfScores = {};
  PLAYERS.forEach(p => rfScores[p] = 0);
  const rfBreakdown = [];

  predictions.random_facts.forEach(fact => {
    const actual = getActualValue(fact, season, manual);
    const result = scoreCategory(fact, actual);
    rfBreakdown.push({ fact, actual, result });
    PLAYERS.forEach(p => rfScores[p] += result[p]?.score ?? 0);
  });

  const draftScores = scoreDraft(predictions.draft, season.players);
  const draftTotals = {};
  PLAYERS.forEach(p => draftTotals[p] = draftScores[p].total);

  const grandTotals = {};
  PLAYERS.forEach(p => grandTotals[p] = draftTotals[p] + rfScores[p]);

  // ── Overall Standings ──────────────────────────────────────────────────────

  const standingsSorted = [...PLAYERS].sort((a, b) => grandTotals[b] - grandTotals[a]);

  const standingsBody = document.getElementById("standings-body");
  standingsSorted.forEach((p, i) => {
    const tr = document.createElement("tr");
    if (i === 0) tr.classList.add("leader");
    tr.innerHTML = `
      <td class="rank">${rankOrdinal(i + 1)}</td>
      <td class="player-name">${names[p]}</td>
      <td class="pts">${fmt(grandTotals[p], 1)}</td>
      <td class="pts sub">${fmt(draftTotals[p], 0)}</td>
      <td class="pts sub">${fmt(rfScores[p], 1)}</td>
    `;
    standingsBody.appendChild(tr);
  });

  // ── Chart ─────────────────────────────────────────────────────────────────
  buildChart(standingsSorted, names, draftTotals, rfScores, draftScores, predictions.draft.categories);

  // ── Draft Section ──────────────────────────────────────────────────────────

  const draftHead = document.getElementById("draft-head");
  const draftBody = document.getElementById("draft-body");

  // Header row
  let draftHeaderHtml = '<tr><th>Category</th>';
  PLAYERS.forEach(p => draftHeaderHtml += `<th>${names[p]}</th>`);
  draftHeaderHtml += '<th>Stat Leader</th></tr>';
  draftHead.innerHTML = draftHeaderHtml;

  predictions.draft.categories.forEach(cat => {
    const tr = document.createElement("tr");
    let html = `<td class="cat-label">${cat.label}</td>`;

    // Find the top actual value across all 4 picks for this category
    let topVal = null;
    let topFred = null;
    PLAYERS.forEach(fred => {
      const bd = draftScores[fred].breakdown[cat.id];
      if (bd && bd.value != null && (topVal == null || bd.value > topVal)) {
        topVal = bd.value;
        topFred = fred;
      }
    });

    PLAYERS.forEach(fred => {
      const bd = draftScores[fred].breakdown[cat.id];
      const valDisplay = cat.id === "fg_pct" || cat.id === "fg3_pct"
        ? fmtPct(bd?.value)
        : fmt(bd?.value);
      const isLeader = fred === topFred && bd?.value != null;
      html += `
        <td class="draft-cell ${isLeader ? "draft-leader" : ""}">
          <span class="draft-player">${bd?.playerName ?? "—"}</span>
          <span class="draft-val">${valDisplay}</span>
          ${bd?.points != null ? `<span class="draft-pts badge badge-pts-${bd.points}">${bd.points}pt</span>` : ""}
        </td>`;
    });

    // Actual leader column (player with best real stat in this cat across the whole Duke roster)
    // Use whatever player is leading among all 4 picks
    const leaderName = topFred ? draftScores[topFred].breakdown[cat.id]?.playerName : "—";
    const leaderVal = topVal != null
      ? (cat.id === "fg_pct" || cat.id === "fg3_pct" ? fmtPct(topVal) : fmt(topVal))
      : "—";
    html += `<td class="actual-leader">${leaderName}<br><small>${leaderVal}</small></td>`;


    tr.innerHTML = html;
    draftBody.appendChild(tr);
  });

  // Draft totals row
  const totalsRow = document.createElement("tr");
  totalsRow.classList.add("totals-row");
  let totalsHtml = '<td class="cat-label"><strong>Total</strong></td>';
  PLAYERS.forEach(p => totalsHtml += `<td><strong>${draftTotals[p]}</strong></td>`);
  totalsHtml += '<td></td>';
  totalsRow.innerHTML = totalsHtml;
  draftBody.appendChild(totalsRow);

  // ── Random Facts Section ──────────────────────────────────────────────────

  const rfHead = document.getElementById("rf-head");
  const rfBody = document.getElementById("rf-body");

  let rfHeaderHtml = '<tr><th>Category</th><th>Scoring</th>';
  PLAYERS.forEach(p => rfHeaderHtml += `<th>${names[p]}</th>`);
  rfHeaderHtml += '<th>Actual</th></tr>';
  rfHead.innerHTML = rfHeaderHtml;

  rfBreakdown.forEach(({ fact, actual, result }) => {
    const tr = document.createElement("tr");
    const scoringLabel = {
      "closest_to_pin": "Closest",
      "exact": "Exact",
      "closest_without_going_over": "No Over",
      "multiple_choice": "Pick",
    }[fact.scoring] || fact.scoring;

    let html = `
      <td class="cat-label">
        <strong>${fact.label}</strong>
        <small>${fact.description}</small>
      </td>
      <td class="scoring-type">${scoringLabel}</td>`;

    PLAYERS.forEach(p => {
      const r = result[p] || { score: 0 };
      html += `
        <td class="rf-cell ${scoreClass(r.score)}">
          <span class="rf-pick">${fact.picks[p] ?? "—"}</span>
          <span class="rf-score">${r.score > 0 ? "+" + r.score : ""}</span>
        </td>`;
    });

    const actualDisplay = actual != null ? actual : statusBadge(actual);
    html += `<td class="actual-val">${actualDisplay}</td>`;
    tr.innerHTML = html;
    rfBody.appendChild(tr);
  });

  // RF totals row
  const rfTotalsRow = document.createElement("tr");
  rfTotalsRow.classList.add("totals-row");
  let rfTotalsHtml = '<td class="cat-label"><strong>Total</strong></td><td></td>';
  PLAYERS.forEach(p => rfTotalsHtml += `<td><strong>${rfScores[p]}</strong></td>`);
  rfTotalsHtml += '<td></td>';
  rfTotalsRow.innerHTML = rfTotalsHtml;
  rfBody.appendChild(rfTotalsRow);

  // ── Mobile layouts ─────────────────────────────────────────────────────────
  renderDraftMobile(predictions.draft, draftScores, names);
  renderRFMobile(rfBreakdown, names);
}

// ── Draft mobile layout ───────────────────────────────────────────────────

function renderDraftMobile(draft, draftScores, names) {
  const container = document.getElementById("draft-mobile");

  draft.categories.forEach(cat => {
    const block = document.createElement("div");
    block.className = "dmc-block";

    const header = document.createElement("div");
    header.className = "dmc-cat-header";
    header.textContent = cat.label;
    block.appendChild(header);

    const isPct = cat.id === "fg_pct" || cat.id === "fg3_pct";

    // Sort by rank (1 = best); if no data yet, preserve PLAYERS order
    const ranked = [...PLAYERS].sort((a, b) => {
      const ra = draftScores[a]?.breakdown[cat.id]?.rank ?? 99;
      const rb = draftScores[b]?.breakdown[cat.id]?.rank ?? 99;
      return ra - rb;
    });

    ranked.forEach(fred => {
      const bd = draftScores[fred]?.breakdown[cat.id];
      const valDisplay = isPct ? fmtPct(bd?.value) : fmt(bd?.value);
      const isLeader = bd?.rank === 1 && bd?.value != null;

      const row = document.createElement("div");
      row.className = `dmc-row${isLeader ? " dmc-leader" : ""}`;
      row.innerHTML = `
        <span class="dmc-rank">${bd?.rank != null ? rankOrdinal(bd.rank) : "—"}</span>
        <span class="dmc-selector">${names[fred]}</span>
        <span class="dmc-player">${bd?.playerName ?? "—"}</span>
        <span class="dmc-stat">${valDisplay}</span>
        ${bd?.points != null ? `<span class="badge badge-pts-${bd.points}">${bd.points}pt</span>` : ""}
      `;
      block.appendChild(row);
    });

    container.appendChild(block);
  });
}

// ── RF mobile layout ──────────────────────────────────────────────────────

function renderRFMobile(rfBreakdown, names) {
  const container = document.getElementById("rf-mobile");

  rfBreakdown.forEach(({ fact, actual, result }) => {
    const block = document.createElement("div");
    block.className = "rmc-block";

    const header = document.createElement("div");
    header.className = "rmc-cat-header";
    const actualHtml = actual != null
      ? `<span class="rmc-actual">${actual}</span>`
      : `<span class="rmc-actual-pending">Pending</span>`;
    header.innerHTML = `
      <details class="rmc-detail">
        <summary>
          <span class="rmc-detail-label">${fact.label}</span>
          <span class="rmc-chevron">▾</span>
        </summary>
        <div class="rmc-desc-text">${fact.description}</div>
      </details>
      ${actualHtml}`;
    block.appendChild(header);

    // Always in fixed selector order
    PLAYERS.forEach(fred => {
      const r = result[fred] || { score: 0 };
      const row = document.createElement("div");
      row.className = `rmc-row ${scoreClass(r.score)}`;
      row.innerHTML = `
        <span class="rmc-selector">${names[fred]}</span>
        <span class="rmc-pick">${fact.picks[fred] ?? "—"}</span>
        <span class="rmc-score">${r.score > 0 ? "+" + r.score : ""}</span>
      `;
      block.appendChild(row);
    });

    container.appendChild(block);
  });
}

// ── Chart ─────────────────────────────────────────────────────────────────

const CAT_COLORS = [
  "#003087", // PPG      — Duke blue
  "#c8a951", // RPG      — gold
  "#4472ca", // APG      — mid blue
  "#a0522d", // BPG      — bronze
  "#2d8a7c", // SPG      — teal
  "#6a3d9a", // FG%      — purple
  "#9e9e9e", // 3pt FG%  — silver
];

function buildChart(sortedPlayers, names, draftTotals, rfScores, draftScores, categories) {
  const labels    = sortedPlayers.map(p => names[p]);
  const draftData = sortedPlayers.map(p => draftTotals[p]);
  const factsData = sortedPlayers.map(p => rfScores[p]);
  const isMobile  = () => window.innerWidth < 640;

  function legendOpts(view) {
    // On mobile, hide the 7-category draft legend (tooltips handle it)
    if (isMobile() && view === "draft") return { display: false };
    return {
      display: true,
      position: isMobile() ? "bottom" : "top",
      labels: { font: { size: isMobile() ? 10 : 11 }, padding: isMobile() ? 8 : 12, boxWidth: 10 },
    };
  }

  const ctx = document.getElementById("standings-chart").getContext("2d");

  const chart = new Chart(ctx, {
    type: "bar",
    data: getChartData("combined", labels, draftData, factsData, draftScores, categories, sortedPlayers),
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: legendOpts("combined"),
        tooltip: { callbacks: { label: c => ` ${c.dataset.label}: ${c.raw} pts` } },
      },
      scales: {
        x: { stacked: true, grid: { display: false }, ticks: { font: { size: isMobile() ? 11 : 13, weight: "600" } } },
        y: { stacked: true, beginAtZero: true, ticks: { stepSize: 1 }, grid: { color: "#eef0f7" } },
      },
    },
  });

  document.getElementById("chart-view").addEventListener("change", e => {
    const view = e.target.value;
    chart.data = getChartData(view, labels, draftData, factsData, draftScores, categories, sortedPlayers);
    chart.options.plugins.legend = legendOpts(view);
    chart.options.scales.x.stacked = true;
    chart.options.scales.y.stacked = true;
    chart.update();
  });
}

function getChartData(view, labels, draftData, factsData, draftScores, categories, sortedPlayers) {
  const BLUE = "#003087";
  const GOLD = "#c8a951";

  if (view === "combined") {
    return {
      labels,
      datasets: [
        { label: "Draft",        data: draftData, backgroundColor: BLUE, borderRadius: 4, stack: "s" },
        { label: "Random Facts", data: factsData, backgroundColor: GOLD, borderRadius: 4, stack: "s" },
      ],
    };
  }

  if (view === "draft") {
    // One dataset per category, stacked — shows each player's category-by-category breakdown
    return {
      labels,
      datasets: categories.map((cat, i) => ({
        label: cat.label,
        data: sortedPlayers.map(p => draftScores[p]?.breakdown[cat.id]?.points ?? 0),
        backgroundColor: CAT_COLORS[i] ?? "#888",
        borderRadius: i === categories.length - 1 ? 4 : 0,
        stack: "draft",
      })),
    };
  }

  // Facts view — single gold bar per player
  return {
    labels,
    datasets: [{ label: "Facts Points", data: factsData, backgroundColor: GOLD, borderRadius: 6, stack: "s" }],
  };
}

document.addEventListener("DOMContentLoaded", init);
