/**
 * DraftPulse LoL — Deterministic Pro Fearless Draft & Synergy Analytics Engine
 * Pure ES Module (runs identically in Node.js 18+ and modern browsers with zero dependencies).
 *
 * Scoring transparency:
 * Every score is computed from official Riot Data Dragon 16.24.1 champion attributes
 * (roles, tags, base stats, attack range, damage profile) plus explicit pro-play
 * Fearless Draft lock rules and archetype counter weights. Zero fabricated winrates.
 */

export const ROLES = ['Top', 'Jungle', 'Mid', 'Bot', 'Support'];

export const SCORING_WEIGHTS = Object.freeze({
  roleFill: 28,
  damageBalance: 22,
  teamSynergy: 20,
  counterEdge: 18,
  flexBonus: 12,
});

// Archetype counter matrix: how well candidate traits answer enemy composition traits
const ARCHETYPE_COUNTERS = {
  // High enemy engage is answered by peel/disengage and frontline
  vsHighEngage: (c) => (c.metrics.peel * 0.65 + (c.tags.includes('Tank') ? 20 : 0) + (c.tags.includes('Support') ? 10 : 0)) / 100,
  // High enemy scaling is answered by early engage/skirmish mobility
  vsHighScaling: (c) => (c.metrics.engage * 0.55 + c.metrics.mobility * 0.45) / 100,
  // High enemy mobility/dive is answered by peel and point-and-click/zone control
  vsHighMobility: (c) => (c.metrics.peel * 0.6 + c.metrics.engage * 0.4) / 100,
  // High enemy tankiness (average armor/hp) is answered by true damage or high scaling carries
  vsTankyFrontline: (c) => ((c.damageSplit.true > 0 ? 45 : 0) + c.metrics.scaling * 0.55) / 100,
};

/**
 * Normalize and index a champion dataset array into a Map by champion id.
 */
export function buildChampionIndex(champions) {
  const map = new Map();
  for (const champ of champions) {
    map.set(champ.id, champ);
  }
  return map;
}

/**
 * Compute all champions locked by Fearless Draft rules from completed games in the series.
 * Under Riot's 2025-2026 pro Fearless Draft rules (BO3/BO5), ANY champion picked by
 * EITHER team in a completed game is permanently unavailable for the rest of the series.
 */
export function getFearlessLockedChampions(series) {
  const locked = new Map(); // champId -> { gameNumber, side }
  if (!series || !series.fearlessMode) return locked;
  const completed = Array.isArray(series.completedGames) ? series.completedGames : [];
  for (const g of completed) {
    for (const id of g.bluePicks || []) {
      if (!locked.has(id)) locked.set(id, { gameNumber: g.gameNumber, side: 'blue' });
    }
    for (const id of g.redPicks || []) {
      if (!locked.has(id)) locked.set(id, { gameNumber: g.gameNumber, side: 'red' });
    }
  }
  return locked;
}

/**
 * Compute every unavailable champion in the active game (Fearless locks + current game bans + current game picks).
 */
export function getUnavailableMap(series) {
  const unavailable = new Map();
  const fearless = getFearlessLockedChampions(series);
  for (const [id, info] of fearless.entries()) {
    unavailable.set(id, { reason: 'FEARLESS_LOCK', gameNumber: info.gameNumber, side: info.side });
  }
  const cg = series?.currentGame || {};
  for (const id of cg.blueBans || []) {
    unavailable.set(id, { reason: 'BLUE_BAN', gameNumber: cg.gameNumber || 1, side: 'blue' });
  }
  for (const id of cg.redBans || []) {
    unavailable.set(id, { reason: 'RED_BAN', gameNumber: cg.gameNumber || 1, side: 'red' });
  }
  for (const id of cg.bluePicks || []) {
    unavailable.set(id, { reason: 'BLUE_PICK', gameNumber: cg.gameNumber || 1, side: 'blue' });
  }
  for (const id of cg.redPicks || []) {
    unavailable.set(id, { reason: 'RED_PICK', gameNumber: cg.gameNumber || 1, side: 'red' });
  }
  return unavailable;
}

