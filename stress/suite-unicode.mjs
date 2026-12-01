import { run } from './engine-driver.mjs';
import { writeFileSync } from 'node:fs';
const nfd = (s) => s.normalize('NFD');
const C = [
  ['emoji avant faute', "😀 Je suis aller a l'ecole!"],
  ['emoji collé au mot', "J'ai une erreure😀 ici."],
  ['emoji collé avant mot', "J'ai une 😀erreure ici."],
  ['ZWJ dans mot', "Une erre‍ure ici."],
  ['ZWJ famille + faute', "👨‍👩‍👧‍👦 Les enfant jouent."],
  ['drapeau + faute', '🇫🇷 Il faut que tu fais attention.'],
  ['skin tone', '👍🏽 c est une erreure'],
  ['NFD accents', nfd("Je suis allé à l'école, c'est une erreure évidente. Ça marche très bien."), 'NFD'],
  ['NFD faute accentuée', nfd("Il a mangé une pomme tres mure et des fraises tres bonnes.")],
  ['NFD mot correct seul', nfd('élève')],
  ['NFC vs NFD même texte (NFC)', "Les élèves ont été très sérieux."],
  ['NFC vs NFD même texte (NFD)', nfd("Les élèves ont été très sérieux.")],
  ['combinant isolé en début', '́erreure ici.'],
  ['Zalgo léger', 'U̶n̶e erreure i̶c̶i.'],
  ['RTL mélange', 'Le mot مرحبا est arabe, et erreure est faux.'],
  ['RLO override', 'Un ‮erreure‬ texte.'],
  ['CJK mélange', 'Le mot 你好 veut dire bonjour, mais erreure est faux.'],
  ['tabulations', "Je\tsuis\taller\ta\tl'ecole."],
  ['\\r\\n', "Je suis aller.\r\nIl faut que tu fais.\r\nUne erreure."],
  ['\\r seul', "Je suis aller.\rIl faut que tu fais.\rUne erreure."],
  ['U+2028', "Je suis aller. Une erreure."],
  ['nul au milieu du mot', 'Une err\u0000eure ici.'],
  ['nul entre mots', 'Une\u0000erreure\u0000ici.'],
  ['surrogate haut isolé avant mot', 'Une \ud83derreure ici.'],
  ['surrogate bas isolé après mot', 'Une erreure\ude00 ici.'],
  ['surrogates inversés', 'Une \ude00\ud83d erreure.'],
  ['espace insécable fine', 'Bonjour ! Ça va ? Une erreure ;'],
  ['guillemets imbriqués', '« Il a dit : « je suis aller » puis « erreure » »'],
  ['guillemets mixtes', '"Il a dit « bonjour" »'],
  ['apostrophe typographique', 'L’ecole c’est une erreure.'],
  ['mathématiques 𝐞𝐫𝐫𝐞𝐮𝐫𝐞', 'Le mot 𝐞𝐫𝐫𝐞𝐮𝐫𝐞 en gras mathématique.'],
  ['lettres hors BMP + faute', '𝔘𝔫𝔢 erreure 𝔦𝔠𝔦.'],
  ['variation selector', 'Un ❤️ et une erreure.'],
  ['ligature œ/Œ', 'Un oeuvre et un coeur, Œuvre.'],
  ['majuscules accentuées', 'ÉCOLE ERREURE ÇA'],
  ['chiffres arabes-indiens', 'Il a ٣ erreures.'],
  ['soft hyphen', 'Une er­reure ici.'],
  ['ZWSP', 'Une​erreure​ici.'],
  ['BOM en tête', '﻿Je suis aller a l\'ecole.'],
  ['chaîne vide', ''],
  ['un espace', ' '],
  ['un émoji seul', '😀'],
  ['seulement ponctuation', '?!.,;:'],
];
const cases = C.map(([name, text]) => ({ name, text, language: 'fr-FR', withMatches: true, mode: 'fixpoint' }));
// langue auto sur textes courts / mélangés
const L = [
  ['auto: "Bonjour"', 'Bonjour'], ['auto: "Hello"', 'Hello'], ['auto: "ok"', 'ok'], ['auto: "Merci beaucoup"', 'Merci beaucoup'],
  ['auto: "the"', 'the'], ['auto: "a"', 'a'], ['auto: "Hola"', 'Hola'], ['auto: "Danke"', 'Danke'], ['auto: "Je"', 'Je'],
  ['auto: "Die"', 'Die'], ['auto: "este"', 'este'], ['auto: "Ich bin müde"', 'Ich bin müde'], ['auto: "Je suis fatigué"', 'Je suis fatigué'],
  ['auto: "I am tired"', 'I am tired'], ['auto: "Estoy cansado"', 'Estoy cansado'], ['auto: mélange fr/en', 'Le meeting de demain is cancelled, sorry'],
  ['auto: code', 'const x = foo(bar); return x;'], ['auto: emojis', '😀😀😀'], ['auto: chiffres', '123 456'],
  ['auto: anglais avec accents', 'The café served crème brûlée and a piñata.'], ['auto: français sans accents', 'il fait beau ce matin et nous allons a la plage'],
  ['auto: SMS fr', 'slt cv ? tkt jsuis la dans 5 min'], ['auto: espagnol sans accents', 'hola como estas yo estoy bien gracias'],
  ['auto: allemand sans umlaut', 'ich gehe heute mit meinem hund spazieren'], ['auto: italien (non pris en charge)', 'Ciao, come stai? Io sto bene, grazie mille.'],
  ['auto: portugais (non pris en charge)', 'Olá, tudo bem? Eu estou muito bem, obrigado.'], ['auto: phrase EN 1re puis FR', 'Hello world. Bonjour à tous les amis du monde entier, comment allez-vous aujourd\'hui ?'],
];
for (const [name, text] of L) cases.push({ name, text, language: 'auto', withMatches: true });
cases.push({ name: 'fr-FR sur texte anglais', text: 'The quick brown fox jumps over the lazy dog.', language: 'fr-FR', withMatches: true });
cases.push({ name: 'auto preferredVariants de-CH', text: 'Ich heisse Peter und wohne in Zürich, das ist schön.', language: 'auto', opts: { preferredVariants: ['de-CH'] }, withMatches: true });
const res = await run(cases, { timeoutMs: 20000 });
writeFileSync('results-unicode.json', JSON.stringify(res, null, 1));
for (const r of res) {
  if (!r.ok) { console.log('##', r.name, r.timeout ? 'TIMEOUT' : r.error); continue; }
  const det = r.detected ? `${r.lang} (détecté ${r.detected.code} ${r.detected.confidence} ${r.detected.source})` : '';
  console.log(`## ${r.name} - ${r.ms} ms, ${r.n} matches ${det}`);
  for (const m of r.matches ?? []) console.log('   ', m.rule, m.off, m.len, JSON.stringify(m.cov), '→', JSON.stringify(m.repl), m.safe ? 'safe' : '');
  for (const p of r.problems) console.log('   !! PROBLÈME', JSON.stringify(p));
  for (const f of r.fix ?? []) if (f.it !== undefined) console.log(`   [fix it${f.it}] appliquées=${f.applied} sautées=${f.skipped} restantes=${f.remaining} pb=${f.problems} → ${JSON.stringify(f.text).slice(0, 200)}${f.it > 0 || f.remaining ? ' | ' + JSON.stringify(f.sample.slice(0, 6)) : ''}`); else console.log('   [fix] CYCLE');
}
