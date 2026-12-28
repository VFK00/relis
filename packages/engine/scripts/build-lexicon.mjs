#!/usr/bin/env node
/**
 * Compile le lexique morphologique Grammalecte v7.7 (MPL-2.0) en un fichier compact
 * versionné : packages/engine/lexicon/fr-lexicon.txt, lu par `Lexicon.fromSource()`
 * (src/lexicon/lexicon.ts).
 *
 * Usage :
 *   node packages/engine/scripts/build-lexicon.mjs                 # télécharge (cache) puis compile
 *   node packages/engine/scripts/build-lexicon.mjs --zip <fichier>  # part d'un zip local
 *
 * Le zip est une donnée non fiable : on vérifie son empreinte SHA-256 (épinglée ci-dessous),
 * on le décompresse EN MÉMOIRE (lecture du répertoire central + inflateRaw de zlib, une seule
 * entrée, celle du lexique) et on vérifie aussi l'empreinte du TSV extrait. Rien n'est exécuté.
 * Cache : node_modules/.cache/relis-lexicon/ (ignoré par git).
 *
 * Filtre (colonne « Sous-dictionnaire », codes séparés par « / ») :
 *   - lignes contenant le code A (« toutes variantes » : graphies rares, vieillies, familières
 *     ou régionales absentes des dictionnaires classique et réformé) : exclues ;
 *   - lignes contenant le code R (graphies rectifiées de 1990 : connaitre, entraineur,
 *     préfèrera…) : gardées, analyses marquées « réforme 1990 » ;
 *   - le reste (*, M, C, X) : orthographe classique.
 * Une même analyse (forme, lemme, étiquette) présente en classique et en réformé est classique.
 * Les formes contenant une espace (« Buenos Aires ») sont écartées : la recherche se fait mot à mot.
 *
 * ── Format de sortie (texte UTF-8, apostrophes typographiques remplacées par ') ──
 *   # …                                  en-tête de licence (lignes commençant par #)
 *   %relis-lexicon 1 <T> <P> <F> <K1> <K2>
 *   T lignes   : étiquettes Grammalecte brutes (« nom fem sg », « v1__tnq__a ipre spre 1sg 3sg »…)
 *   P lignes   : motifs « <id étiquette>\t<n>\t<ajout>[\tr] » : le lemme s'obtient en retirant
 *                n caractères à la fin de la forme puis en ajoutant <ajout> ; « r » = graphie
 *                rectifiée de 1990. Motifs triés par fréquence décroissante.
 *   F lignes   : formes triées (unités de code UTF-16), front-codées comme les dictionnaires :
 *                chr(48 + préfixe commun avec la forme précédente, plafonné à 60) + suffixe,
 *                puis une tabulation et la suite des codes de motifs (un par analyse), puis
 *                (format 2) une tabulation et l'indice de fréquence Grammalecte de chaque analyse
 *                (un chiffre 0-9, même ordre que les codes ; colonne « Indice de fréquence »).
 * Code d'un motif (entier i, alphabet de 94 caractères ASCII de « ! » à « ~ », c(k) = chr(33+k)) :
 *   i < K1                       → c(i)
 *   i < K1 + K2·94               → c(K1 + q) c(r)        avec (q, r) = divmod(i − K1, 94)
 *   sinon                        → c(K1 + K2 + q) c(r1) c(r2)
 * Les codes se suivent sans séparateur (code préfixe), K1 et K2 sont choisis pour minimiser la taille.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const SOURCE_URL = 'https://www.grammalecte.net/dic/lexique-grammalecte-fr-v7.7.zip';
const ZIP_SHA256 = 'bdccf2065e252010253171000a38de84581407896b6bc60aca7d4d69dab7e4d2';
const TSV_NAME = 'lexique-grammalecte-fr-v7.7.txt';
const TSV_SHA256 = 'dc1fa3740e6353bccdcb435ea8f1c8a65287726026abd53dd232d5d494548eff';
const FORMAT_VERSION = 2;
const PREFIX_MAX = 60;
const ALPHABET = 94;

const here = path.dirname(fileURLToPath(import.meta.url));
const engineDir = path.resolve(here, '..');
const repoRoot = path.resolve(engineDir, '..', '..');
const cacheDir = path.join(repoRoot, 'node_modules', '.cache', 'relis-lexicon');
const outFile = path.join(engineDir, 'lexicon', 'fr-lexicon.txt');

/** Jetons d'étiquette connus (voir le tableau de correspondance dans src/lexicon/lexicon.ts). */
const KNOWN_TOKENS = new Set(
  (
    'nom adj npr prn patr titr adv negadv advint interj nb nbro prep prepv cjco cjsub cj det detpos detdem detind ' +
    'detneg propersuj properobj proadv prodem proind prorel proint proneg preverb mg err pfx sfx ponc sign div ' +
    'loc.nom loc.adj loc.adv loc.prep loc.prepv loc.cj loc.cjsub loc.interj loc.patr ' +
    'mas fem epi sg pl inv 1pe 2pe 3pe 1sg 2sg 3sg 1pl 2pl 3pl 3pl! 1isg 1jsg ' +
    'infi ppre ppas ipre iimp ipsi ifut spre simp cond impe'
  ).split(' '),
);
const VERB_FLAGS = /^v[0-3][a-z_]{8}$/;

