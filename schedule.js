const v = '20261231';

fetch(`data/schedule.json?v=${v}`)
  .then(r => r.json())
  .then(data => {
    document.getElementById('sched-record').textContent =
      `${data.wins}–${data.losses} · updated ${data.last_updated.slice(0, 10)}`;

    const tbody = document.getElementById('sched-body');
    data.games.forEach(g => {
      const tr = document.createElement('tr');

      const locIcon = g.location === 'Away' ? '@' : g.location === 'Neutral' ? 'N' : '';
      const oppLabel = g.opp_rank ? `(${g.opp_rank}) ${g.opponent}` : g.opponent;

      let resultHtml = '';
      if (g.result === 'W') {
        resultHtml = `<span class="sched-win">W ${g.duke_pts}–${g.opp_pts}</span>`;
      } else if (g.result === 'L') {
        resultHtml = `<span class="sched-loss">L ${g.duke_pts}–${g.opp_pts}</span>`;
      }

      tr.innerHTML = `
        <td class="sched-date">${g.date}</td>
        <td class="sched-loc">${locIcon}</td>
        <td class="sched-opp">${oppLabel}</td>
        <td class="sched-result">${resultHtml}</td>
      `;

      if (!g.result) tr.classList.add('sched-future');
      tbody.appendChild(tr);
    });
  })
  .catch(() => {
    document.getElementById('sched-record').textContent = 'Schedule unavailable';
  });