/**
 * Validate whether a champion can be legally drafted (picked or banned) in the current game.
 */
export function validateAction(series, championId, actionType, championIndex) {
  if (!championIndex.has(championId)) {
    return { valid: false, code: 'UNKNOWN_CHAMPION', message: `Champion "${championId}" is not in the patch dataset.` };
  }
  const unavailable = getUnavailableMap(series);
  if (unavailable.has(championId)) {
    const info = unavailable.get(championId);
    if (info.reason === 'FEARLESS_LOCK') {
      return {
        valid: false,
        code: 'FEARLESS_LOCKED',
        message: `${championIndex.get(championId).name} is Fearless-locked (picked in Game ${info.gameNumber} by ${info.side}).`,
      };
    }
    return {
      valid: false,
      code: 'ALREADY_USED',
      message: `${championIndex.get(championId).name} is already used in Game ${info.gameNumber} (${info.reason}).`,
    };
  }
  const cg = series.currentGame;
  const maxBans = 5;
  const maxPicks = 5;
  if (actionType === 'blueBan' && cg.blueBans.length >= maxBans) {
    return { valid: false, code: 'SLOTS_FULL', message: 'Blue side already has 5 bans.' };
  }
  if (actionType === 'redBan' && cg.redBans.length >= maxBans) {
    return { valid: false, code: 'SLOTS_FULL', message: 'Red side already has 5 bans.' };
  }
  if (actionType === 'bluePick' && cg.bluePicks.length >= maxPicks) {
    return { valid: false, code: 'SLOTS_FULL', message: 'Blue side already has 5 picks.' };
  }
  if (actionType === 'redPick' && cg.redPicks.length >= maxPicks) {
    return { valid: false, code: 'SLOTS_FULL', message: 'Red side already has 5 picks.' };
  }
  return { valid: true, code: 'OK', message: 'Legal draft action.' };
}

/**
 * Infer missing roles for a partial team roster using greedy matching (exact single-role champs first).
 */
export function inferRoleCoverage(pickIds, championIndex) {
  const assigned = {};
  const remainingChamps = [];
  for (const id of pickIds) {
    const c = championIndex.get(id);
    if (!c) continue;
    if (c.roles.length === 1 && !assigned[c.roles[0]]) {
      assigned[c.roles[0]] = c.id;
    } else {
      remainingChamps.push(c);
    }
  }
  for (const c of remainingChamps) {
    const openRole = c.roles.find((r) => !assigned[r]);
    if (openRole) assigned[openRole] = c.id;
  }
  const missingRoles = ROLES.filter((r) => !assigned[r]);
  return { assigned, missingRoles };
}

/**
 * Compute deterministic team composition analytics:
 * - Damage split (AD% / AP% / True%)
 * - 5-axis Radar (Engage, Peel, Scaling, Waveclear, Mobility)
 * - Frontline count, Flex count, Role coverage, Risk flags, Overall Synergy Score (0-100)
 */
