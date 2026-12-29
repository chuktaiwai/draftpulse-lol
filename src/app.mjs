import {
  ROLES,
  buildChampionIndex,
  getFearlessLockedChampions,
  getUnavailableMap,
  validateAction,
  analyzeComposition,
  recommendPicks,
  getRoleDepletion,
  advanceGame,
  exportSeriesJSON,
  importSeriesJSON,
  generateCoachingBrief,
} from './engine.mjs';

let champions = [];
let champIndex = new Map();
let sampleScrim = null;

let series = null;
let activeAction = 'bluePick';
let roleFilter = 'ALL';
let recSide = 'blue';

const el = (id) => document.getElementById(id);

function createBlankSeries() {
  return {
    seriesName: 'New Fearless Scrim Series',
    format: 'BO5',
    fearlessMode: true,
    patch: '16.24.1',
    blueTeam: 'Cloud9',
    redTeam: 'Opponent Red',
    completedGames: [],
    currentGame: {
      gameNumber: 1,
      blueBans: [],
      redBans: [],
      bluePicks: [],
      redPicks: [],
    },
  };
}

function showToast(msg, isError = false) {
  const toast = el('statusToast');
  toast.textContent = msg;
  toast.style.color = isError ? '#f87171' : '#4ade80';
}

function encodeStateToHash(s) {
  const json = JSON.stringify(s);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return '#state=' + encodeURIComponent(btoa(bin));
}

function tryDecodeStateFromHash() {
  const h = window.location.hash || '';
  if (!h.startsWith('#state=')) return null;
  try {
    const b64 = decodeURIComponent(h.slice(7));
    const bin = atob(b64);
    const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
    const json = new TextDecoder().decode(bytes);
    return importSeriesJSON(json);
  } catch {
    return null;
  }
}

function renderRadar(containerId, radar, fillClass) {
  const axes = [
    ['Engage', radar.engage],
    ['Peel', radar.peel],
    ['Scaling', radar.scaling],
    ['Waveclear', radar.waveclear],
    ['Mobility', radar.mobility],
  ];
  el(containerId).innerHTML = axes
    .map(
      ([label, val]) => `
      <div class="radar-row">
        <span>${label}</span>
        <div class="radar-track"><div class="${fillClass}" style="width:${val}%"></div></div>
        <span>${val}</span>
      </div>`
    )
    .join('');
}

function renderSide(side) {
  const isBlue = side === 'blue';
  const cg = series.currentGame;
  const bans = isBlue ? cg.blueBans : cg.redBans;
  const picks = isBlue ? cg.bluePicks : cg.redPicks;
  const stats = analyzeComposition(picks, champIndex);

  el(isBlue ? 'blueSynergy' : 'redSynergy').textContent = stats.synergyScore;

  // Bans
  const banHtml = [];
  for (let i = 0; i < 5; i++) {
    const id = bans[i];
    const c = id ? champIndex.get(id) : null;
    banHtml.push(
      `<div class="ban-slot ${c ? 'filled' : ''}" data-remove-side="${side}" data-remove-kind="ban" data-idx="${i}" title="${
        c ? 'Click to remove ' + c.name : 'Empty ban slot'
      }">${c ? c.name : 'Ban ' + (i + 1)}</div>`
    );
  }
  el(isBlue ? 'blueBans' : 'redBans').innerHTML = banHtml.join('');

  // Picks
  const pickHtml = [];
  for (let i = 0; i < 5; i++) {
    const id = picks[i];
    const c = id ? champIndex.get(id) : null;
    pickHtml.push(
      `<div class="pick-slot ${c ? (isBlue ? 'filled-blue' : 'filled-red') : ''}" data-remove-side="${side}" data-remove-kind="pick" data-idx="${i}" title="${
        c ? 'Click to remove ' + c.name : 'Empty pick slot'
      }">
        <span>${c ? c.name : (isBlue ? 'B' : 'R') + (i + 1) + ' — Open Pick'}</span>
        <span class="pick-meta">${c ? c.roles.join('/') + ' · ' + c.damageType : ''}</span>
      </div>`
    );
  }
  el(isBlue ? 'bluePicks' : 'redPicks').innerHTML = pickHtml.join('');

  // Damage bar
  const { ad, ap, true: tr } = stats.damageSplit;
  el(isBlue ? 'blueDmgBar' : 'redDmgBar').innerHTML = `
    <div class="dmg-ad" style="width:${ad}%"></div>
    <div class="dmg-ap" style="width:${ap}%"></div>
    <div class="dmg-true" style="width:${tr}%"></div>`;
  el(isBlue ? 'blueDmgLegend' : 'redDmgLegend').innerHTML = `
    <span>AD ${ad}%</span><span>AP ${ap}%</span><span>True ${tr}%</span>`;

  // Radar
  renderRadar(isBlue ? 'blueRadar' : 'redRadar', stats.radar, isBlue ? 'radar-fill-blue' : 'radar-fill-red');

  // Risk flags
  const riskEl = el(isBlue ? 'blueRisks' : 'redRisks');
  if (stats.riskFlags.length === 0) {
    riskEl.innerHTML = `<li class="ok-flag">Balanced composition — no structural risk flags triggered.</li>`;
  } else {
    riskEl.innerHTML = stats.riskFlags.map((f) => `<li>${f}</li>`).join('');
  }
}

