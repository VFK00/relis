import { run } from './engine-driver.mjs';
import { frText } from './corpus.mjs';
import { writeFileSync } from 'node:fs';
const big = frText(100000);
const cases = [
  { name: 'fr-1k', text: frText(1000) },
  { name: 'fr-10k', text: frText(10000) },
  { name: 'fr-50k', text: frText(50000) },
  { name: 'fr-100k-paragraphes', text: big },
  { name: 'fr-100k-paragraphes-2e-passage(cache)', text: big },
  { name: 'fr-100k-un-seul-paragraphe', text: frText(100000, { singleParagraph: true }) },
  { name: 'fr-50k-un-seul-paragraphe', text: frText(50000, { singleParagraph: true }) },
  { name: 'fr-25k-un-seul-paragraphe', text: frText(25000, { singleParagraph: true }) },
  { name: 'fr-100001 (limite+1)', text: frText(100001) },
  { name: 'fr-1M (doit être refusé)', text: frText(1000000) },
];
const res = await run(cases, { timeoutMs: 120000 });
const res2 = await run([
  { name: 'MAXLEN=2M fr-1M-paragraphes', text: frText(1000000) },
  { name: 'MAXLEN=2M fr-200k-un-seul-paragraphe', text: frText(200000, { singleParagraph: true }) },
], { timeoutMs: 180000, env: { MAXLEN: '2000000' } });
writeFileSync('results-size.json', JSON.stringify([...res, ...res2], null, 1));
for (const r of [...res, ...res2]) console.log(r.name, r.ok ? { ms: r.ms, n: r.n, heapDeltaMB: r.heapDeltaMB, rssMB: r.rssMB, problems: r.problemCount } : r);
