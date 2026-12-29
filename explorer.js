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

    const picksRows   = parseCSV(await picksRes.text());
    const resultsRows = (resultsRes && resultsRes.ok) ? parseCSV(await resultsRes.text()) : [];

    picksDiv.innerHTML   = buildPicksHTML(picksRows, resultsRows);
    resultsDiv.innerHTML = resultsRows.length
      ? buildResultsHTML(resultsRows)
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

// ── Results lookup (col F = index 5) ─────────────────────────────────────────

function buildResLookup(resultsRows) {
  const lookup = {};
  resultsRows.forEach(row => {
    const raw = (row[0] || '').trim();
    if (!raw) return;
    const val = (row[5] || '').trim().replace(/^RESULTS\s*/i, '');
    if (!val) return;
    // Index by exact label
    lookup[raw.toLowerCase()] = val;
    // Also index by label stripped of "PLAYER WITH..." prefix, so stat
    // categories that live in that combined row still get a lookup match
    if (/PLAYER WITH/i.test(raw)) {
      const catName = raw.replace(/^PLAYER\s+WITH[\.\s,]*/i, '').trim();
      if (catName) lookup[catName.toLowerCase()] = val;
    }
  });
  return lookup;
}

function getActual(lookup, label) {
  if (!label) return '';
  return lookup[label.toLowerCase()] || '';
}

// ── Picks Rendering ──────────────────────────────────────────────────────────
// Render the picks CSV as a plain table with an Actual column from results.
// Two formats exist in the spreadsheet:
//   Clean (2023+): row 0 is empty + player names; data starts row 1
//   Old   (≤2022): row 0 combines "PLAYER WITH… cat" with "PLAYER pick" headers

function buildPicksHTML(picksRows, resultsRows) {
  if (!picksRows.length) return '<p class="exp-empty">No data.</p>';

  const resLookup  = buildResLookup(resultsRows);
  const isOld      = /PLAYER WITH/i.test((picksRows[0][0] || '').trim());

  return isOld
    ? renderOldTable(picksRows, resLookup)
    : renderNewTable(picksRows, resLookup);
}

// Clean format: row 0 = ["", "INDY", "GODWIN", "RUSE", "REEM"]
function renderNewTable(rows, resLookup) {
  const players  = rows[0].slice(1).map(h => h.trim()).filter(Boolean);
  const colCount = players.length;

  const thead = `<thead><tr>
    <th class="cat-col"></th>
    ${players.map(p => `<th>${p}</th>`).join('')}
    <th class="actual-col">Actual</th>
  </tr></thead>`;

  const bodyRows = rows.slice(1).map(row => {
    const label = (row[0] || '').trim();
    if (!label) return '';

    if (/PLAYER WITH|RANDOM FACTS|TIEBREAKER/i.test(label)) {
      return `<tr class="exp-section-row"><td colspan="${colCount + 2}">${label}</td></tr>`;
    }

    const isTiebreaker = /\(tiebreaker\)/i.test(label);
    const trClass = isTiebreaker ? ' class="exp-tiebreaker-row"' : '';
    const cells  = players.map((_, i) => `<td>${(row[i + 1] || '').trim()}</td>`).join('');
    const actual = getActual(resLookup, label);
    return `<tr${trClass}><td class="cat-col">${label}</td>${cells}<td class="actual-col">${actual}</td></tr>`;
  }).filter(Boolean).join('');

  return tableWrap(thead, bodyRows, colCount);
}

// Old format: row 0 = ["PLAYER WITH… cat", "P1 pick", "P2 pick", …]
function renderOldTable(rows, resLookup) {
  const rawHeaders = rows[0].slice(1).filter(h => h.trim());
  // Player names are the first word of each header cell
  const players    = rawHeaders.map(h => titleCase(h.trim().split(/\s+/)[0]));
  const colCount   = players.length;

  const thead = `<thead><tr>
    <th class="cat-col"></th>
    ${players.map(p => `<th>${p}</th>`).join('')}
    <th class="actual-col">Actual</th>
  </tr></thead>`;

  // First row is section header + first stat category combined
  const firstCatLabel = (rows[0][0] || '').replace(/^PLAYER\s+WITH[\.\s,]*/i, '').trim();
  const firstPicks    = rawHeaders.map(h => h.trim().split(/\s+/).slice(1).join(' '));

  const bodyRows = [];

  // Section header for stat section
  bodyRows.push(`<tr class="exp-section-row"><td colspan="${colCount + 2}">PLAYER WITH...</td></tr>`);

  // First category row
  const firstCells  = firstPicks.map(p => `<td>${p}</td>`).join('');
  const firstActual = getActual(resLookup, firstCatLabel);
  const firstIsTb   = /\(tiebreaker\)/i.test(firstCatLabel);
  bodyRows.push(`<tr${firstIsTb ? ' class="exp-tiebreaker-row"' : ''}><td class="cat-col">${firstCatLabel}</td>${firstCells}<td class="actual-col">${firstActual}</td></tr>`);

  // Remaining rows
  for (let i = 1; i < rows.length; i++) {
    const row   = rows[i];
    const label = (row[0] || '').trim();
    if (!label) continue;

    if (/RANDOM FACTS|TIEBREAKER/i.test(label)) {
      bodyRows.push(`<tr class="exp-section-row"><td colspan="${colCount + 2}">${label}</td></tr>`);
      continue;
    }

    const isTb   = /\(tiebreaker\)/i.test(label);
    const cells  = players.map((_, idx) => `<td>${(row[idx + 1] || '').trim()}</td>`).join('');
    const actual = getActual(resLookup, label);
    bodyRows.push(`<tr${isTb ? ' class="exp-tiebreaker-row"' : ''}><td class="cat-col">${label}</td>${cells}<td class="actual-col">${actual}</td></tr>`);
  }

  return tableWrap(thead, bodyRows.join(''), colCount);
}

function tableWrap(thead, tbody, colCount) {
  return `
    <div class="exp-table-wrap">
      <table class="exp-simple-table">
        ${thead}
        <tbody>${tbody}</tbody>
      </table>
    </div>`;
}

// ── Results tab rendering (raw view) ─────────────────────────────────────────

function buildResultsHTML(rows) {
  if (!rows.length) return '<p class="exp-empty">No data.</p>';

  const headers = rows[0];
  const html    = [];

  rows.slice(1).forEach(row => {
    const c0 = (row[0] || '').trim();
    if (!c0) return;
    if (/PLAYER WITH/i.test(c0))  { html.push(sectionHead('Stat Leader Results'));  return; }
    if (/RANDOM FACTS/i.test(c0)) { html.push(sectionHead('Random Facts Results')); return; }
    if (/^TIEBREAKER$/i.test(c0)) { html.push(sectionHead('Tiebreaker'));            return; }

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
        <div class="exp-cat-name">${c0}</div>
        <div class="res-pairs">${pairs.join('<span class="res-sep"> · </span>')}</div>
      </div>`);
  });

  return html.join('') || '<p class="exp-empty">No results data found.</p>';
}

function sectionHead(label) {
  return `<div class="exp-section-title">${label}</div>`;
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
