const SHEET_ID = '1CTOCoZNqtP6rLaHwG0KsqXgroCS0oaaqxb7awWyxXUc';

const SEASON_LABELS = {
  '2025': '2025–26', '2024': '2024–25', '2023': '2023–24',
  '2022': '2022–23', '2021': '2021–22', '2020': '2020–21'
};

const yearSelect    = document.getElementById('year-select');
const statusEl      = document.getElementById('explorer-status');
const explorerCard  = document.getElementById('explorer-card');
const expTabs       = document.querySelectorAll('.exp-tab');
const picksDiv      = document.getElementById('exp-picks');
const resultsDiv    = document.getElementById('exp-results');
const yearLabel     = document.getElementById('exp-year-label');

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

  const base    = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:csv&sheet=`;
  const picksUrl   = base + encodeURIComponent(year);
  const resultsUrl = base + encodeURIComponent(year + ' Results');

  try {
    const [picksRes, resultsRes] = await Promise.all([
      fetch(picksUrl),
      fetch(resultsUrl).catch(() => null)
    ]);

    if (!picksRes.ok) throw new Error('Failed to load picks data');

    const picksText = await picksRes.text();
    renderTable(parseCSV(picksText), picksDiv);

    if (resultsRes && resultsRes.ok) {
      const resultsText = await resultsRes.text();
      renderTable(parseCSV(resultsText), resultsDiv);
    } else {
      resultsDiv.innerHTML = '<p class="exp-empty">No results data available for this season.</p>';
    }

    statusEl.textContent = '';
    explorerCard.style.display = '';

    expTabs.forEach(b => b.classList.remove('active'));
    expTabs[0].classList.add('active');
    picksDiv.style.display   = '';
    resultsDiv.style.display = 'none';
  } catch (err) {
    statusEl.textContent = 'Could not load data — make sure the sheet is publicly accessible.';
    console.error(err);
  }
}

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

function renderTable(rows, container) {
  if (!rows.length) {
    container.innerHTML = '<p class="exp-empty">No data available.</p>';
    return;
  }

  const table = document.createElement('table');

  const thead = table.createTHead();
  const hRow  = thead.insertRow();
  rows[0].forEach(cell => {
    const th = document.createElement('th');
    th.textContent = cell;
    hRow.appendChild(th);
  });

  const tbody = table.createTBody();
  rows.slice(1).forEach(row => {
    const isSection = /PLAYER WITH|RANDOM FACTS|TIEBREAKER/i.test(row[0]);
    const tr = tbody.insertRow();
    if (isSection) tr.className = 'exp-section-header';
    row.forEach(cell => {
      const td = tr.insertCell();
      td.textContent = cell;
    });
  });

  container.innerHTML = '';
  container.appendChild(table);
}

// Auto-load year from URL param (e.g. explorer.html?year=2024)
const urlYear = new URLSearchParams(window.location.search).get('year');
if (urlYear && yearSelect.querySelector(`option[value="${urlYear}"]`)) {
  yearSelect.value = urlYear;
  loadYear(urlYear);
}