export function analyzeComposition(pickIds, championIndex) {
  const champs = pickIds.map((id) => championIndex.get(id)).filter(Boolean);
  if (champs.length === 0) {
    return {
      count: 0,
      damageSplit: { ad: 0, ap: 0, true: 0 },
      radar: { engage: 0, peel: 0, scaling: 0, waveclear: 0, mobility: 0 },
      frontlineCount: 0,
      flexCount: 0,
      roleCoverage: { assigned: {}, missingRoles: [...ROLES] },
      riskFlags: ['No champions drafted yet.'],
      synergyScore: 0,
    };
  }

  let adSum = 0;
  let apSum = 0;
  let trueSum = 0;
  const radarSum = { engage: 0, peel: 0, scaling: 0, waveclear: 0, mobility: 0 };
  let frontlineCount = 0;
  let flexCount = 0;

  for (const c of champs) {
    adSum += c.damageSplit.ad;
    apSum += c.damageSplit.ap;
    trueSum += c.damageSplit.true;
    radarSum.engage += c.metrics.engage;
    radarSum.peel += c.metrics.peel;
    radarSum.scaling += c.metrics.scaling;
    radarSum.waveclear += c.metrics.waveclear;
    radarSum.mobility += c.metrics.mobility;
    if (c.tags.includes('Tank') || (c.tags.includes('Fighter') && !c.tags.includes('Marksman') && c.range <= 225)) {
      frontlineCount += 1;
    }
    if (c.roles.length >= 2) {
      flexCount += 1;
    }
  }

  const n = champs.length;
  const ad = Math.round(adSum / n);
  const ap = Math.round(apSum / n);
  const truePct = Math.max(0, 100 - ad - ap);

  const radar = {
    engage: Math.round(radarSum.engage / n),
    peel: Math.round(radarSum.peel / n),
    scaling: Math.round(radarSum.scaling / n),
    waveclear: Math.round(radarSum.waveclear / n),
    mobility: Math.round(radarSum.mobility / n),
  };

  const roleCoverage = inferRoleCoverage(pickIds, championIndex);
  const riskFlags = [];

  if (n >= 3 && ad >= 72) riskFlags.push(`Heavy AD skew (${ad}% AD): enemy armor stacking gains high value.`);
  if (n >= 3 && ap >= 72) riskFlags.push(`Heavy AP skew (${ap}% AP): enemy magic resist stacking gains high value.`);
  if (n >= 3 && frontlineCount === 0) riskFlags.push('Zero melee frontline: vulnerable to hard dive and objective facechecks.');
  if (n >= 3 && radar.engage < 48) riskFlags.push(`Low engage (${radar.engage}/100): difficult to force Baron/Dragon fights.`);
  if (n >= 3 && radar.waveclear < 50) riskFlags.push(`Low waveclear (${radar.waveclear}/100): vulnerable to siege compositions.`);
  if (n >= 4 && radar.peel < 48) riskFlags.push(`Low peel (${radar.peel}/100): backline carries lack disengage protection.`);

  // Transparent synergy formula (0-100)
  const dmgBalanceScore = Math.max(0, 100 - Math.abs(ad - ap) * 1.15 + truePct * 0.8);
  const radarMean = (radar.engage + radar.peel + radar.scaling + radar.waveclear + radar.mobility) / 5;
  const roleFillRatio = (ROLES.length - roleCoverage.missingRoles.length) / Math.min(n, ROLES.length);
  const frontlineBonus = frontlineCount >= 1 && frontlineCount <= 3 ? 10 : 0;
  const synergyScore = Math.max(
    10,
    Math.min(99, Math.round(dmgBalanceScore * 0.30 + radarMean * 0.45 + roleFillRatio * 15 + frontlineBonus))
  );

  return {
    count: n,
    damageSplit: { ad, ap, true: truePct },
    radar,
    frontlineCount,
    flexCount,
    roleCoverage,
    riskFlags,
    synergyScore,
  };
}

/**
 * Recommend Top-K legal champions for the target side ('blue' or 'red') using
 * explainable mathematical scoring across 5 transparent components.
 */