function renderSeriesHeader() {
  el('seriesNameInput').value = series.seriesName;
  el('blueTeamInput').value = series.blueTeam;
  el('redTeamInput').value = series.redTeam;
  el('formatSelect').value = series.format;
  el('fearlessToggle').checked = series.fearlessMode;

  const maxGames = series.format === 'BO3' ? 3 : 5;
  const pills = [];
  for (let g = 1; g <= maxGames; g++) {
    const done = series.completedGames.find((x) => x.gameNumber === g);
    if (done) {
      const cls = done.winner === 'blue' ? 'done-blue' : 'done-red';
      pills.push(`<span class="game-pill ${cls}">G${g}: ${done.winner === 'blue' ? series.blueTeam : series.redTeam} W</span>`);
    } else if (series.currentGame.gameNumber === g) {
      pills.push(`<span class="game-pill active">Game ${g} (Live)</span>`);
    } else {
      pills.push(`<span class="game-pill">Game ${g}</span>`);
    }
  }
  el('gamePills').innerHTML = pills.join('');

  const fearless = getFearlessLockedChampions(series);
  el('fearlessCount').textContent = fearless.size;

  const dep = getRoleDepletion(series, champIndex);
  el('depletionPills').innerHTML = ROLES.map(
    (r) => `<span class="dep-pill">${r}: <strong>-${dep[r].locked}</strong> (${dep[r].remaining} left)</span>`
  ).join('');

  if (fearless.size === 0) {
    el('lockedChips').innerHTML = `<span class="pick-meta">No champions locked yet. Finish a game to lock all 10 picked champions under Fearless Draft rules.</span>`;
  } else {
    el('lockedChips').innerHTML = Array.from(fearless.entries())
      .map(([id, info]) => {
        const name = champIndex.get(id)?.name || id;
        return `<span class="locked-chip">${name} (G${info.gameNumber} ${info.side === 'blue' ? 'B' : 'R'})</span>`;
      })
      .join('');
  }
}

function renderRecommendations() {
  const recs = recommendPicks(series, recSide, champIndex, {
    limit: 5,
    roleFilter: roleFilter === 'ALL' ? null : roleFilter,
  });
  el('recList').innerHTML = recs
    .map(
      (r, idx) => `
      <div class="rec-card" data-rec-pick="${r.id}" title="Click to draft ${r.name} for ${recSide} side">
        <div class="rec-top">
          <span>#${idx + 1} ${r.name}</span>
          <span class="rec-score">${r.totalScore}/100</span>
        </div>
        <div class="rec-reasons">${r.reasons.join(' · ')}</div>
        <div class="rec-weights">Role ${r.breakdown.roleFill} | Dmg ${r.breakdown.damageBalance} | Syn ${r.breakdown.teamSynergy} | Ctr ${r.breakdown.counterEdge} | Flex ${r.breakdown.flexBonus}</div>
      </div>`
    )
    .join('');
}

