#!/usr/bin/env node
/**
 * Fige le corpus de texte propre de la CI (bench/corpus-ci/clean/*.txt.gz) à partir des corpus
 * locaux (bench/corpus/clean/, voir bench/README.md pour les obtenir). Échantillon déterministe :
 * une ligne sur k, pour environ TARGET mots par source. Seules des sources sous licence
 * permissive ou du domaine public sont retenues, avec leur mention dans bench/corpus-ci/README.md.
 */
import { gzipSync } from 'node:zlib';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const here = import.meta.dirname;
const from = path.resolve(here, '../corpus/clean');
const to = path.resolve(here, '../corpus-ci/clean');
const TARGET = 300_000;
const SOURCES = ['ud-french-gsd', 'an-reponses-ministerielles-l16', 'wikisource-xxe'];

for (const name of SOURCES) {
  const lines = readFileSync(path.join(from, `${name}.txt`), 'utf8').split('\n').filter((l) => l.trim());
  const words = lines.reduce((n, l) => n + l.split(/\s+/).length, 0);
  const step = Math.max(1, Math.round(words / TARGET));
  const kept = lines.filter((_, i) => i % step === 0);
  // mtime fixe : l'archive ne change pas si le texte ne change pas.
  const gz = gzipSync(Buffer.from(kept.join('\n') + '\n'), { level: 9 });
  gz.writeUInt32LE(0, 4);
  writeFileSync(path.join(to, `${name}.txt.gz`), gz);
  console.log(`${name} : ${kept.length} lignes (1 sur ${step}), ${(gz.length / 1024).toFixed(0)} Kio`);
}