export function recommendPicks(series, side, championIndex, options = {}) {
  const limit = options.limit || 5;
  const roleFilter = options.roleFilter || null;
  const unavailable = getUnavailableMap(series);
  const cg = series.currentGame;
  const allyPicks = side === 'blue' ? cg.bluePicks : cg.redPicks;
  const enemyPicks = side === 'blue' ? cg.redPicks : cg.bluePicks;

  const allyStats = analyzeComposition(allyPicks, championIndex);
  const enemyStats = analyzeComposition(enemyPicks, championIndex);
  const missingRoles = new Set(allyStats.roleCoverage.missingRoles);

  const scored = [];
  for (const champ of championIndex.values()) {
    if (unavailable.has(champ.id)) continue;
    if (roleFilter && !champ.roles.includes(roleFilter)) continue;

    // 1. Role Fill (0..28)
    const fillsMissing = champ.roles.some((r) => missingRoles.has(r));
    const roleFill = fillsMissing ? SCORING_WEIGHTS.roleFill : 4;

    // 2. Damage Balance (0..22): reward bringing the scarce damage profile
    let damageBalance = 12;
    if (allyStats.count > 0) {
      if (allyStats.damageSplit.ad >= 60 && champ.damageSplit.ap >= 55) {
        damageBalance = SCORING_WEIGHTS.damageBalance;
      } else if (allyStats.damageSplit.ap >= 60 && champ.damageSplit.ad >= 55) {
        damageBalance = SCORING_WEIGHTS.damageBalance;
      } else if (champ.damageSplit.true > 0) {
        damageBalance = 18;
      } else if (
        (allyStats.damageSplit.ad >= 68 && champ.damageSplit.ad >= 75) ||
        (allyStats.damageSplit.ap >= 68 && champ.damageSplit.ap >= 75)
      ) {
        damageBalance = 4;
      } else {
        damageBalance = 14;
      }
    }

    // 3. Team Synergy (0..20): patch ally radar weaknesses & frontline gaps
    let synergyRaw = 0;
    if (allyStats.count === 0) {
      synergyRaw = (champ.metrics.engage + champ.metrics.waveclear + champ.metrics.scaling) / 300;
    } else {
      const needEngage = Math.max(0, 62 - allyStats.radar.engage) / 62;
      const needPeel = Math.max(0, 60 - allyStats.radar.peel) / 60;
      const needScaling = Math.max(0, 62 - allyStats.radar.scaling) / 62;
      const needWave = Math.max(0, 60 - allyStats.radar.waveclear) / 60;
      const needFront = allyStats.frontlineCount === 0 && (champ.tags.includes('Tank') || (champ.tags.includes('Fighter') && champ.range <= 225)) ? 0.35 : 0;
      synergyRaw = Math.min(
        1,
        (champ.metrics.engage / 100) * (0.25 + needEngage * 0.5) +
          (champ.metrics.peel / 100) * (0.2 + needPeel * 0.45) +
          (champ.metrics.scaling / 100) * (0.2 + needScaling * 0.4) +
          (champ.metrics.waveclear / 100) * (0.15 + needWave * 0.35) +
          needFront
      );
    }
    const teamSynergy = Math.round(synergyRaw * SCORING_WEIGHTS.teamSynergy * 10) / 10;

    // 4. Counter Edge vs Enemy Comp (0..18)
    let counterRaw = 0.5;
    let counterReason = 'Balanced neutral matchup';
    if (enemyStats.count > 0) {
      const checks = [];
      if (enemyStats.radar.engage >= 60) {
        checks.push({ score: ARCHETYPE_COUNTERS.vsHighEngage(champ), label: 'disengages enemy hard-engage' });
      }
      if (enemyStats.radar.scaling >= 64) {
        checks.push({ score: ARCHETYPE_COUNTERS.vsHighScaling(champ), label: 'punishes enemy late-scaling' });
      }
      if (enemyStats.radar.mobility >= 60) {
        checks.push({ score: ARCHETYPE_COUNTERS.vsHighMobility(champ), label: 'controls enemy dive/mobility' });
      }
      if (enemyStats.frontlineCount >= 2) {
        checks.push({ score: ARCHETYPE_COUNTERS.vsTankyFrontline(champ), label: 'shreds multi-frontline tanks' });
      }
      if (checks.length > 0) {
        checks.sort((a, b) => b.score - a.score);
        counterRaw = Math.min(1, checks.reduce((s, x) => s + x.score, 0) / checks.length);
        counterReason = checks[0].label;
      }
    }
    const counterEdge = Math.round(counterRaw * SCORING_WEIGHTS.counterEdge * 10) / 10;

    // 5. Flex Value (0..12): multi-role champions hide lane assignments in early draft
    const flexBonus = champ.roles.length >= 3 ? SCORING_WEIGHTS.flexBonus : champ.roles.length === 2 ? 9 : 4;

    const totalScore = Math.round((roleFill + damageBalance + teamSynergy + counterEdge + flexBonus) * 10) / 10;

    const reasons = [];
    if (fillsMissing) {
      const open = champ.roles.filter((r) => missingRoles.has(r)).join('/');
      reasons.push(`Fills open ${open}`);
    }
    if (damageBalance >= 18) {
      reasons.push(`Balances ${champ.damageType} damage`);
    }
    if (champ.roles.length >= 2) {
      reasons.push(`${champ.roles.length}-role flex (${champ.roles.join('/')})`);
    }
    if (enemyStats.count > 0 && counterEdge >= 11) {
      reasons.push(`Counter: ${counterReason}`);
    }

    scored.push({
      id: champ.id,
      name: champ.name,
      roles: champ.roles,
      damageType: champ.damageType,
      totalScore,
      breakdown: { roleFill, damageBalance, teamSynergy, counterEdge, flexBonus },
      reasons,
    });
  }

  scored.sort((a, b) => b.totalScore - a.totalScore || a.name.localeCompare(b.name));
  return scored.slice(0, limit);
}

