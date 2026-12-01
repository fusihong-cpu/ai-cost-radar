import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, DATA_DIR, CANDIDATE_PATH } from './fetch-models.mjs';

export const LIVE_MODELS_PATH = path.join(DATA_DIR, 'models.json');
export const CHANGELOG_PATH = path.join(DATA_DIR, 'changelog.json');
export const SNAPSHOTS_DIR = path.join(DATA_DIR, 'snapshots');

async function readJsonOrNull(filePath) {
  try {
    const text = await fs.readFile(filePath, 'utf8');
    return JSON.parse(text);
  } catch (err) {
    if (err && err.code === 'ENOENT') return null;
    throw err;
  }
}

function round4(val) {
  return Math.round(val * 10000) / 10000;
}

export function validateCandidate(candidate, previous, rules) {
  const errors = [];
  const warnings = [];

  if (!candidate || !Array.isArray(candidate.models)) {
    errors.push('Candidate payload is missing a valid models array.');
    return { ok: false, errors, warnings };
  }

  const count = candidate.models.length;
  if (count < rules.minModels) {
    errors.push(`Model count ${count} is below circuit-breaker minimum (${rules.minModels}).`);
  }

  const seenIds = new Set();
  let freeCount = 0;
  let maxObservedPrice = 0;

  for (const m of candidate.models) {
    if (!m.id || typeof m.id !== 'string') {
      errors.push('Encountered model with missing id.');
      break;
    }
    if (seenIds.has(m.id)) {
      errors.push(`Duplicate model id detected: ${m.id}`);
      break;
    }
    seenIds.add(m.id);

    if (!Number.isFinite(m.inputPer1M) || !Number.isFinite(m.outputPer1M) || m.inputPer1M < 0 || m.outputPer1M < 0) {
      errors.push(`Invalid negative or NaN pricing for model ${m.id}.`);
      break;
    }
    maxObservedPrice = Math.max(maxObservedPrice, m.inputPer1M, m.outputPer1M);
    if (m.inputPer1M > rules.maxPricePer1MUsd || m.outputPer1M > rules.maxPricePer1MUsd) {
      warnings.push(`Extreme price outlier detected: ${m.id} (in=$${m.inputPer1M}, out=$${m.outputPer1M} per 1M).`);
    }
    if (m.isFree) freeCount += 1;
  }

  const freeRatio = count > 0 ? freeCount / count : 1;
  if (freeRatio > rules.maxFreeRatio) {
    errors.push(`Suspicious free-model ratio ${(freeRatio * 100).toFixed(1)}% exceeds ceiling ${(rules.maxFreeRatio * 100).toFixed(1)}% (possible upstream pricing outage).`);
  }

  if (previous && Array.isArray(previous.models) && previous.models.length > 0) {
    const prevCount = previous.models.length;
    const dropRatio = (prevCount - count) / prevCount;
    if (dropRatio > rules.maxDropRatio) {
      errors.push(
        `Sudden catalog drop detected: ${prevCount} -> ${count} (-${(dropRatio * 100).toFixed(1)}%), exceeding maxDropRatio ${(rules.maxDropRatio * 100).toFixed(1)}%.`
      );
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    stats: {
      modelCount: count,
      freeCount,
      paidCount: count - freeCount,
      maxObservedPrice: round4(maxObservedPrice)
    }
  };
}

export function computeDiff(previous, candidate) {
  const prevMap = new Map((previous?.models || []).map((m) => [m.id, m]));
  const currMap = new Map((candidate?.models || []).map((m) => [m.id, m]));

  const added = [];
  const removed = [];
  const priceDrops = [];
  const priceIncreases = [];

  for (const [id, curr] of currMap.entries()) {
    const prev = prevMap.get(id);
    if (!prev) {
      added.push({
        id: curr.id,
        name: curr.name,
        provider: curr.provider,
        providerLabel: curr.providerLabel,
        inputPer1M: curr.inputPer1M,
        outputPer1M: curr.outputPer1M,
        isFree: curr.isFree
      });
      continue;
    }

    const inputChanged = Math.abs(curr.inputPer1M - prev.inputPer1M) >= 0.0001;
    const outputChanged = Math.abs(curr.outputPer1M - prev.outputPer1M) >= 0.0001;
    if (!inputChanged && !outputChanged) continue;

    const deltaBlended = round4(curr.blendedPer1M - prev.blendedPer1M);
    const pctChange = prev.blendedPer1M > 0
      ? Math.round(((curr.blendedPer1M - prev.blendedPer1M) / prev.blendedPer1M) * 1000) / 10
      : null;

    const entry = {
      id: curr.id,
      name: curr.name,
      provider: curr.provider,
      providerLabel: curr.providerLabel,
      prevInputPer1M: prev.inputPer1M,
      inputPer1M: curr.inputPer1M,
      prevOutputPer1M: prev.outputPer1M,
      outputPer1M: curr.outputPer1M,
      pctChange
    };

    if (deltaBlended < 0) priceDrops.push(entry);
    else if (deltaBlended > 0) priceIncreases.push(entry);
  }

  for (const [id, prev] of prevMap.entries()) {
    if (!currMap.has(id)) {
      removed.push({ id: prev.id, name: prev.name, provider: prev.provider });
    }
  }

  return {
    timestamp: candidate.fetchedAt || new Date().toISOString(),
    isInitialBaseline: !previous,
    totalModels: candidate.models.length,
    addedCount: added.length,
    removedCount: removed.length,
    priceDropCount: priceDrops.length,
    priceIncreaseCount: priceIncreases.length,
    added: added.slice(0, 30),
    removed: removed.slice(0, 30),
    priceDrops: priceDrops.slice(0, 30),
    priceIncreases: priceIncreases.slice(0, 30)
  };
}

export async function runQaGate(options = {}) {
  const config = options.config || await loadConfig();
  const rules = config.qaCircuitBreaker;
  const candidatePath = options.candidatePath || CANDIDATE_PATH;
  const livePath = options.livePath || LIVE_MODELS_PATH;
  const changelogPath = options.changelogPath || CHANGELOG_PATH;
  const snapshotsDir = options.snapshotsDir || SNAPSHOTS_DIR;

  const candidate = await readJsonOrNull(candidatePath);
  const previous = await readJsonOrNull(livePath);

  const verdict = validateCandidate(candidate, previous, rules);
  if (!verdict.ok) {
    return {
      promoted: false,
      circuitTripped: true,
      errors: verdict.errors,
      warnings: verdict.warnings
    };
  }

  const diff = computeDiff(previous, candidate);
  const existingChangelog = (await readJsonOrNull(changelogPath)) || { entries: [] };

  const hasMeaningfulChange =
    diff.isInitialBaseline ||
    diff.addedCount > 0 ||
    diff.removedCount > 0 ||
    diff.priceDropCount > 0 ||
    diff.priceIncreaseCount > 0;

  const nextEntries = hasMeaningfulChange
    ? [diff, ...(Array.isArray(existingChangelog.entries) ? existingChangelog.entries : [])].slice(
        0,
        rules.maxChangelogEntries || 50
      )
    : (existingChangelog.entries || []);

  await fs.mkdir(path.dirname(livePath), { recursive: true });
  await fs.writeFile(livePath, JSON.stringify(candidate, null, 2) + '\n', 'utf8');
  await fs.writeFile(
    changelogPath,
    JSON.stringify({ updatedAt: candidate.fetchedAt, entries: nextEntries }, null, 2) + '\n',
    'utf8'
  );

  // Persist daily snapshot with retention pruning
  await fs.mkdir(snapshotsDir, { recursive: true });
  const dayStamp = (candidate.fetchedAt || new Date().toISOString()).slice(0, 10);
  await fs.writeFile(
    path.join(snapshotsDir, `${dayStamp}.json`),
    JSON.stringify({ fetchedAt: candidate.fetchedAt, modelCount: candidate.modelCount, stats: verdict.stats }, null, 2) + '\n',
    'utf8'
  );
  const snaps = (await fs.readdir(snapshotsDir)).filter((f) => f.endsWith('.json')).sort();
  const maxSnaps = rules.maxHistorySnapshots || 30;
  if (snaps.length > maxSnaps) {
    for (const stale of snaps.slice(0, snaps.length - maxSnaps)) {
      await fs.unlink(path.join(snapshotsDir, stale));
    }
  }

  return {
    promoted: true,
    circuitTripped: false,
    errors: [],
    warnings: verdict.warnings,
    stats: verdict.stats,
    diff
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await runQaGate();
  if (!result.promoted) {
    console.error('[qa-gate] CIRCUIT BREAKER TRIPPED! Previous live data preserved.');
    for (const err of result.errors) console.error('  - ERROR:', err);
    process.exit(2);
  }
  console.log(
    `[qa-gate] PASSED -> Promoted ${result.stats.modelCount} models (${result.stats.paidCount} paid, ${result.stats.freeCount} free). ` +
    `Diff: +${result.diff.addedCount} added, -${result.diff.removedCount} removed, ${result.diff.priceDropCount} drops, ${result.diff.priceIncreaseCount} increases.`
  );
  for (const warn of result.warnings) console.warn('  - WARN:', warn);
}
