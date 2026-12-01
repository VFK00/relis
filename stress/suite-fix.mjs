import { run } from './engine-driver.mjs';
import { FR_SENTENCES, EN_SENTENCES, ES_SENTENCES, DE_SENTENCES } from './corpus.mjs';
import { writeFileSync } from 'node:fs';
const extra = [
  "Ils ont manger, boire et dormir.", "Je les ai vu hier.", "Les fille et les garçon sont partis.", "c'est c'est une erreur erreur.",
  "Il a dit:\"bonjour\" ,puis il est partit .", "Un  deux   trois.", "Elle est aller au marché et a acheter du pain , du lait.",
  "Ca va ?Oui ça va !", "Il etait une fois , une princesse qui vivait dans un chateau.", "Nous nous sommes rencontrés à 8h30 ...",
  "Le prix est de 10 euros , soit 1 000 € .", "Quelle heure est il ?", "J'ai acheter des pomme , des poire et des banane.",
  "Malgré qu'il soit tard, on continue de de travailler.", "Il pleut. il fait froid. on reste.", "« Bonjour» , dit-il.",
  "Les chevals sont dans le prés.", "Peut être que oui, peut-être que non.", "Il faut se rappeler de ça.", "Au jour d'aujourd'hui je pense que.",
  "Je vais au coiffeur.", "Il est sorti dehors pour monter en haut.", "Si j'aurais su j'aurais pas venu.",
  "Voila , c'est fini .Merci !", "Ceci est un test.Un autre test.", "Il y a 3 erreurs ...dans ce texte", "Ces erreurs sont dûes au hasard.",
  "Je suis aller a l'ecole avec mon chien, mon chat et mon poisson, puis je suis rentrer.",
  "Elle   s'est   rendue   compte   de   son   erreure.", "L'homme qu'elle a vu hier est partit.",
];
const cases = [];
for (const s of [...FR_SENTENCES, ...extra]) { cases.push({ name: 'fr: ' + s, text: s, language: 'fr-FR', withMatches: true, mode: 'fixpoint' }); cases.push({ name: 'fr(safe): ' + s, text: s, language: 'fr-FR', mode: 'fixpoint', safeOnly: true }); }
for (const s of EN_SENTENCES) cases.push({ name: 'en: ' + s, text: s, language: 'en-US', withMatches: true, mode: 'fixpoint' });
for (const s of ES_SENTENCES) cases.push({ name: 'es: ' + s, text: s, language: 'es', withMatches: true, mode: 'fixpoint' });
for (const s of DE_SENTENCES) cases.push({ name: 'de: ' + s, text: s, language: 'de-DE', withMatches: true, mode: 'fixpoint' });
cases.push({ name: 'fr: corpus entier', text: [...FR_SENTENCES, ...extra].join(' '), language: 'fr-FR', mode: 'fixpoint' });
cases.push({ name: 'fr(safe): corpus entier', text: [...FR_SENTENCES, ...extra].join('\n'), language: 'fr-FR', mode: 'fixpoint', safeOnly: true });
cases.push({ name: 'fr picky: corpus entier', text: [...FR_SENTENCES, ...extra].join('\n'), language: 'fr-FR', mode: 'fixpoint', opts: { level: 'picky' }, withMatches: true });
const res = await run(cases, { timeoutMs: 20000 });
writeFileSync('results-fix.json', JSON.stringify(res, null, 1));
for (const r of res) {
  if (!r.ok) { console.log('##', r.name, r.timeout ? 'TIMEOUT' : r.error); continue; }
  const fx = (r.fix ?? []).filter((f) => f.it !== undefined);
  const cyc = (r.fix ?? []).some((f) => f.cycle);
  console.log(`## ${r.name} - ${r.n} matches${r.problemCount ? ' PB=' + r.problemCount : ''}${cyc ? ' CYCLE!' : ''}${fx.length > 1 ? ' ITÉRATIONS=' + fx.length : ''}`);
  if (r.name.includes('corpus')) { for (const f of fx) console.log(`   [it${f.it}] appl=${f.applied} saut=${f.skipped} rest=${f.remaining}`); if (r.name.startsWith('fr picky')) console.log('   ', JSON.stringify(r.rules)); continue; }
  for (const m of r.matches ?? []) console.log('   ', m.rule, JSON.stringify(m.cov), '→', JSON.stringify(m.repl), m.safe ? 'safe' : '');
  for (const f of fx) console.log(`   [it${f.it}] → ${JSON.stringify(f.text)}${f.remaining ? '  RESTE: ' + JSON.stringify(f.sample.slice(0, 5)) : ''}`);
}