function renderChampionPool() {
  const query = el('champSearch').value.trim().toLowerCase();
  const unavailable = getUnavailableMap(series);
  const filtered = champions.filter((c) => {
    if (roleFilter !== 'ALL' && !c.roles.includes(roleFilter)) return false;
    if (query) {
      const hay = `${c.name} ${c.id} ${c.tags.join(' ')} ${c.roles.join(' ')}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  el('poolShowing').textContent = filtered.length;
  el('champGrid').innerHTML = filtered
    .map((c) => {
      const lock = unavailable.get(c.id);
      let cls = 'champ-card';
      let badge = '';
      if (lock) {
        if (lock.reason === 'FEARLESS_LOCK') {
          cls += ' fearless-locked disabled';
          badge = `<div class="champ-badge">FEARLESS G${lock.gameNumber}</div>`;
        } else {
          cls += ' used-now disabled';
          badge = `<div class="champ-badge">${lock.reason.replace('_', ' ')}</div>`;
        }
      }
      return `
        <button class="${cls}" data-champ-id="${c.id}" ${lock ? 'disabled' : ''}>
          <div class="champ-name">${c.name}</div>
          <div class="champ-meta"><span>${c.roles.slice(0, 2).join('/')}</span><span>${c.damageType}</span></div>
          ${badge}
        </button>`;
    })
    .join('');
}

function renderAll() {
  renderSeriesHeader();
  renderSide('blue');
  renderSide('red');
  renderRecommendations();
  renderChampionPool();
}

function applyDraftAction(champId, overrideAction = null) {
  const action = overrideAction || activeAction;
  const check = validateAction(series, champId, action, champIndex);
  if (!check.valid) {
    showToast(check.message, true);
    return;
  }
  const cg = series.currentGame;
  if (action === 'blueBan') cg.blueBans.push(champId);
  if (action === 'redBan') cg.redBans.push(champId);
  if (action === 'bluePick') cg.bluePicks.push(champId);
  if (action === 'redPick') cg.redPicks.push(champId);
  const name = champIndex.get(champId)?.name || champId;
  showToast(`Applied ${action}: ${name}`);
  renderAll();
}

function bindEvents() {
  el('seriesNameInput').addEventListener('input', (e) => {
    series.seriesName = e.target.value;
  });
  el('blueTeamInput').addEventListener('input', (e) => {
    series.blueTeam = e.target.value;
    renderSeriesHeader();
  });
  el('redTeamInput').addEventListener('input', (e) => {
    series.redTeam = e.target.value;
    renderSeriesHeader();
  });
  el('formatSelect').addEventListener('change', (e) => {
    series.format = e.target.value;
    renderAll();
  });
  el('fearlessToggle').addEventListener('change', (e) => {
    series.fearlessMode = e.target.checked;
    showToast(series.fearlessMode ? 'Fearless Draft locks enabled.' : 'Standard Draft mode (locks bypassed).');
    renderAll();
  });

  el('btnLoadScrim').addEventListener('click', () => {
    series = JSON.parse(JSON.stringify(sampleScrim));
    showToast('Loaded Cloud9 LCS BO5 Game 3 Fearless Scrim (20 champions locked from Games 1-2).');
    renderAll();
  });

  el('btnReset').addEventListener('click', () => {
    series = createBlankSeries();
    window.history.replaceState(null, '', window.location.pathname);
    showToast('Started fresh BO5 Fearless series.');
    renderAll();
  });

  el('btnAdvanceBlue').addEventListener('click', () => {
    if (series.currentGame.bluePicks.length === 0 && series.currentGame.redPicks.length === 0) {
      showToast('Draft at least one champion before finishing the game.', true);
      return;
    }
    series = advanceGame(series, 'blue');
    showToast(`Locked Game ${series.completedGames.length} picks into Fearless pool. Now drafting Game ${series.currentGame.gameNumber}.`);
    renderAll();
  });

  el('btnAdvanceRed').addEventListener('click', () => {
    if (series.currentGame.bluePicks.length === 0 && series.currentGame.redPicks.length === 0) {
      showToast('Draft at least one champion before finishing the game.', true);
      return;
    }
    series = advanceGame(series, 'red');
    showToast(`Locked Game ${series.completedGames.length} picks into Fearless pool. Now drafting Game ${series.currentGame.gameNumber}.`);
    renderAll();
  });

  el('actionModes').addEventListener('click', (e) => {
    const btn = e.target.closest('.mode-btn');
    if (!btn) return;
    activeAction = btn.dataset.action;
    document.querySelectorAll('.mode-btn').forEach((b) => b.classList.toggle('active', b === btn));
  });

  el('roleFilters').addEventListener('click', (e) => {
    const btn = e.target.closest('.filter-btn');
    if (!btn) return;
    roleFilter = btn.dataset.role;
    document.querySelectorAll('.filter-btn').forEach((b) => b.classList.toggle('active', b === btn));
    renderRecommendations();
    renderChampionPool();
  });

  el('champSearch').addEventListener('input', () => renderChampionPool());

  el('champGrid').addEventListener('click', (e) => {
    const card = e.target.closest('.champ-card');
    if (!card || card.disabled) return;
    applyDraftAction(card.dataset.champId);
  });

  el('recList').addEventListener('click', (e) => {
    const card = e.target.closest('.rec-card');
    if (!card) return;
    applyDraftAction(card.dataset.recPick, recSide === 'blue' ? 'bluePick' : 'redPick');
  });

  document.querySelector('.rec-side-switch').addEventListener('click', (e) => {
    const tab = e.target.closest('.rec-tab');
    if (!tab) return;
    recSide = tab.dataset.recSide;
    document.querySelectorAll('.rec-tab').forEach((t) => t.classList.toggle('active', t === tab));
    renderRecommendations();
  });

  // Click any filled pick/ban slot to remove it
  document.addEventListener('click', (e) => {
    const slot = e.target.closest('[data-remove-side]');
    if (!slot) return;
    const side = slot.dataset.removeSide;
    const kind = slot.dataset.removeKind;
    const idx = Number(slot.dataset.idx);
    const cg = series.currentGame;
    const arr = side === 'blue' ? (kind === 'ban' ? cg.blueBans : cg.bluePicks) : kind === 'ban' ? cg.redBans : cg.redPicks;
    if (idx < arr.length) {
      const removed = arr.splice(idx, 1)[0];
      showToast(`Removed ${champIndex.get(removed)?.name || removed} from ${side} ${kind}s.`);
      renderAll();
    }
  });

  // Shareable URL
  el('btnShareUrl').addEventListener('click', async () => {
    const hash = encodeStateToHash(series);
    window.history.replaceState(null, '', hash);
    const fullUrl = window.location.href;
    try {
      await navigator.clipboard.writeText(fullUrl);
      showToast('Shareable series URL copied to clipboard.');
    } catch {
      showToast('Updated URL hash — copy from browser address bar.');
    }
  });

  // Modal helpers
  const modal = el('ioModal');
  const ta = el('modalTextarea');
  const btnApply = el('btnModalApply');

  el('btnExportJson').addEventListener('click', () => {
    el('modalTitle').textContent = 'Export Draft Series JSON';
    ta.value = exportSeriesJSON(series);
    btnApply.style.display = 'none';
    modal.showModal();
  });

  el('btnImportJson').addEventListener('click', () => {
    el('modalTitle').textContent = 'Import Draft Series JSON';
    ta.value = exportSeriesJSON(series);
    btnApply.style.display = 'inline-block';
    modal.showModal();
  });

  el('btnExportBrief').addEventListener('click', () => {
    el('modalTitle').textContent = 'Coaching Brief (Markdown)';
    ta.value = generateCoachingBrief(series, champIndex);
    btnApply.style.display = 'none';
    modal.showModal();
  });

  el('btnCloseModal').addEventListener('click', () => modal.close());

  el('btnModalCopy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(ta.value);
      showToast('Copied to clipboard.');
    } catch {
      ta.select();
      document.execCommand('copy');
      showToast('Copied to clipboard.');
    }
  });

  btnApply.addEventListener('click', () => {
    try {
      series = importSeriesJSON(ta.value);
      modal.close();
      showToast(`Imported series: ${series.seriesName}`);
      renderAll();
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

async function init() {
  const [champRes, sampleRes] = await Promise.all([
    fetch('./data/champions.json'),
    fetch('./data/sample_scrim_series.json'),
  ]);
  const dataset = await champRes.json();
  sampleScrim = await sampleRes.json();
  champions = dataset.champions;
  champIndex = buildChampionIndex(champions);

  series = tryDecodeStateFromHash() || JSON.parse(JSON.stringify(sampleScrim));
  bindEvents();
  renderAll();
  showToast(`Loaded ${champions.length} Riot Data Dragon ${dataset.patch} champions (100% offline-ready).`);
}

init().catch((err) => {
  showToast(`Initialization error: ${err.message}`, true);
});