const sha256 = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex');

async function loadZip() {
  const flag = process.argv.indexOf('--zip');
  let zipPath = flag !== -1 ? process.argv[flag + 1] : undefined;
  if (!zipPath) {
    zipPath = path.join(cacheDir, path.basename(new URL(SOURCE_URL).pathname));
    if (!fs.existsSync(zipPath) || sha256(fs.readFileSync(zipPath)) !== ZIP_SHA256) {
      console.log(`[lexicon] téléchargement de ${SOURCE_URL}`);
      const response = await fetch(SOURCE_URL);
      if (!response.ok) throw new Error(`HTTP ${response.status} pour ${SOURCE_URL}`);
      const buffer = Buffer.from(await response.arrayBuffer());
      const digest = sha256(buffer);
      if (digest !== ZIP_SHA256) throw new Error(`empreinte SHA-256 inattendue pour le zip : ${digest}`);
      fs.mkdirSync(cacheDir, { recursive: true });
      fs.writeFileSync(zipPath, buffer);
    }
  }
  const zip = fs.readFileSync(zipPath);
  const digest = sha256(zip);
  if (digest !== ZIP_SHA256) throw new Error(`empreinte SHA-256 inattendue pour ${zipPath} : ${digest}`);
  return zip;
}

/** Extrait une entrée d'un zip en mémoire (méthodes 0 et 8 seulement). */
function extractEntry(zip, name) {
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 65535); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1) throw new Error('zip : fin du répertoire central introuvable');
  const entries = zip.readUInt16LE(eocd + 10);
  let p = zip.readUInt32LE(eocd + 16);
  for (let n = 0; n < entries; n++) {
    if (zip.readUInt32LE(p) !== 0x02014b50) throw new Error('zip : répertoire central invalide');
    const method = zip.readUInt16LE(p + 10);
    const compressedSize = zip.readUInt32LE(p + 20);
    const size = zip.readUInt32LE(p + 24);
    const nameLength = zip.readUInt16LE(p + 28);
    const extraLength = zip.readUInt16LE(p + 30);
    const commentLength = zip.readUInt16LE(p + 32);
    const localOffset = zip.readUInt32LE(p + 42);
    const entryName = zip.toString('utf8', p + 46, p + 46 + nameLength);
    p += 46 + nameLength + extraLength + commentLength;
    if (entryName !== name) continue;
    if (zip.readUInt32LE(localOffset) !== 0x04034b50) throw new Error('zip : en-tête local invalide');
    const dataStart = localOffset + 30 + zip.readUInt16LE(localOffset + 26) + zip.readUInt16LE(localOffset + 28);
    const raw = zip.subarray(dataStart, dataStart + compressedSize);
    const data = method === 0 ? raw : method === 8 ? zlib.inflateRawSync(raw, { maxOutputLength: 200e6 }) : null;
    if (!data) throw new Error(`zip : méthode de compression ${method} non prise en charge`);
    if (data.length !== size) throw new Error('zip : taille décompressée inattendue');
    return data;
  }
  throw new Error(`zip : entrée ${name} absente`);
}

const normalize = (s) => s.normalize('NFC').replace(/[’ʼ]/g, "'");

