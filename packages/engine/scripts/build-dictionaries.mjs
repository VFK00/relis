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

const FORMAT_VERSION = 3;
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

async function compile(source) {
  const nspell = (await import('nspell')).default;
  const dictionary = (await import(source.pkg)).default;
  const spell = nspell(dictionary);
  const forms = new Set();
  for (const raw of Object.keys(spell.data)) {
    const word = normalizeForm(raw);
    if (keep(word, source)) forms.add(word);
  }
  if (source.addStems) {
    const lines = new TextDecoder().decode(dictionary.dic).split('\n');
    for (let i = 1; i < lines.length; i++) {
      const word = normalizeForm((lines[i] ?? '').split('/')[0]?.trim() ?? '');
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
}

main().catch((error) => {
  console.error('[dicts] échec :', error);
  process.exit(1);
});
