const SHEET_ID = '1CTOCoZNqtP6rLaHwG0KsqXgroCS0oaaqxb7awWyxXUc';

const SEASON_LABELS = {
  '2025': '2025–26', '2024': '2024–25', '2023': '2023–24',
  '2022': '2022–23', '2021': '2021–22', '2020': '2020–21'
};

const yearSelect   = document.getElementById('year-select');
const statusEl     = document.getElementById('explorer-status');
const explorerCard = document.getElementById('explorer-card');
const picksDiv     = document.getElementById('exp-picks');
const yearLabel    = document.getElementById('exp-year-label');

yearSelect.addEventListener('change', () => {
  const year = yearSelect.value;
  if (!year) { explorerCard.style.display = 'none'; return; }
  loadYear(year);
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

    picksDiv.innerHTML = buildPicksHTML(picksRows, resultsRows);

    statusEl.textContent = '';
    explorerCard.style.display = '';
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
    lookup[raw.toLowerCase()] = val;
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

// ── Section header detection ──────────────────────────────────────────────────
// Match "PLAYER WITH..." or "RANDOM FACTS..." but NOT "(tiebreaker)" sub-rows.
// "TIEBREAKER" only matches as a standalone section header (not mid-string).

function isSectionLabel(label) {
  return /PLAYER WITH|RANDOM FACTS/i.test(label) || /^TIEBREAKER\b/i.test(label);
}

function formatSectionLabel(label) {
  if (/PLAYER WITH/i.test(label)) return 'Stat Leaders';
  return label.replace(/\.+$/, '').trim();
}

// ── Picks Rendering ──────────────────────────────────────────────────────────
// Two formats exist in the spreadsheet:
//   Clean (2023+): row 0 is empty + player names; data starts row 1
//   Old   (≤2022): row 0 combines "PLAYER WITH… cat" with "PLAYER pick" headers

function buildPicksHTML(picksRows, resultsRows) {
  if (!picksRows.length) return '<p class="exp-empty">No data.</p>';

  const resLookup = buildResLookup(resultsRows);
  const isOld     = /PLAYER WITH/i.test((picksRows[0][0] || '').trim());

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

    if (isSectionLabel(label)) {
      return `<tr class="exp-section-row"><td colspan="${colCount + 2}">${formatSectionLabel(label)}</td></tr>`;
    }

    const isTiebreaker = /\(tiebreaker\)/i.test(label);
    const trClass = isTiebreaker ? ' class="exp-tiebreaker-row"' : '';
    const cells   = players.map((_, i) => `<td>${(row[i + 1] || '').trim()}</td>`).join('');
    const actual  = getActual(resLookup, label);
    return `<tr${trClass}><td class="cat-col">${label}</td>${cells}<td class="actual-col">${actual}</td></tr>`;
  }).filter(Boolean).join('');

  return tableWrap(thead, bodyRows, colCount);
}

// Old format: row 0 = ["PLAYER WITH… cat", "P1 pick", "P2 pick", …]
function renderOldTable(rows, resLookup) {
  const rawHeaders = rows[0].slice(1).filter(h => h.trim());
  const players    = rawHeaders.map(h => titleCase(h.trim().split(/\s+/)[0]));
  const colCount   = players.length;

  const thead = `<thead><tr>
    <th class="cat-col"></th>
    ${players.map(p => `<th>${p}</th>`).join('')}
    <th class="actual-col">Actual</th>
  </tr></thead>`;

  const firstCatLabel = (rows[0][0] || '').replace(/^PLAYER\s+WITH[\.\s,]*/i, '').trim();
  const firstPicks    = rawHeaders.map(h => h.trim().split(/\s+/).slice(1).join(' '));

  const bodyRows = [];
  bodyRows.push(`<tr class="exp-section-row"><td colspan="${colCount + 2}">Stat Leaders</td></tr>`);

  const firstCells  = firstPicks.map(p => `<td>${p}</td>`).join('');
  const firstActual = getActual(resLookup, firstCatLabel);
  const firstIsTb   = /\(tiebreaker\)/i.test(firstCatLabel);
  bodyRows.push(`<tr${firstIsTb ? ' class="exp-tiebreaker-row"' : ''}><td class="cat-col">${firstCatLabel}</td>${firstCells}<td class="actual-col">${firstActual}</td></tr>`);

  for (let i = 1; i < rows.length; i++) {
    const row   = rows[i];
    const label = (row[0] || '').trim();
    if (!label) continue;

    if (/RANDOM FACTS/i.test(label) || /^TIEBREAKER\b/i.test(label)) {
      bodyRows.push(`<tr class="exp-section-row"><td colspan="${colCount + 2}">${label.replace(/\.+$/, '').trim()}</td></tr>`);
      continue;
    }

    const isTb   = /\(tiebreaker\)/i.test(label);
    const cells  = players.map((_, idx) => `<td>${(row[idx + 1] || '').trim()}</td>`).join('');
    const actual = getActual(resLookup, label);
    bodyRows.push(`<tr${isTb ? ' class="exp-tiebreaker-row"' : ''}><td class="cat-col">${label}</td>${cells}<td class="actual-col">${actual}</td></tr>`);
  }

  return tableWrap(thead, bodyRows.join(''), colCount);
}

function tableWrap(thead, tbody) {
  return `
    <div class="exp-table-wrap">
      <table class="exp-simple-table">
        ${thead}
        <tbody>${tbody}</tbody>
      </table>
    </div>`;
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
