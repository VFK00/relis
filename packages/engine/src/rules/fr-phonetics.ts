/** Début de mot vocalique (élision « l'arbre », « n'habite ») ou non (h aspiré, « onze », « yaourt »). */

/** Mots commençant par un h aspiré (pas d'élision) - formes courantes. */
export const H_ASPIRE = new Set(
  (
    'hache haches hacher haché haie haies haillon haillons haine haïr hais hait haïssent hall halle halles halte haltes hamac hamacs hameau hameaux ' +
    'hamster hamsters hanche hanches handball handicap handicaps handicapé handicapée handicapés hangar hangars hanter hanté hantise harcèlement ' +
    'harceler hardi hardie hardiesse hareng harengs haricot haricots harnais harpe harpes harpon hasard hasards hâte hâter hausse hausses ' +
    'hausser haut haute hautes hauts hauteur hauteurs havre hennir hérisson hérissons hernie héron héros hêtre hêtres heurt heurter heurts ' +
    'hibou hiboux hic hiérarchie hiérarchies hippie hippies hisser hobby hobbies hocher hockey hollandais hollandaise homard homards honte ' +
    'honteux honteuse hoquet horde hors hotte houle housse houx hublot huée huer huit huitième huitièmes hurlement hurler hutte hyène ' +
    'hongrois hongroise hongroises hiérarchique hiérarchiques hiérarchiser hiérarchisation hall halls handicaper hasarder hasardeux hasardeuse ' +
    'harceleur harceleuse hautain hautaine hautbois haute-fidélité hennissement hérisser hold-up hollande hongre hurleur hussard hussards uhlans ' +
    'houille hampe hêtraie halage hâle holà hacker hackers hacking hakama hammam halètement haleter hâblerie hideux hideuse hideuses horst ' +
    'hâler hâlé hâlée homing hot hot-dog heavy haranguer harangue hit hits hall-of-fame hamburger hamburgers handballeur harde hardiment haschich hausse-col'
  ).split(' '),
);
const NO_ELISION = new Set(['onze', 'onzième', 'oui', 'ouistiti', 'ouate', 'uhlan', 'uhlans', 'ululement', 'yacht', 'yaourt', 'yoga', 'yeux']);

/** Terminaisons retirées pour retrouver la forme de base (« heurte » → « heurter », « hautes » → « haut »). */
const ENDINGS = ['antes', 'ants', 'ante', 'ant', 'èrent', 'eront', 'erait', 'aient', 'era', 'ent', 'ons', 'ais', 'ait', 'ées', 'ée', 'és', 'ez', 'es', 'ai', 'é', 'e', 's', 'a'];

function hAspire(word: string): boolean {
  // Mot composé : seul le premier élément compte (« haut-niveau », « hors-jeu »).
  const w = word.split('-')[0]!;
  if (H_ASPIRE.has(w)) return true;
  for (const ending of ENDINGS) {
    if (w.length <= ending.length + 2 || !w.endsWith(ending)) continue;
    const base = w.slice(0, -ending.length);
    // « harcèlent » → « harceler » : l'accent grave du radical disparaît à l'infinitif.
    const plain = base.replace(/è(?=[^aeiouéèêy]+$)/, 'e');
    if (H_ASPIRE.has(base) || H_ASPIRE.has(base + 'er') || H_ASPIRE.has(base + 'e') || H_ASPIRE.has(plain + 'er')) return true;
  }
  return false;
}

export function startsWithVowelSound(word: string): boolean {
  const w = word.toLowerCase().replace(/’/g, "'");
  if (w === 'y') return true;
  if (NO_ELISION.has(w)) return false;
  if (/^h/.test(w)) return !hAspire(w);
  return /^[aeiouàâäéèêëîïôöùûüœæ]/.test(w);
}

