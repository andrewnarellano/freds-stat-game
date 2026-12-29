const SHEET_ID = '1CTOCoZNqtP6rLaHwG0KsqXgroCS0oaaqxb7awWyxXUc';

const SEASON_LABELS = {
  '2025': '2025–26', '2024': '2024–25', '2023': '2023–24',
  '2022': '2022–23', '2021': '2021–22', '2020': '2020–21'
};

const yearSelect   = document.getElementById('year-select');
const statusEl     = document.getElementById('explorer-status');
const explorerCard = document.getElementById('explorer-card');
const expTabs      = document.querySelectorAll('.exp-tab');
const picksDiv     = document.getElementById('exp-picks');
const resultsDiv   = document.getElementById('exp-results');
const yearLabel    = document.getElementById('exp-year-label');

yearSelect.addEventListener('change', () => {
  const year = yearSelect.value;
  if (!year) { explorerCard.style.display = 'none'; return; }
  loadYear(year);
});

expTabs.forEach(btn => {
  btn.addEventListener('click', () => {
    expTabs.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const tab = btn.dataset.tab;
    picksDiv.style.display   = tab === 'picks'   ? '' : 'none';
    resultsDiv.style.display = tab === 'results' ? '' : 'none';
  });
});

async function loadYear(year) {
  statusEl.textContent = 'Loading…';
  explorerCard.style.display = 'none';
  yearLabel.textContent = SEASON_LABELS[year] || year;

  const base = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:csv&sheet=`;

  try {
    const [picksRes, resultsRes] = await Promise.all([
      fetch(base + encodeURIComponent(year)),
      fetch(base + encodeURIComponent(year + ' Results')).catch(() => null)
    ]);

    if (!picksRes.ok) throw new Error('Failed to load picks');

    picksDiv.innerHTML   = buildPicksHTML(parseCSV(await picksRes.text()));
    resultsDiv.innerHTML = (resultsRes && resultsRes.ok)
      ? buildResultsHTML(parseCSV(await resultsRes.text()))
      : '<p class="exp-empty">No results data available for this season.</p>';

    statusEl.textContent = '';
    explorerCard.style.display = '';
    expTabs.forEach(b => b.classList.remove('active'));
    expTabs[0].classList.add('active');
    picksDiv.style.display   = '';
    resultsDiv.style.display = 'none';
  } catch (err) {
    statusEl.textContent = 'Could not load data.';
    console.error(err);
  }
}

// ── CSV Parser ───────────────────────────────────────────────────────────────

function parseCSV(text) {
  const rows = [];
  let row = [], field = '', inQ = false;
  for (let i = 0; i <= text.length; i++) {
    const ch = i < text.length ? text[i] : '\n';
    if (inQ) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') { inQ = false; }
      else { field += ch; }
    } else {
      if (ch === '"') { inQ = true; }
      else if (ch === ',') { row.push(field.trim()); field = ''; }
      else if (ch === '\n') {
        row.push(field.trim());
        const cells = row.map(c => c.replace(/\r$/, ''));
        if (cells.some(c => c !== '')) rows.push(cells);
        row = []; field = '';
      } else if (ch !== '\r') { field += ch; }
    }
  }
  return rows;
}

// ── Format detection ─────────────────────────────────────────────────────────
// Old (2020–2024): row 0 col 0 starts with "PLAYER WITH"
//   Each person picked which Duke player would lead each stat category.
//   Tiebreaker = numeric guess at the actual stat value.
// New (2025+): row 0 col 0 is empty; player names are column headers.
//   Fantasy draft: each person drafted a Duke player per stat category.

function isOldFormat(rows) {
  return /PLAYER WITH/i.test((rows[0] && rows[0][0]) || '');
}

// ── Picks Rendering ──────────────────────────────────────────────────────────

function buildPicksHTML(rows) {
  if (!rows.length) return '<p class="exp-empty">No data.</p>';
  return isOldFormat(rows) ? buildOldPicksHTML(rows) : buildNewPicksHTML(rows);
}

// 2025+ draft format
function buildNewPicksHTML(rows) {
  const participants = rows[0].slice(1).map(h => h.trim()).filter(Boolean);
  const statItems = [], rfItems = [];
  let inRF = false;

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const c0 = (row[0] || '').trim();
    if (!c0 || /PLAYER WITH/i.test(c0)) continue;
    if (/RANDOM FACTS/i.test(c0)) { inRF = true; continue; }
    if (/^TIEBREAKER$/i.test(c0)) continue;

    const picks = participants.map((p, idx) => ({ participant: p, value: (row[idx + 1] || '').trim() }));
    (inRF ? rfItems : statItems).push({ name: shortName(c0), desc: descPart(c0), picks });
  }

  const html = [];
  if (statItems.length) {
    html.push(sectionHead('Fantasy Draft — Stat Categories'));
    html.push(buildStatTable(participants, statItems, false));
  }
  if (rfItems.length) {
    html.push(sectionHead('Random Facts Predictions'));
    rfItems.forEach(item => html.push(rfCatBlock(item)));
  }
  return html.join('') || '<p class="exp-empty">No picks found.</p>';
}

// 2020–2024 stat-leader format
function buildOldPicksHTML(rows) {
  // Row 0: "PLAYER WITH... Category" | "PARTICIPANT PickedPlayer" | ...
  // Stat rows pair with a tiebreaker row; RF section follows RANDOM FACTS header

  const rawHeaders = rows[0].slice(1).filter(h => h.trim());
  const participants = rawHeaders.map(h => {
    const parts = h.trim().split(/\s+/);
    return { name: titleCase(parts[0]), pick: parts.slice(1).join(' ') };
  });

  const firstCatName = (rows[0][0] || '')
    .replace(/^PLAYER\s+WITH[\.\s,]*/i, '').trim() || 'Stat Category';

  const statItems = [];
  const rfItems = [];

  let cur = {
    name: firstCatName,
    picks: participants.map(p => ({ participant: p.name, value: p.pick, tb: null }))
  };
  let inRF = false;

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const c0 = (row[0] || '').trim();
    if (!c0) continue;

    if (/RANDOM FACTS/i.test(c0)) { inRF = true; continue; }
    if (/^TIEBREAKER$/i.test(c0)) continue;

    if (inRF) {
      rfItems.push({
        name: shortName(c0),
        desc: descPart(c0),
        picks: participants.map((p, idx) => ({ participant: p.name, value: (row[idx + 1] || '').trim() }))
      });
      continue;
    }

    if (/tiebreaker/i.test(c0)) {
      row.slice(1).forEach((val, idx) => {
        if (cur && cur.picks[idx]) cur.picks[idx].tb = val.trim() || null;
      });
      statItems.push(cur);
      cur = null;
    } else {
      if (cur) statItems.push(cur);
      cur = {
        name: c0,
        picks: participants.map((p, idx) => ({
          participant: p.name,
          value: (row[idx + 1] || '').trim(),
          tb: null
        }))
      };
    }
  }
  if (cur) statItems.push(cur);

  const pNames = participants.map(p => p.name);
  const html = [];
  if (statItems.length) {
    html.push(sectionHead('Stat Leader Picks'));
    html.push(buildStatTable(pNames, statItems, true));
  }
  if (rfItems.length) {
    html.push(sectionHead('Random Facts Predictions'));
    rfItems.forEach(item => html.push(rfCatBlock(item)));
  }
  return html.join('') || '<p class="exp-empty">No picks found.</p>';
}

// ── Stat Table ────────────────────────────────────────────────────────────────

function buildStatTable(participants, statItems, hasTiebreaker) {
  const thCells = participants.map(p => `<th>${p}</th>`).join('');

  const bodyRows = statItems.map(item => {
    const cells = participants.map((_, idx) => {
      const pick = item.picks[idx];
      if (!pick) return '<td>—</td>';
      const val = pick.value || '';
      const tb  = hasTiebreaker ? (pick.tb || null) : null;
      let inner;
      if (val && tb)  inner = `${val}<br><span class="tb-val">TB: ${tb}</span>`;
      else if (val)   inner = val;
      else if (tb)    inner = `<span class="tb-only">TB: ${tb}</span>`;
      else            inner = '<span style="color:var(--text-muted)">—</span>';
      return `<td>${inner}</td>`;
    }).join('');
    return `<tr><td class="stat-cat-cell">${item.name}</td>${cells}</tr>`;
  }).join('');

  return `
    <div class="exp-stat-wrap">
      <table class="exp-stat-table">
        <thead><tr><th class="stat-cat-cell">Category</th>${thCells}</tr></thead>
        <tbody>${bodyRows}</tbody>
      </table>
    </div>`;
}

// ── RF Category Block ─────────────────────────────────────────────────────────

function rfCatBlock(item) {
  const pickRows = item.picks.map(p =>
    p.value
      ? `<div class="exp-pick-row"><span class="exp-pick-name">${p.participant}</span><span class="exp-pick-val">${p.value}</span></div>`
      : null
  ).filter(Boolean).join('');

  const descHTML = item.desc
    ? `<span class="exp-rf-desc">${item.desc}</span>`
    : '';

  return `
    <div class="exp-rf-cat">
      <div class="exp-rf-cat-header">${item.name}${descHTML}</div>
      <div class="exp-rf-picks">${pickRows || '<span class="exp-empty-inline">No picks recorded</span>'}</div>
    </div>`;
}

// ── Results Rendering ─────────────────────────────────────────────────────────

function buildResultsHTML(rows) {
  if (!rows.length) return '<p class="exp-empty">No data.</p>';

  const headers = rows[0];
  const html = [];

  rows.slice(1).forEach(row => {
    const c0 = (row[0] || '').trim();
    if (!c0) return;

    if (/PLAYER WITH/i.test(c0)) { html.push(sectionHead('Stat Leader Results')); return; }
    if (/RANDOM FACTS/i.test(c0)) { html.push(sectionHead('Random Facts Results')); return; }
    if (/^TIEBREAKER$/i.test(c0)) { html.push(sectionHead('Tiebreaker')); return; }

    const pairs = [];
    for (let j = 1; j < row.length; j++) {
      const val = (row[j] || '').trim();
      if (!val) continue;
      const hdr = (headers[j] || '').trim();
      pairs.push(hdr
        ? `<span class="res-hdr">${hdr}</span>&thinsp;<span class="res-val">${val}</span>`
        : `<span class="res-val">${val}</span>`);
    }
    if (!pairs.length) return;

    html.push(`
      <div class="exp-cat-block">
        <div class="exp-cat-name">${shortName(c0)}</div>
        ${descPart(c0) ? `<div class="exp-cat-desc">${descPart(c0)}</div>` : ''}
        <div class="res-pairs">${pairs.join('<span class="res-sep"> · </span>')}</div>
      </div>`);
  });

  return html.join('') || '<p class="exp-empty">No results data found.</p>';
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function sectionHead(label) {
  return `<div class="exp-section-title">${label}</div>`;
}

function shortName(raw) {
  return raw.replace(/\s*\([^)]*\)\s*$/, '').trim() || raw;
}

function descPart(raw) {
  const m = raw.match(/\(([^)]+)\)\s*$/);
  return m ? m[1] : '';
}

function titleCase(str) {
  return str ? str.charAt(0).toUpperCase() + str.slice(1).toLowerCase() : str;
}

// ── Auto-load from URL param ──────────────────────────────────────────────────

const urlYear = new URLSearchParams(window.location.search).get('year');
if (urlYear && yearSelect.querySelector(`option[value="${urlYear}"]`)) {
  yearSelect.value = urlYear;
  loadYear(urlYear);
}