/**
 * Compute Fearless Pool Depletion summary by role across the series.
 */
export function getRoleDepletion(series, championIndex) {
  const fearless = getFearlessLockedChampions(series);
  const summary = {};
  for (const role of ROLES) {
    summary[role] = { total: 0, locked: 0, remaining: 0, lockedNames: [] };
  }
  for (const champ of championIndex.values()) {
    for (const role of champ.roles) {
      if (!summary[role]) continue;
      summary[role].total += 1;
      if (fearless.has(champ.id)) {
        summary[role].locked += 1;
        summary[role].lockedNames.push(champ.name);
      }
    }
  }
  for (const role of ROLES) {
    summary[role].remaining = summary[role].total - summary[role].locked;
  }
  return summary;
}

/**
 * Commit the active game into completedGames and advance to the next game in the BO3/BO5 series.
 */
export function advanceGame(series, winner = 'blue') {
  const maxGames = series.format === 'BO3' ? 3 : 5;
  const current = series.currentGame;
  const completed = [
    ...(series.completedGames || []),
    {
      gameNumber: current.gameNumber,
      winner,
      blueBans: [...current.blueBans],
      redBans: [...current.redBans],
      bluePicks: [...current.bluePicks],
      redPicks: [...current.redPicks],
    },
  ];
  const nextNum = Math.min(maxGames, current.gameNumber + 1);
  return {
    ...series,
    completedGames: completed,
    currentGame: {
      gameNumber: completed.length >= maxGames ? maxGames : nextNum,
      blueBans: [],
      redBans: [],
      bluePicks: [],
      redPicks: [],
    },
  };
}

/**
 * Serialize/deserialize series state cleanly for JSON export/import and shareable URL hashes.
 */
export function exportSeriesJSON(series) {
  return JSON.stringify(series, null, 2);
}

export function importSeriesJSON(jsonText) {
  const parsed = JSON.parse(jsonText);
  if (!parsed || typeof parsed !== 'object' || !parsed.currentGame) {
    throw new Error('Invalid DraftPulse series JSON: missing currentGame object.');
  }
  const cg = parsed.currentGame;
  for (const key of ['blueBans', 'redBans', 'bluePicks', 'redPicks']) {
    if (!Array.isArray(cg[key])) {
      throw new Error(`Invalid DraftPulse series JSON: currentGame.${key} must be an array.`);
    }
  }
  return {
    seriesName: String(parsed.seriesName || 'Imported Scrim Series'),
    format: parsed.format === 'BO3' ? 'BO3' : 'BO5',
    fearlessMode: Boolean(parsed.fearlessMode !== false),
    patch: String(parsed.patch || '16.24.1'),
    blueTeam: String(parsed.blueTeam || 'Blue Side'),
    redTeam: String(parsed.redTeam || 'Red Side'),
    completedGames: Array.isArray(parsed.completedGames) ? parsed.completedGames : [],
    currentGame: {
      gameNumber: Number(cg.gameNumber || (Array.isArray(parsed.completedGames) ? parsed.completedGames.length + 1 : 1)),
      blueBans: [...cg.blueBans],
      redBans: [...cg.redBans],
      bluePicks: [...cg.bluePicks],
      redPicks: [...cg.redPicks],
    },
  };
}

