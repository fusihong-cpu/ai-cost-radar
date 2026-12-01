import { fetchCandidate } from './fetch-models.mjs';
import { runQaGate } from './qa-gate.mjs';
import { buildSite } from './build-site.mjs';

async function main() {
  console.log('=== AI Cost Radar Automated Pipeline ===');
  const candidate = await fetchCandidate();
  console.log(`[1/3 fetch] ${candidate.rawCount} raw -> ${candidate.modelCount} normalized (${candidate.skippedCount} skipped)`);

  const qa = await runQaGate();
  if (!qa.promoted) {
    console.error('[2/3 qa-gate] CIRCUIT BREAKER TRIPPED — aborting publish to protect live site.');
    for (const err of qa.errors) console.error('  ERROR:', err);
    process.exit(2);
  }
  console.log(
    `[2/3 qa-gate] PASSED (${qa.stats.modelCount} models: ${qa.stats.paidCount} paid, ${qa.stats.freeCount} free; ` +
    `+${qa.diff.addedCount}/-${qa.diff.removedCount}, ${qa.diff.priceDropCount} drops)`
  );
  for (const warn of qa.warnings) console.warn('  WARN:', warn);

  const built = await buildSite();
  console.log(`[3/3 build] Static site generated: ${built.providerPages} provider pages + index.html + llms.txt + sitemap.xml.`);
}

main().catch((err) => {
  console.error('[pipeline] Fatal error:', err);
  process.exit(1);
});
