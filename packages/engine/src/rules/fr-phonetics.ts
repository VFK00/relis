/** Début de mot vocalique (élision « l'arbre », « n'habite ») ou non (h aspiré, « onze », « yaourt »). */

/** Mots commençant par un h aspiré (pas d'élision) - formes courantes. */
export const H_ASPIRE = new Set(
  (
    'hache haches hacher haché haie haies haillon haillons haine haïr hais hait haïssent hall halle halles halte haltes hamac hamacs hameau hameaux ' +
    'hamster hamsters hanche hanches handball handicap handicaps handicapé handicapée handicapés hangar hangars hanter hanté hantise harcèlement ' +
    'harceler hardi hardie hardiesse hareng harengs haricot haricots harnais harpe harpes harpon hasard hasards hâte hâter hausse hausses ' +
    'hausser haut haute hautes hauts hauteur hauteurs havre hennir hérisson hérissons hernie héron héros hêtre hêtres heurt heurter heurts ' +
    'hibou hiboux hic hiérarchie hiérarchies hippie hippies hisser hobby hobbies hocher hockey hollandais hollandaise homard homards honte ' +
    'honteux honteuse hoquet horde hors hotte houle housse houx hublot huée huer huit huitième huitièmes hurlement hurler hutte hyène'
  ).split(' '),
);
const NO_ELISION = new Set(['onze', 'onzième', 'oui', 'ouistiti', 'ouate', 'uhlan', 'ululement', 'yacht', 'yaourt', 'yoga', 'yeux']);

export function startsWithVowelSound(word: string): boolean {
  const w = word.toLowerCase().replace(/’/g, "'");
  if (w === 'y') return true;
  if (NO_ELISION.has(w)) return false;
  if (/^h/.test(w)) return !H_ASPIRE.has(w);
  return /^[aeiouàâäéèêëîïôöùûüœæ]/.test(w);
}

