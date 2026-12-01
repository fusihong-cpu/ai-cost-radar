import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { normalizePayload, loadConfig } from '../scripts/fetch-models.mjs';
import { validateCandidate, computeDiff, runQaGate } from '../scripts/qa-gate.mjs';
import { buildSite, DIST_DIR } from '../scripts/build-site.mjs';

function makeMockRawModels(count, priceScale = 1) {
  const data = [];
  const providers = ['openai', 'anthropic', 'google', 'deepseek', 'qwen'];
  for (let i = 0; i < count; i++) {
    const prov = providers[i % providers.length];
    const isFree = i % 10 === 0;
    const prompt = isFree ? '0' : String((0.0000005 + i * 0.00000002) * priceScale);
    const completion = isFree ? '0' : String((0.0000015 + i * 0.00000004) * priceScale);
    data.push({
      id: `${prov}/model-${i}`,
      name: `${prov.toUpperCase()} Model ${i}`,
      description: `Test model ${i}`,
      context_length: i % 3 === 0 ? 1_000_000 : 128_000,
      pricing: { prompt, completion, request: '0' },
      architecture: { input_modalities: i % 2 === 0 ? ['text', 'image'] : ['text'], output_modalities: ['text'] },
      supported_parameters: ['tools']
    });
  }
  // Include a router sentinel model with negative price that should be skipped cleanly
  data.push({
    id: 'openrouter/auto',
    name: 'Auto Router',
    context_length: 200_000,
    pricing: { prompt: '-1', completion: '-1' }
  });
  return { data };
}

async function testNormalization() {
  const payload = normalizePayload(makeMockRawModels(20), '2026-11-30T00:00:00.000Z');
  assert.equal(payload.rawCount, 21);
  assert.equal(payload.skippedCount, 1, 'Negative sentinel router model must be skipped');
  assert.equal(payload.modelCount, 20);

  const paid = payload.models.find((m) => m.id === 'anthropic/model-1');
  assert.ok(paid, 'Expected anthropic/model-1');
  const expectedBlended = Math.round(((paid.inputPer1M * 3 + paid.outputPer1M) / 4) * 10000) / 10000;
  assert.equal(paid.blendedPer1M, expectedBlended, 'Blended price must match 3:1 input/output ratio');
  assert.equal(paid.isFree, false);

  const free = payload.models.find((m) => m.id === 'openai/model-0');
  assert.equal(free.isFree, true);
  assert.equal(free.supportsVision, true);
  console.log('  [PASS] Normalization & blended pricing math');
}

async function testCircuitBreakerAndDiff() {
  const config = await loadConfig();
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-cost-radar-test-'));
  try {
    const candidatePath = path.join(tmpDir, 'candidate.json');
    const livePath = path.join(tmpDir, 'models.json');
    const changelogPath = path.join(tmpDir, 'changelog.json');
    const snapshotsDir = path.join(tmpDir, 'snapshots');

    // 1. Initial baseline passes
    const baseline = normalizePayload(makeMockRawModels(200, 1.0), '2026-11-29T00:00:00.000Z');
    await fs.writeFile(candidatePath, JSON.stringify(baseline), 'utf8');
    const r1 = await runQaGate({ config, candidatePath, livePath, changelogPath, snapshotsDir });
    assert.equal(r1.promoted, true);
    assert.equal(r1.circuitTripped, false);
    assert.equal(r1.diff.isInitialBaseline, true);

    // 2. Sudden >30% catalog drop TRIPS CIRCUIT BREAKER and preserves baseline
    const shrunk = normalizePayload(makeMockRawModels(100, 1.0), '2026-11-30T00:00:00.000Z');
    await fs.writeFile(candidatePath, JSON.stringify(shrunk), 'utf8');
    const r2 = await runQaGate({ config, candidatePath, livePath, changelogPath, snapshotsDir });
    assert.equal(r2.promoted, false);
    assert.equal(r2.circuitTripped, true);
    assert.ok(r2.errors.length >= 1);

    const preserved = JSON.parse(await fs.readFile(livePath, 'utf8'));
    assert.equal(preserved.modelCount, 200, 'Live models.json must remain untouched after circuit break');

    // 3. Valid update with 20% price drop promotes and records changelog
    const cheaper = normalizePayload(makeMockRawModels(205, 0.8), '2026-11-30T06:00:00.000Z');
    await fs.writeFile(candidatePath, JSON.stringify(cheaper), 'utf8');
    const r3 = await runQaGate({ config, candidatePath, livePath, changelogPath, snapshotsDir });
    assert.equal(r3.promoted, true);
    assert.equal(r3.diff.addedCount, 5);
    assert.ok(r3.diff.priceDropCount > 100, 'Should detect price drops across paid models');

    // 4. Negative price directly injected into candidate fails validation
    const badPrice = structuredClone(cheaper);
    badPrice.models[0].inputPer1M = -5;
    const verdict = validateCandidate(badPrice, cheaper, config.qaCircuitBreaker);
    assert.equal(verdict.ok, false);

    // 5. Diff helper sanity
    const diff = computeDiff(baseline, cheaper);
    assert.equal(diff.addedCount, 5);
    console.log('  [PASS] QA Circuit Breaker (drop protection, negative price, diff tracking)');
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

async function testBuiltArtifacts() {
  const indexHtml = await fs.readFile(path.join(DIST_DIR, 'index.html'), 'utf8');
  const llmsTxt = await fs.readFile(path.join(DIST_DIR, 'llms.txt'), 'utf8');
  const sitemapXml = await fs.readFile(path.join(DIST_DIR, 'sitemap.xml'), 'utf8');
  const robotsTxt = await fs.readFile(path.join(DIST_DIR, 'robots.txt'), 'utf8');
  const modelsJson = JSON.parse(await fs.readFile(path.join(DIST_DIR, 'data', 'models.json'), 'utf8'));

  assert.ok(modelsJson.modelCount >= 150, `Expected >= 150 live models, got ${modelsJson.modelCount}`);
  assert.ok(indexHtml.includes('application/ld+json'), 'Missing JSON-LD structured data');
  assert.ok(indexHtml.includes('command="--sort"'), 'Missing modern-web-guidance invoker sort commands');
  assert.ok(indexHtml.includes('meta name="color-scheme" content="light dark"'), 'Missing dark-mode color-scheme meta');
  assert.ok(llmsTxt.includes('# AI Cost Radar'), 'Missing llms.txt header');
  assert.ok(sitemapXml.includes('<urlset'), 'Missing sitemap.xml urlset');
  assert.ok(robotsTxt.includes('Sitemap:'), 'Missing robots.txt sitemap reference');

  const providerFiles = await fs.readdir(path.join(DIST_DIR, 'providers'));
  assert.ok(providerFiles.length >= 6, `Expected >= 6 provider SEO pages, got ${providerFiles.length}`);
  console.log(`  [PASS] Built dist/ artifacts verified (${modelsJson.modelCount} live models, ${providerFiles.length} provider pages)`);
}

console.log('Running AI Cost Radar test suite...');
await testNormalization();
await testCircuitBreakerAndDiff();
await testBuiltArtifacts();
console.log('ALL TESTS PASSED!');