/**
 * Generate a pro-coaching Markdown brief summarizing the series, Fearless locks,
 * team analytics, risk flags, and Top-5 recommended picks for both sides.
 */
export function generateCoachingBrief(series, championIndex) {
  const fearless = getFearlessLockedChampions(series);
  const blueStats = analyzeComposition(series.currentGame.bluePicks, championIndex);
  const redStats = analyzeComposition(series.currentGame.redPicks, championIndex);
  const blueRecs = recommendPicks(series, 'blue', championIndex, { limit: 5 });
  const redRecs = recommendPicks(series, 'red', championIndex, { limit: 5 });

  const nameOf = (id) => championIndex.get(id)?.name || id;
  const lines = [
    `# ${series.seriesName} — Coaching Draft Brief`,
    '',
    `- **Format:** ${series.format} (${series.fearlessMode ? 'Fearless Draft ON' : 'Standard Draft'})`,
    `- **Patch:** Riot Data Dragon ${series.patch}`,
    `- **Active Game:** Game ${series.currentGame.gameNumber}`,
    `- **Fearless Locked Champions (${fearless.size}):** ${
      fearless.size > 0 ? Array.from(fearless.keys()).map(nameOf).join(', ') : 'None yet'
    }`,
    '',
    `## ${series.blueTeam} (Blue Side) — Synergy Score: ${blueStats.synergyScore}/100`,
    `- **Bans:** ${series.currentGame.blueBans.map(nameOf).join(', ') || 'None'}`,
    `- **Picks:** ${series.currentGame.bluePicks.map(nameOf).join(', ') || 'None'}`,
    `- **Damage Split:** ${blueStats.damageSplit.ad}% AD / ${blueStats.damageSplit.ap}% AP / ${blueStats.damageSplit.true}% True`,
    `- **Radar:** Engage ${blueStats.radar.engage} | Peel ${blueStats.radar.peel} | Scaling ${blueStats.radar.scaling} | Waveclear ${blueStats.radar.waveclear} | Mobility ${blueStats.radar.mobility}`,
    `- **Risk Flags:** ${blueStats.riskFlags.length ? blueStats.riskFlags.join(' ; ') : 'No major structural risks detected.'}`,
    `- **Top-5 Recommended Next Picks:**`,
    ...blueRecs.map((r, i) => `  ${i + 1}. **${r.name}** (${r.totalScore}/100) — ${r.reasons.join(', ')}`),
    '',
    `## ${series.redTeam} (Red Side) — Synergy Score: ${redStats.synergyScore}/100`,
    `- **Bans:** ${series.currentGame.redBans.map(nameOf).join(', ') || 'None'}`,
    `- **Picks:** ${series.currentGame.redPicks.map(nameOf).join(', ') || 'None'}`,
    `- **Damage Split:** ${redStats.damageSplit.ad}% AD / ${redStats.damageSplit.ap}% AP / ${redStats.damageSplit.true}% True`,
    `- **Radar:** Engage ${redStats.radar.engage} | Peel ${redStats.radar.peel} | Scaling ${redStats.radar.scaling} | Waveclear ${redStats.radar.waveclear} | Mobility ${redStats.radar.mobility}`,
    `- **Risk Flags:** ${redStats.riskFlags.length ? redStats.riskFlags.join(' ; ') : 'No major structural risks detected.'}`,
    `- **Top-5 Recommended Next Picks:**`,
    ...redRecs.map((r, i) => `  ${i + 1}. **${r.name}** (${r.totalScore}/100) — ${r.reasons.join(', ')}`),
    '',
    '_Generated deterministically by DraftPulse LoL using official Riot Data Dragon champion data (zero fabricated winrates)._',
  ];
  return lines.join('\n');
}