function parse(tsv) {
  /** forme → Map(« lemme\tétiquette » → réformé ?) */
  const forms = new Map();
  /** « forme\tlemme\tétiquette » → indice de fréquence (0-9, le plus haut des lignes gardées). */
  const frequency = new Map();
  let frequencyColumn = -1;
  const stats = { lines: 0, excludedA: 0, reformLines: 0, spaces: 0 };
  let header = null;
  for (const line of tsv.split('\n')) {
    if (!line || line.startsWith('#')) continue;
    const cols = line.replace(/\r$/, '').split('\t');
    if (!header) {
      if (cols[0] !== 'id') continue; // texte libre (statistiques de corpus) avant l'en-tête
      header = cols;
      if (cols[2] !== 'Flexion' || cols[3] !== 'Lemme' || cols[4] !== 'Étiquettes' || cols[10] !== 'Sous-dictionnaire') {
        throw new Error(`en-tête TSV inattendu : ${cols.slice(0, 11).join(' | ')}`);
      }
      frequencyColumn = cols.indexOf('Indice de fréquence');
      if (frequencyColumn === -1) throw new Error('en-tête TSV : colonne « Indice de fréquence » absente');
      continue;
    }
    if (cols.length < 11) continue;
    stats.lines++;
    const codes = cols[10].split('/');
    if (codes.includes('A')) {
      stats.excludedA++;
      continue;
    }
    const reform = codes.includes('R');
    if (reform) stats.reformLines++;
    const form = normalize(cols[2]);
    const lemma = normalize(cols[3]);
    const tag = cols[4].trim().replace(/\s+/g, ' ');
    if (!form || /\s/.test(form) || /\s/.test(lemma)) {
      stats.spaces++;
      continue;
    }
    for (const token of tag.split(' ')) {
      if (!KNOWN_TOKENS.has(token) && !VERB_FLAGS.test(token)) throw new Error(`jeton d'étiquette inconnu « ${token} » (${form})`);
    }
    let analyses = forms.get(form);
    if (!analyses) forms.set(form, (analyses = new Map()));
    const key = `${lemma}\t${tag}`;
    analyses.set(key, analyses.has(key) ? analyses.get(key) && reform : reform);
    const index = Number(cols[frequencyColumn]);
    const fkey = `${form}\t${key}`;
    if (Number.isInteger(index) && index >= 0 && index <= 9) frequency.set(fkey, Math.max(frequency.get(fkey) ?? 0, index));
  }
  if (!header) throw new Error('en-tête TSV introuvable');
  return { forms, frequency, stats };
}

/** Choisit K1, K2 minimisant la somme des longueurs de code (fréquences triées décroissantes). */
function chooseCodeShape(frequencies) {
  const prefix = [0];
  for (const f of frequencies) prefix.push(prefix[prefix.length - 1] + f);
  const sum = (a, b) => prefix[Math.min(b, frequencies.length)] - prefix[Math.min(a, frequencies.length)];
  let best = null;
  for (let k1 = 1; k1 < ALPHABET; k1++) {
    for (let k2 = 1; k1 + k2 < ALPHABET; k2++) {
      const capacity = k1 + k2 * ALPHABET + (ALPHABET - k1 - k2) * ALPHABET * ALPHABET;
      if (capacity < frequencies.length) continue;
      const two = k1 + k2 * ALPHABET;
      const cost = sum(0, k1) + 2 * sum(k1, two) + 3 * sum(two, frequencies.length);
      if (!best || cost < best.cost) best = { k1, k2, cost };
    }
  }
  return best;
}

function encodeCode(i, k1, k2) {
  const c = (k) => String.fromCharCode(33 + k);
  if (i < k1) return c(i);
  i -= k1;
  if (i < k2 * ALPHABET) return c(k1 + Math.floor(i / ALPHABET)) + c(i % ALPHABET);
  i -= k2 * ALPHABET;
  const q = Math.floor(i / (ALPHABET * ALPHABET));
  const r = i % (ALPHABET * ALPHABET);
  return c(k1 + k2 + q) + c(Math.floor(r / ALPHABET)) + c(r % ALPHABET);
}

