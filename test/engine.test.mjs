import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildChampionIndex,
  getFearlessLockedChampions,
  validateAction,
  analyzeComposition,
  recommendPicks,
  getRoleDepletion,
  advanceGame,
  exportSeriesJSON,
  importSeriesJSON,
  generateCoachingBrief,
} from '../src/engine.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataPath = path.join(__dirname, '..', 'data', 'champions.json');
const samplePath = path.join(__dirname, '..', 'data', 'sample_scrim_series.json');

const dataset = JSON.parse(fs.readFileSync(dataPath, 'utf-8'));
const sampleSeries = JSON.parse(fs.readFileSync(samplePath, 'utf-8'));
const index = buildChampionIndex(dataset.champions);

test('1. Dataset loads all 173 Riot Data Dragon 16.24.1 champions cleanly', () => {
  assert.equal(dataset.patch, '16.24.1');
  assert.equal(dataset.champions.length, 173);
  assert.equal(index.size, 173);
  assert.ok(index.has('Ahri'));
  assert.ok(index.has('KSante'));
  assert.ok(index.has('Ambessa'));
});

test('2. Fearless Draft lock engine tracks all 20 picked champions across BO5 Games 1-2', () => {
  const locked = getFearlessLockedChampions(sampleSeries);
  assert.equal(locked.size, 20);
  assert.deepEqual(locked.get('Renekton'), { gameNumber: 1, side: 'blue' });
  assert.deepEqual(locked.get('Ambessa'), { gameNumber: 2, side: 'red' });

  // Picking a Fearless-locked champion in Game 3 must be rejected
  const check = validateAction(sampleSeries, 'Renekton', 'bluePick', index);
  assert.equal(check.valid, false);
  assert.equal(check.code, 'FEARLESS_LOCKED');

  // Disabling Fearless mode unlocks Game 1-2 picks
  const standardMode = { ...sampleSeries, fearlessMode: false };
  const unlockedCheck = validateAction(standardMode, 'Renekton', 'bluePick', index);
  assert.equal(unlockedCheck.valid, true);
});

test('3. Duplicate pick/ban validation and slot limit enforcement in active game', () => {
  const dupBan = validateAction(sampleSeries, 'Skarner', 'redPick', index);
  assert.equal(dupBan.valid, false);
  assert.equal(dupBan.code, 'ALREADY_USED');

  const legalPick = validateAction(sampleSeries, 'Orianna', 'bluePick', index);
  assert.equal(legalPick.valid, true);

  const fullBlue = {
    ...sampleSeries,
    currentGame: {
      ...sampleSeries.currentGame,
      bluePicks: ['KSante', 'Maokai', 'Orianna', 'Ashe', 'Braum'],
    },
  };
  const overLimit = validateAction(fullBlue, 'Lux', 'bluePick', index);
  assert.equal(overLimit.valid, false);
  assert.equal(overLimit.code, 'SLOTS_FULL');
});

test('4. Team composition analytics detects heavy AD skew and zero frontline risks', () => {
  const allAdSquishy = analyzeComposition(['Jayce', 'Graves', 'Zed', 'Caitlyn', 'Ashe'], index);
  assert.ok(allAdSquishy.damageSplit.ad >= 75, `Expected heavy AD >= 75%, got ${allAdSquishy.damageSplit.ad}%`);
  assert.ok(allAdSquishy.riskFlags.some((f) => f.includes('Heavy AD skew')));
  assert.equal(allAdSquishy.frontlineCount, 0);
  assert.ok(allAdSquishy.riskFlags.some((f) => f.includes('Zero melee frontline')));

  const balanced = analyzeComposition(['Ornn', 'Sejuani', 'Orianna', 'Jinx', 'Braum'], index);
  assert.ok(balanced.damageSplit.ad >= 30 && balanced.damageSplit.ap >= 30);
  assert.ok(balanced.frontlineCount >= 2);
  assert.ok(balanced.synergyScore >= 70, `Expected balanced synergy >= 70, got ${balanced.synergyScore}`);
});

test('5. Counter/Flex recommendation engine respects Fearless locks and ranks explainable Top-5', () => {
  const locked = getFearlessLockedChampions(sampleSeries);
  const recs = recommendPicks(sampleSeries, 'blue', index, { limit: 5 });
  assert.equal(recs.length, 5);
  for (let i = 0; i < recs.length; i++) {
    assert.equal(locked.has(recs[i].id), false, `Recommended Fearless-locked champ ${recs[i].id}`);
    assert.ok(recs[i].totalScore > 0 && recs[i].totalScore <= 100);
    assert.ok(recs[i].reasons.length > 0);
    if (i > 0) {
      assert.ok(recs[i - 1].totalScore >= recs[i].totalScore, 'Recommendations must be sorted descending');
    }
  }

  // Role-filtered recommendation returns only matching role
  const midRecs = recommendPicks(sampleSeries, 'blue', index, { limit: 5, roleFilter: 'Mid' });
  assert.equal(midRecs.length, 5);
  for (const r of midRecs) {
    assert.ok(r.roles.includes('Mid'), `${r.name} does not play Mid`);
  }
});

test('6. Advance Game locks Game 3 picks into Fearless pool for Game 4', () => {
  const g3Full = {
    ...sampleSeries,
    currentGame: {
      gameNumber: 3,
      blueBans: ['Skarner', 'Aurora', 'Yone', 'Poppy', 'Ziggs'],
      redBans: ['Vi', 'Rumble', 'Kalista', 'Ashe', 'Leona'],
      bluePicks: ['KSante', 'Maokai', 'Orianna', 'Sivir', 'Braum'],
      redPicks: ['Jax', 'LeeSin', 'Azir', 'Aphelios', 'Nautilus'],
    },
  };
  const g4Series = advanceGame(g3Full, 'blue');
  assert.equal(g4Series.completedGames.length, 3);
  assert.equal(g4Series.currentGame.gameNumber, 4);
  assert.equal(g4Series.currentGame.bluePicks.length, 0);

  const lockedG4 = getFearlessLockedChampions(g4Series);
  assert.equal(lockedG4.size, 30);
  assert.equal(lockedG4.get('Orianna').gameNumber, 3);
  assert.equal(lockedG4.get('Azir').gameNumber, 3);

  const depletion = getRoleDepletion(g4Series, index);
  assert.ok(depletion.Mid.locked >= 5);
  assert.equal(depletion.Mid.remaining, depletion.Mid.total - depletion.Mid.locked);
});

test('7. JSON Export/Import round-trip and Coaching Brief Markdown generation', () => {
  const rawJson = exportSeriesJSON(sampleSeries);
  const restored = importSeriesJSON(rawJson);
  assert.equal(restored.seriesName, sampleSeries.seriesName);
  assert.equal(restored.completedGames.length, 2);
  assert.deepEqual(restored.currentGame.bluePicks, ['KSante', 'Maokai']);

  assert.throws(() => importSeriesJSON('{"broken":true}'), /missing currentGame/);

  const brief = generateCoachingBrief(sampleSeries, index);
  assert.ok(brief.includes('# Cloud9 LCS Fearless BO5 Scrim Block'));
  assert.ok(brief.includes('Fearless Locked Champions (20)'));
  assert.ok(brief.includes('Top-5 Recommended Next Picks'));
});
