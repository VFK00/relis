#!/usr/bin/env node
/**
 * Compile les dictionnaires Hunspell (paquets npm `dictionary-*`) en listes de formes
 * fléchies triées et « front-codées » (préfixe commun + suffixe), chargeables à la fois
 * par l'API Node, par l'éditeur web (Web Worker) et par l'extension Firefox.
 *
 * Pourquoi ? Charger un .aff/.dic avec nspell coûte ~2,5 s et ~300 Mo de tas pour le
 * français (l'expansion des affixes se fait au chargement). On fait cette expansion UNE
 * fois ici : la liste française finale pèse ~1,9 Mo (≈330 Ko gzip) et se charge en
 * quelques centaines de millisecondes dans une structure compacte (une chaîne + offsets).
 *
 * Format de sortie (texte UTF-8, une forme par ligne, triée par unités de code UTF-16) :
 *   <caractère préfixe><suffixe>
 * où le caractère préfixe vaut String.fromCharCode(48 + longueur du préfixe commun avec
 * la ligne précédente), plafonnée à PREFIX_MAX.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FORMAT_VERSION = 4;
const PREFIX_MAX = 60;
const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(here, '..', 'dictionaries');

/** id de sortie -> paquet npm + options de filtrage */
const SOURCES = [
  { id: 'fr', pkg: 'dictionary-fr', dropElided: true, addStems: false },
  { id: 'en-US', pkg: 'dictionary-en', dropElided: false, addStems: false },
  { id: 'en-GB', pkg: 'dictionary-en-gb', dropElided: false, addStems: false },
  { id: 'es', pkg: 'dictionary-es', dropElided: false, addStems: false },
  // nspell perd certaines entrées allemandes doublées (ex. « gehen ») : on rajoute les radicaux bruts.
  { id: 'de', pkg: 'dictionary-de', dropElided: false, addStems: true },
];

const ELIDED = /^(?:[cdjlmnst]|qu|jusqu|lorsqu|puisqu|quoiqu)'/i;

function pkgDir(pkg) {
  // Les paquets dictionary-* n'exportent pas package.json : on part du point d'entrée.
  return path.dirname(fileURLToPath(import.meta.resolve(pkg)));
}

function upToDate(source) {
  const target = path.join(outDir, `${source.id}.txt`);
  const manifestPath = path.join(outDir, 'manifest.json');
  if (!fs.existsSync(target) || !fs.existsSync(manifestPath)) return false;
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const entry = manifest.dictionaries?.[source.id];
    const version = JSON.parse(fs.readFileSync(path.join(pkgDir(source.pkg), 'package.json'), 'utf8')).version;
    return manifest.formatVersion === FORMAT_VERSION && entry?.sourceVersion === version;
  } catch {
    return false;
  }
}

function normalizeForm(word) {
  return word.normalize('NFC').replace(/’/g, "'");
}

function keep(word, source) {
  if (!word) return false;
  if (word.startsWith('-') || word.endsWith('-')) return false;
  if (/\d/.test(word)) return false;
  if (/\s/.test(word)) return false;
  if (source.dropElided && ELIDED.test(word)) return false;
  return true;
}

/** Découpe la chaîne de drapeaux d'une entrée selon la directive FLAG du fichier .aff. */
function splitFlags(flags, type) {
  if (type === 'long') return flags.match(/../gu) ?? [];
  if (type === 'num') return flags.split(',').filter(Boolean);
  return [...flags];
}

/**
 * Retire du .dic les entrées qui ne sont pas des mots autonomes : ONLYINCOMPOUND (« haus »
 * n'existe en allemand que dans « Rathaus ») et FORBIDDENWORD (formes listées pour être refusées).
 * Sans ce filtre, « das haus » ou « der tisch » étaient acceptés : la majuscule des noms
 * allemands n'était jamais vérifiée.
 */
function standaloneDictionary(dictionary) {
  const aff = new TextDecoder().decode(dictionary.aff).replace(/\r\n/g, '\n');
  const directive = (name) => new RegExp(`^${name}\\s+(\\S+)`, 'm').exec(aff)?.[1];
  const type = directive('FLAG');
  const excluded = [directive('ONLYINCOMPOUND'), directive('FORBIDDENWORD')].filter(Boolean);
  const needAffix = directive('NEEDAFFIX');
  const lines = new TextDecoder().decode(dictionary.dic).split('\n');
  const kept = [];
  const stems = [];
  let dropped = 0;
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const entry = line.split(/[\t ]/)[0] ?? '';
    const slash = entry.search(/(?<!\\)\//);
    const flags = slash === -1 ? [] : splitFlags(entry.slice(slash + 1), type);
    if (excluded.some((flag) => flags.includes(flag))) {
      dropped++;
      continue;
    }
    kept.push(line);
    if (!needAffix || !flags.includes(needAffix)) stems.push(slash === -1 ? entry : entry.slice(0, slash));
  }
  const dic = `${kept.filter((l) => l.trim()).length}\n${kept.join('\n')}`;
  // Règles d'affixe dont le résultat n'existe qu'en composition (« haus/hke » avec
  // « PFX k 0 0/coy » redonne « haus » marqué ONLYINCOMPOUND) : nspell ignore ces drapeaux
  // de continuation, on retire donc ces règles et on corrige le nombre de règles du groupe.
  const onlyInCompound = directive('ONLYINCOMPOUND');
  let affText = aff;
  if (onlyInCompound) {
    const affLines = aff.split('\n');
    const out = [];
    for (let i = 0; i < affLines.length; i++) {
      const header = /^(PFX|SFX)\s+(\S+)\s+([YN])\s+(\d+)\s*$/.exec(affLines[i] ?? '');
      if (!header) {
        out.push(affLines[i]);
        continue;
      }
      const count = Number(header[4]);
      const rules = affLines.slice(i + 1, i + 1 + count).filter((rule) => {
        const add = rule.split(/\s+/)[3] ?? '';
        const slash = add.indexOf('/');
        return slash === -1 || !splitFlags(add.slice(slash + 1), type).includes(onlyInCompound);
      });
      dropped += count - rules.length;
      if (rules.length) out.push(`${header[1]} ${header[2]} ${header[3]} ${rules.length}`, ...rules);
      i += count;
    }
    affText = out.join('\n');
  }
  return { dictionary: { aff: Buffer.from(affText, 'utf8'), dic: Buffer.from(dic, 'utf8') }, stems, dropped };
}