function build(forms, frequency) {
  const sortedForms = [...forms.keys()].sort();
  const tagCount = new Map();
  const patternCount = new Map();
  const rows = [];
  let analysisCount = 0;
  let reformAnalyses = 0;
  let reformOnlyForms = 0;
  for (const form of sortedForms) {
    const keys = [];
    const freqs = [];
    let allReform = true;
    for (const [key, reform] of forms.get(form)) {
      freqs.push(frequency.get(`${form}\t${key}`) ?? 0);
      const [lemma, tag] = key.split('\t');
      let p = 0;
      while (p < form.length && p < lemma.length && form.charCodeAt(p) === lemma.charCodeAt(p)) p++;
      const pattern = `${tag}\t${form.length - p}\t${lemma.slice(p)}${reform ? '\tr' : ''}`;
      keys.push(pattern);
      tagCount.set(tag, (tagCount.get(tag) ?? 0) + 1);
      patternCount.set(pattern, (patternCount.get(pattern) ?? 0) + 1);
      analysisCount++;
      if (reform) reformAnalyses++;
      else allReform = false;
    }
    if (allReform) reformOnlyForms++;
    rows.push([form, keys, freqs]);
  }
  const tags = [...tagCount].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([t]) => t);
  const tagId = new Map(tags.map((t, i) => [t, i]));
  const patterns = [...patternCount].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const patternId = new Map(patterns.map(([p], i) => [p, i]));
  const { k1, k2 } = chooseCodeShape(patterns.map(([, f]) => f));

  const out = [
    '# This Source Code Form is subject to the terms of the Mozilla Public',
    '# License, v. 2.0. If a copy of the MPL was not distributed with this',
    '# file, You can obtain one at https://mozilla.org/MPL/2.0/.',
    '#',
    '# Lexique Grammalecte v7.7, © Olivier R., MPL-2.0, https://grammalecte.net/',
    `# Source : ${SOURCE_URL} (SHA-256 ${ZIP_SHA256})`,
    '# Fichier dérivé : formes filtrées (classiques et rectifiées 1990, sans « toutes variantes »),',
    "# apostrophes ramenées à ', réencodées sans autre modification des données lexicales ;",
    '# régénérable par packages/engine/scripts/build-lexicon.mjs (format décrit dans ce script).',
    '# Licence complète : LICENSE-fr-lexicon.txt.',
    `%relis-lexicon ${FORMAT_VERSION} ${tags.length} ${patterns.length} ${rows.length} ${k1} ${k2}`,
    ...tags,
  ];
  for (const [pattern] of patterns) {
    const [tag, drop, append, reform] = pattern.split('\t');
    out.push(`${tagId.get(tag)}\t${drop}\t${append}${reform ? '\tr' : ''}`);
  }
  let previous = '';
  for (const [form, keys, freqs] of rows) {
    let p = 0;
    const max = Math.min(previous.length, form.length, PREFIX_MAX);
    while (p < max && previous.charCodeAt(p) === form.charCodeAt(p)) p++;
    const order = keys.map((k, j) => [patternId.get(k), freqs[j]]).sort((a, b) => a[0] - b[0]);
    const codes = order.map(([i]) => encodeCode(i, k1, k2)).join('');
    out.push(`${String.fromCharCode(48 + p)}${form.slice(p)}\t${codes}\t${order.map(([, f]) => f).join('')}`);
    previous = form;
  }
  return {
    text: out.join('\n') + '\n',
    info: { forms: rows.length, analysisCount, reformAnalyses, reformOnlyForms, tags: tags.length, patterns: patterns.length, k1, k2 },
  };
}

async function main() {
  const started = Date.now();
  const zip = await loadZip();
  const tsvBuffer = extractEntry(zip, TSV_NAME);
  const tsvDigest = sha256(tsvBuffer);
  if (tsvDigest !== TSV_SHA256) throw new Error(`empreinte SHA-256 inattendue pour ${TSV_NAME} : ${tsvDigest}`);
  const { forms, frequency, stats } = parse(tsvBuffer.toString('utf8'));
  const { text, info } = build(forms, frequency);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, text);
  const bytes = Buffer.byteLength(text);
  const gzip = zlib.gzipSync(text, { level: 9 }).length;
  console.log(
    `[lexicon] ${stats.lines} lignes source, ${stats.excludedA} exclues (code A), ${stats.spaces} à espace écartées, ` +
      `${stats.reformLines} lignes réforme 1990 gardées`,
  );
  console.log(
    `[lexicon] ${info.forms} formes (${info.reformOnlyForms} seulement en graphie rectifiée), ${info.analysisCount} analyses ` +
      `(${info.reformAnalyses} rectifiées), ${info.tags} étiquettes, ${info.patterns} motifs, K1=${info.k1} K2=${info.k2}`,
  );
  console.log(
    `[lexicon] ${path.relative(repoRoot, outFile)} : ${(bytes / 1e6).toFixed(2)} Mo, gzip ${(gzip / 1e6).toFixed(2)} Mo, ${Date.now() - started} ms`,
  );
}

main().catch((error) => {
  console.error('[lexicon] échec :', error);
  process.exit(1);
});