async function compile(source) {
  const nspell = (await import('nspell')).default;
  const { dictionary, stems, dropped } = standaloneDictionary((await import(source.pkg)).default);
  if (dropped) console.log(`[dicts] ${source.id}: ${dropped} entrées non autonomes retirées (composés, mots interdits)`);
  const spell = nspell(dictionary);
  const forms = new Set();
  for (const raw of Object.keys(spell.data)) {
    const word = normalizeForm(raw);
    if (keep(word, source)) forms.add(word);
  }
  if (source.addStems) {
    for (const stem of stems) {
      const word = normalizeForm(stem.trim());
      if (keep(word, source)) forms.add(word);
    }
  }
  // Les majuscules initiales en double (début de phrase) sont gérées à l'exécution.
  for (const word of [...forms]) {
    const first = word.charAt(0);
    if (first !== first.toLowerCase()) {
      const lower = first.toLowerCase() + word.slice(1);
      if (forms.has(lower)) forms.delete(word);
    }
  }
  const sorted = [...forms].sort(); // tri par unités de code UTF-16 (identique à la recherche binaire)
  const lines = [];
  let previous = '';
  for (const word of sorted) {
    let p = 0;
    const max = Math.min(previous.length, word.length, PREFIX_MAX);
    while (p < max && previous.charCodeAt(p) === word.charCodeAt(p)) p++;
    lines.push(String.fromCharCode(48 + p) + word.slice(p));
    previous = word;
  }
  return { text: lines.join('\n'), count: sorted.length };
}

function copyLicense(source) {
  const dir = pkgDir(source.pkg);
  const licenseFile = ['license', 'LICENSE', 'license.md'].map((f) => path.join(dir, f)).find((f) => fs.existsSync(f));
  if (licenseFile) fs.copyFileSync(licenseFile, path.join(outDir, `LICENSE-${source.id}.txt`));
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const manifestPath = path.join(outDir, 'manifest.json');
  let manifest = { formatVersion: FORMAT_VERSION, dictionaries: {} };
  if (fs.existsSync(manifestPath)) {
    try {
      const previous = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      if (previous.formatVersion === FORMAT_VERSION) manifest = previous;
    } catch {
      /* manifeste illisible : on régénère tout */
    }
  }
  const only = process.argv.slice(2);
  for (const source of SOURCES) {
    if (only.length && !only.includes(source.id)) continue;
    if (upToDate(source)) {
      console.log(`[dicts] ${source.id} à jour`);
      continue;
    }
    const started = Date.now();
    const { text, count } = await compile(source);
    fs.writeFileSync(path.join(outDir, `${source.id}.txt`), text);
    copyLicense(source);
    const version = JSON.parse(fs.readFileSync(path.join(pkgDir(source.pkg), 'package.json'), 'utf8')).version;
    manifest.dictionaries[source.id] = { sourcePackage: source.pkg, sourceVersion: version, words: count, bytes: Buffer.byteLength(text) };
    console.log(`[dicts] ${source.id}: ${count} formes, ${(Buffer.byteLength(text) / 1e6).toFixed(2)} Mo, ${Date.now() - started} ms`);
  }
  manifest.formatVersion = FORMAT_VERSION;
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  copyLexicon();
}

/**
 * Lexique morphologique français (Grammalecte, MPL-2.0) : versionné dans lexicon/ (généré par
 * scripts/build-lexicon.mjs), copié ici pour que l'éditeur et l'extension le publient sous dicts/.
 */
function copyLexicon() {
  const lexiconDir = path.resolve(here, '..', 'lexicon');
  for (const file of ['fr-lexicon.txt', 'LICENSE-fr-lexicon.txt']) {
    const source = path.join(lexiconDir, file);
    if (fs.existsSync(source)) fs.copyFileSync(source, path.join(outDir, file));
    else console.warn(`[dicts] ${path.relative(path.resolve(here, '..'), source)} absent : lancez scripts/build-lexicon.mjs`);
  }
}

main().catch((error) => {
  console.error('[dicts] échec :', error);
  process.exit(1);
});
