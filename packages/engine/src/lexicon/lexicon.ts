/**
 * Lexique morphologique français : forme → analyses (lemme, catégorie, genre, nombre, mode,
 * temps, personne). Données : lexique Grammalecte v7.7 (MPL-2.0, © Olivier R.), compilé par
 * scripts/build-lexicon.mjs dans lexicon/fr-lexicon.txt (format décrit dans ce script).
 *
 * Aucune dépendance Node : la classe se construit à partir du texte du fichier, dans l'API,
 * dans un Web Worker ou dans l'extension. En mémoire : les formes concaténées dans UNE chaîne
 * + offsets (comme PackedWordList), et un identifiant de motif (étiquette + règle de lemme)
 * par analyse. Les objets `Analysis` ne sont créés qu'à la demande.
 *
 * ── Correspondance des étiquettes Grammalecte ──
 * Une étiquette brute (champ `tag`) peut donner plusieurs analyses : produit cartésien des
 * catégories × formes verbales × personnes. Ex. « v1__tnq__a ipre spre 1sg 3sg » (porte) →
 * indicatif présent 1sg et 3sg + subjonctif présent 1sg et 3sg ; « nom adj fem pl » → nom + adjectif.
 *
 *   Catégories                      pos            subtype
 *   nom                             noun
 *   titr (seul : M., MM.)           noun           title        (ignoré s'il accompagne nom/adj)
 *   adj                             adjective                   (ignoré après ppas)
 *   npr / prn / patr                proper-noun    — / first-name / surname
 *   v0…  (être, avoir)              auxiliary
 *   v1…, v2…, v3…                   verb
 *   det / detpos / detdem           determiner     article / possessive / demonstrative
 *   detind / detneg                 determiner     indefinite / negative
 *   propersuj / properobj           pronoun        personal-subject / personal-object
 *   proadv (en, y) / prodem         pronoun        adverbial / demonstrative
 *   proind / prorel / proint        pronoun        indefinite / relative / interrogative
 *   proneg                          pronoun        negative
 *   prep                            preposition
 *   adv / negadv / advint           adverb         — / negative / interrogative
 *   cjco / cjsub / cj               conjunction    coordinating / subordinating / —
 *   interj                          interjection
 *   nb / nbro                       numeral        cardinal / roman
 *   pfx / sfx / ponc / sign / div   other          prefix / suffix / punctuation / symbol / —
 *   loc.X (loc.adv, loc.prep, loc.prepv, loc.cj, loc.cjsub, loc.nom, loc.adj, loc.interj,
 *   loc.patr)                       catégorie de X, locution: true (fragment de locution :
 *                                   « afin » dans « afin de », « quo » dans « statu quo »)
 *   err                             erroneous: true : forme fautive répertoriée pour être signalée
 *                                   (« qu », « jusqu » sans apostrophe, « t'il » pour « -t-il ») ;
 *                                   seule, l'étiquette donne pos other.
 *   Marqueurs ignorés : mg (mot grammatical), preverb (se place avant le verbe), prepv
 *   (préposition introduisant un infinitif).
 *
 *   Formes verbales                 mood           tense
 *   infi                            infinitive
 *   ppre / ppas                     participle     present / past
 *   ipre / iimp / ipsi / ifut       indicative     present / imperfect / simple-past / future
 *   spre / simp                     subjunctive    present / imperfect
 *   cond                            conditional    present
 *   impe                            imperative     present
 *
 *   Accords : mas/fem/epi → gender m/f/e (épicène) ; sg/pl/inv → number s/p/i (invariable).
 *   Personnes : 1sg…3pl (« 3pl! » = 3pl) → person + number ; 1pe/2pe/3pe (pronoms) → person.
 *   1isg / 1jsg : 1re personne du singulier en inversion (« puissé-je », « mangé-je ») →
 *   person 1, number s, inverted: true. Sur une étiquette de participe passé (« ppas … 1jsg »),
 *   cette analyse est l'indicatif présent ; elle s'ajoute à celle du participe.
 *   Le premier jeton verbal (« v1__tnq__a ») porte des drapeaux bruts (groupe, transitivité,
 *   pronominal, auxiliaire) : ils ne sont pas décodés ici, mais restent lisibles dans `tag`.
 *
 * Variantes : les graphies rectifiées de 1990 (connaitre, entraineur, préfèrera…) sont dans le
 * lexique, analyses marquées `variant: 'reform1990'`. Les graphies classiques n'ont pas de champ
 * `variant`. Les formes du sous-dictionnaire « toutes variantes » (code A) sont exclues.
 */

export type Pos =
  | 'noun'
  | 'proper-noun'
  | 'adjective'
  | 'verb'
  | 'auxiliary'
  | 'determiner'
  | 'pronoun'
  | 'preposition'
  | 'adverb'
  | 'conjunction'
  | 'interjection'
  | 'numeral'
  | 'other';

export type PosSubtype =
  | 'title'
  | 'first-name'
  | 'surname'
  | 'article'
  | 'possessive'
  | 'demonstrative'
  | 'indefinite'
  | 'negative'
  | 'personal-subject'
  | 'personal-object'
  | 'adverbial'
  | 'relative'
  | 'interrogative'
  | 'coordinating'
  | 'subordinating'
  | 'cardinal'
  | 'roman'
  | 'prefix'
  | 'suffix'
  | 'punctuation'
  | 'symbol';

export type Mood = 'indicative' | 'subjunctive' | 'conditional' | 'imperative' | 'infinitive' | 'participle';
export type Tense = 'present' | 'imperfect' | 'simple-past' | 'future' | 'past';

export interface Analysis {
  lemma: string;
  pos: Pos;
  subtype?: PosSubtype;
  /** m, f, ou e (épicène : les deux). */
  gender?: 'm' | 'f' | 'e';
  /** s, p, ou i (invariable). */
  number?: 's' | 'p' | 'i';
  mood?: Mood;
  tense?: Tense;
  person?: 1 | 2 | 3;
  /** Fragment d'une locution (« afin » de « afin de »). */
  locution?: true;
  /** Forme d'inversion de 1re personne (« puissé-je », « mangé-je »). */
  inverted?: true;
  /** Forme fautive que le lexique répertorie pour la signaler (« qu » sans apostrophe, « t'il »). */
  erroneous?: true;
  /** Indice de fréquence Grammalecte de l'analyse (0 : rarissime … 9 : très courant), si connu. */
  frequency?: number;
  /** Graphie rectifiée de 1990 (absente des dictionnaires classiques). */
  variant?: 'reform1990';
  /** Étiquette Grammalecte brute (« v1__tnq__a ipre spre 1sg 3sg »). */
  tag: string;
}

type Template = Omit<Analysis, 'lemma' | 'variant'>;

interface Category {
  pos: Pos;
  subtype?: PosSubtype;
  locution?: true;
}

const CATEGORIES: Record<string, Category> = {
  nom: { pos: 'noun' },
  adj: { pos: 'adjective' },
  npr: { pos: 'proper-noun' },
  prn: { pos: 'proper-noun', subtype: 'first-name' },
  patr: { pos: 'proper-noun', subtype: 'surname' },
  det: { pos: 'determiner', subtype: 'article' },
  detpos: { pos: 'determiner', subtype: 'possessive' },
  detdem: { pos: 'determiner', subtype: 'demonstrative' },
  detind: { pos: 'determiner', subtype: 'indefinite' },
  detneg: { pos: 'determiner', subtype: 'negative' },
  propersuj: { pos: 'pronoun', subtype: 'personal-subject' },
  properobj: { pos: 'pronoun', subtype: 'personal-object' },
  proadv: { pos: 'pronoun', subtype: 'adverbial' },
  prodem: { pos: 'pronoun', subtype: 'demonstrative' },
  proind: { pos: 'pronoun', subtype: 'indefinite' },
  prorel: { pos: 'pronoun', subtype: 'relative' },
  proint: { pos: 'pronoun', subtype: 'interrogative' },
  proneg: { pos: 'pronoun', subtype: 'negative' },
  prep: { pos: 'preposition' },
  adv: { pos: 'adverb' },
  negadv: { pos: 'adverb', subtype: 'negative' },
  advint: { pos: 'adverb', subtype: 'interrogative' },
  cjco: { pos: 'conjunction', subtype: 'coordinating' },
  cjsub: { pos: 'conjunction', subtype: 'subordinating' },
  cj: { pos: 'conjunction' },
  interj: { pos: 'interjection' },
  nb: { pos: 'numeral', subtype: 'cardinal' },
  nbro: { pos: 'numeral', subtype: 'roman' },
  pfx: { pos: 'other', subtype: 'prefix' },
  sfx: { pos: 'other', subtype: 'suffix' },
  ponc: { pos: 'other', subtype: 'punctuation' },
  sign: { pos: 'other', subtype: 'symbol' },
  div: { pos: 'other' },
};

const LOCUTIONS: Record<string, string> = {
  'loc.nom': 'nom',
  'loc.adj': 'adj',
  'loc.adv': 'adv',
  'loc.prep': 'prep',
  'loc.prepv': 'prep',
  'loc.cj': 'cj',
  'loc.cjsub': 'cjsub',
  'loc.interj': 'interj',
  'loc.patr': 'patr',
};

const VERB_FORMS: Record<string, { mood: Mood; tense?: Tense }> = {
  infi: { mood: 'infinitive' },
  ppre: { mood: 'participle', tense: 'present' },
  ppas: { mood: 'participle', tense: 'past' },
  ipre: { mood: 'indicative', tense: 'present' },
  iimp: { mood: 'indicative', tense: 'imperfect' },
  ipsi: { mood: 'indicative', tense: 'simple-past' },
  ifut: { mood: 'indicative', tense: 'future' },
  spre: { mood: 'subjunctive', tense: 'present' },
  simp: { mood: 'subjunctive', tense: 'imperfect' },
  cond: { mood: 'conditional', tense: 'present' },
  impe: { mood: 'imperative', tense: 'present' },
};

const GENDERS: Record<string, 'm' | 'f' | 'e'> = { mas: 'm', fem: 'f', epi: 'e' };
const NUMBERS: Record<string, 's' | 'p' | 'i'> = { sg: 's', pl: 'p', inv: 'i' };
const IGNORED = new Set(['mg', 'preverb', 'prepv']);
const VERB_FLAGS = /^v([0-3])[a-z_]{8}$/;

interface Person {
  person: 1 | 2 | 3;
  number?: 's' | 'p';
  inverted?: true;
}

function parsePerson(token: string): Person | undefined {
  const m = /^([123])(sg|pl|pl!|pe|isg|jsg)$/.exec(token);
  if (!m) return undefined;
  const person = Number(m[1]) as 1 | 2 | 3;
  const kind = m[2]!;
  if (kind === 'pe') return { person };
  if (kind === 'isg' || kind === 'jsg') return { person, number: 's', inverted: true };
  return { person, number: kind === 'sg' ? 's' : 'p' };
}

/**
 * Traduit une étiquette Grammalecte en gabarits d'analyse (sans lemme). `unknown` liste les
 * jetons non reconnus (vide pour toutes les étiquettes du fichier, vérifié par les tests).
 */
export function parseGrammalecteTag(tag: string): { templates: Template[]; unknown: string[] } {
  const categories: Category[] = [];
  const forms: { mood: Mood; tense?: Tense }[] = [];
  const persons: Person[] = [];
  const unknown: string[] = [];
  let gender: 'm' | 'f' | 'e' | undefined;
  let number: 's' | 'p' | 'i' | undefined;
  let verbPos: Pos | undefined;
  let title = false;
  let erroneous = false;
  for (const token of tag.split(' ')) {
    if (!token || IGNORED.has(token)) continue;
    if (token === 'err') {
      erroneous = true;
      continue;
    }
    const verb = VERB_FLAGS.exec(token);
    if (verb) verbPos = verb[1] === '0' ? 'auxiliary' : 'verb';
    else if (token === 'titr') title = true;
    else if (CATEGORIES[token]) categories.push(CATEGORIES[token]);
    else if (LOCUTIONS[token]) categories.push({ ...CATEGORIES[LOCUTIONS[token]]!, locution: true });
    else if (VERB_FORMS[token]) forms.push(VERB_FORMS[token]);
    else if (GENDERS[token]) gender = GENDERS[token];
    else if (NUMBERS[token]) number = NUMBERS[token];
    else {
      const person = parsePerson(token);
      if (person) persons.push(person);
      else unknown.push(token);
    }
  }
  const agreement = (t: Template, g = gender, n = number): Template => {
    if (g) t.gender = g;
    if (n) t.number = n;
    return t;
  };
  const templates: Template[] = [];
  if (verbPos) {
    // « adj » après ppas signale seulement l'emploi adjectival du participe.
    for (const form of forms) {
      if (form.mood === 'infinitive' || form.mood === 'participle') {
        templates.push(agreement({ pos: verbPos, ...form, tag }));
        if (form.tense === 'past') {
          for (const p of persons) {
            if (p.inverted) templates.push({ pos: verbPos, mood: 'indicative', tense: 'present', person: p.person, number: 's', inverted: true, tag });
          }
        }
        continue;
      }
      for (const p of persons.length ? persons : [undefined]) {
        const t: Template = { pos: verbPos, ...form, tag };
        if (p) {
          t.person = p.person;
          if (p.number) t.number = p.number;
          if (p.inverted) t.inverted = true;
        }
        templates.push(t);
      }
    }
    return { templates, unknown };
  }
  if (!categories.length && title) categories.push({ pos: 'noun', subtype: 'title' });
  if (!categories.length && erroneous) categories.push({ pos: 'other' });
  for (const category of categories) {
    for (const p of persons.length ? persons : [undefined]) {
      const t = agreement({ ...category, tag });
      if (p) {
        t.person = p.person;
        if (p.number && !t.number) t.number = p.number;
      }
      templates.push(t);
    }
  }
  if (erroneous) for (const t of templates) t.erroneous = true;
  return { templates, unknown };
}

const ALPHABET = 94;
const PREFIX_MIN = 48;

export class Lexicon {
  private constructor(
    private readonly forms: string,
    private readonly formOffsets: Uint32Array,
    private readonly analysisStart: Uint32Array,
    private readonly analysisPattern: Uint16Array | Uint32Array,
    private readonly patternTag: Uint16Array,
    private readonly patternDrop: Uint8Array,
    private readonly patternAppend: string[],
    private readonly patternReform: Uint8Array,
    /** Indice de fréquence par analyse (255 : inconnu, lexique au format 1). */
    private readonly analysisFrequency: Uint8Array,
    private readonly templates: Template[][],
    /** Étiquettes Grammalecte brutes, dans l'ordre du fichier. */
    readonly tags: readonly string[],
  ) {}

  /** Nombre de formes distinctes. */
  get size(): number {
    return this.formOffsets.length - 1;
  }

  /** Nombre d'analyses brutes (couples lemme + étiquette, avant expansion des étiquettes). */
  get entryCount(): number {
    return this.analysisPattern.length;
  }

  /** Décode le texte de lexicon/fr-lexicon.txt. */
  static fromSource(source: string): Lexicon {
    const length = source.length;
    let position = 0;
    let header: string | undefined;
    while (position < length) {
      let end = source.indexOf('\n', position);
      if (end === -1) end = length;
      const line = source.slice(position, end);
      position = end + 1;
      if (line.startsWith('%')) {
        header = line;
        break;
      }
      if (line && !line.startsWith('#')) throw new Error('Lexique : en-tête « %relis-lexicon » attendu');
    }
    const fields = header?.split(' ') ?? [];
    if (fields[0] !== '%relis-lexicon' || (fields[1] !== '1' && fields[1] !== '2')) throw new Error(`Lexique : format non pris en charge (${header ?? 'aucun en-tête'})`);
    const [tagCount, patternCount, formCount, k1, k2] = fields.slice(2).map(Number) as [number, number, number, number, number];

    const nextLine = (): string => {
      let end = source.indexOf('\n', position);
      if (end === -1) end = length;
      const line = source.slice(position, end);
      position = end + 1;
      return line;
    };

    const tags: string[] = [];
    const templates: Template[][] = [];
    for (let i = 0; i < tagCount; i++) {
      const tag = detach(nextLine());
      tags.push(tag);
      templates.push(parseGrammalecteTag(tag).templates);
    }

    const patternTag = new Uint16Array(patternCount);
    const patternDrop = new Uint8Array(patternCount);
    const patternReform = new Uint8Array(patternCount);
    const patternAppend: string[] = new Array(patternCount);
    for (let i = 0; i < patternCount; i++) {
      const parts = nextLine().split('\t');
      patternTag[i] = Number(parts[0]);
      patternDrop[i] = Number(parts[1]);
      patternAppend[i] = detach(parts[2] ?? '');
      patternReform[i] = parts[3] === 'r' ? 1 : 0;
    }

    const words: string[] = new Array(formCount);
    const formOffsets = new Uint32Array(formCount + 1);
    const analysisStart = new Uint32Array(formCount + 1);
    let codes = patternCount <= 0x10000 ? new Uint16Array(formCount * 2) : new Uint32Array(formCount * 2);
    let codeCount = 0;
    let freqs = new Uint8Array(formCount * 2).fill(255);
    let previous = '';
    let offset = 0;
    const twoLimit = k1 + k2;
    for (let n = 0; n < formCount; n++) {
      let end = source.indexOf('\n', position);
      if (end === -1) end = length;
      const tab = source.indexOf('\t', position);
      if (tab === -1 || tab > end) throw new Error(`Lexique : ligne de forme invalide (${n})`);
      const word = previous.slice(0, source.charCodeAt(position) - PREFIX_MIN) + source.slice(position + 1, tab);
      words[n] = word;
      formOffsets[n] = offset;
      offset += word.length;
      analysisStart[n] = codeCount;
      const first = codeCount;
      let codesEnd = source.indexOf('\t', tab + 1);
      if (codesEnd === -1 || codesEnd > end) codesEnd = end;
      for (let i = tab + 1; i < codesEnd; ) {
        const c = source.charCodeAt(i++) - 33;
        let id: number;
        if (c < k1) id = c;
        else if (c < twoLimit) id = k1 + (c - k1) * ALPHABET + (source.charCodeAt(i++) - 33);
        else {
          id = k1 + k2 * ALPHABET + (c - twoLimit) * ALPHABET * ALPHABET + (source.charCodeAt(i) - 33) * ALPHABET + (source.charCodeAt(i + 1) - 33);
          i += 2;
        }
        if (codeCount === codes.length) {
          const grown = new (codes.constructor as Uint16ArrayConstructor)(codes.length * 2);
          grown.set(codes);
          codes = grown;
        }
        codes[codeCount++] = id;
      }
      if (freqs.length < codes.length) {
        const grown = new Uint8Array(codes.length).fill(255);
        grown.set(freqs);
        freqs = grown;
      }
      for (let i = codesEnd + 1, k = first; i < end && k < codeCount; i++, k++) freqs[k] = source.charCodeAt(i) - 48;
      previous = word;
      position = end + 1;
    }
    formOffsets[formCount] = offset;
    analysisStart[formCount] = codeCount;
    return new Lexicon(
      words.join(''),
      formOffsets,
      analysisStart,
      codes.slice(0, codeCount),
      patternTag,
      patternDrop,
      patternAppend,
      patternReform,
      freqs.slice(0, codeCount),
      templates,
      tags,
    );
  }

  private compareAt(index: number, word: string): number {
    const start = this.formOffsets[index]!;
    const entryLength = this.formOffsets[index + 1]! - start;
    const n = Math.min(entryLength, word.length);
    for (let i = 0; i < n; i++) {
      const diff = this.forms.charCodeAt(start + i) - word.charCodeAt(i);
      if (diff !== 0) return diff;
    }
    return entryLength - word.length;
  }

  private indexOf(word: string): number {
    if (!word) return -1;
    let low = 0;
    let high = this.size - 1;
    while (low <= high) {
      const mid = (low + high) >>> 1;
      const cmp = this.compareAt(mid, word);
      if (cmp === 0) return mid;
      if (cmp < 0) low = mid + 1;
      else high = mid - 1;
    }
    return -1;
  }

  /** Formes à essayer : la forme normalisée, puis ses variantes en minuscules si elle commence par une majuscule. */
  private candidates(form: string): string[] {
    const exact = normalizeForm(form);
    const first = exact.charAt(0);
    if (!first || first === first.toLowerCase()) return [exact];
    const out = [exact];
    const lower = exact.toLowerCase();
    if (lower !== exact) out.push(lower);
    const initial = first.toLowerCase() + exact.slice(1);
    if (initial !== exact && initial !== lower) out.push(initial);
    return out;
  }

  private analysesAt(index: number, form: string, out: Analysis[]): void {
    for (let a = this.analysisStart[index]!; a < this.analysisStart[index + 1]!; a++) {
      const pattern = this.analysisPattern[a]!;
      const lemma = form.slice(0, form.length - this.patternDrop[pattern]!) + this.patternAppend[pattern]!;
      const reform = this.patternReform[pattern] === 1;
      const frequency = this.analysisFrequency[a]!;
      for (const template of this.templates[this.patternTag[pattern]!]!) {
        const analysis: Analysis = { lemma, ...template };
        if (reform) analysis.variant = 'reform1990';
        if (frequency !== 255) analysis.frequency = frequency;
        out.push(analysis);
      }
    }
  }

  /**
   * Analyses de `form` : recherche exacte (apostrophe typographique ’ ramenée à '), puis, si la
   * forme commence par une majuscule, en minuscules (« Porte » → porte ; « Paris » garde aussi
   * ses analyses de nom propre). Tableau vide si la forme est inconnue.
   */
  analyses(form: string): Analysis[] {
    const out: Analysis[] = [];
    for (const candidate of this.candidates(form)) {
      const index = this.indexOf(candidate);
      if (index !== -1) this.analysesAt(index, candidate, out);
    }
    return out;
  }

  /** Vrai si `form` (ou sa variante en minuscules, voir `analyses`) est dans le lexique. */
  has(form: string): boolean {
    return this.candidates(form).some((candidate) => this.indexOf(candidate) !== -1);
  }

  /**
   * Vrai si la forme n'existe QUE dans l'orthographe rectifiée de 1990 (« connaitre »,
   * « entraineur ») ; faux pour une forme classique, commune aux deux (« évènement »), ou inconnue.
   */
  isReformedSpelling(form: string): boolean {
    let found = false;
    for (const candidate of this.candidates(form)) {
      const index = this.indexOf(candidate);
      if (index === -1) continue;
      for (let a = this.analysisStart[index]!; a < this.analysisStart[index + 1]!; a++) {
        if (this.patternReform[this.analysisPattern[a]!] !== 1) return false;
        found = true;
      }
    }
    return found;
  }
}

/**
 * Copie une sous-chaîne : V8 représente les extraits de 13 caractères ou plus comme des
 * « sliced strings » qui gardent en vie la chaîne source entière (le fichier, ≈ 7 Mo).
 */
function detach(s: string): string {
  return s.length < 13 ? s : (JSON.parse(JSON.stringify(s)) as string);
}

function normalizeForm(form: string): string {
  const normalized = /[^\x00-\x7f]/.test(form) ? form.normalize('NFC') : form;
  return normalized.includes('’') || normalized.includes('ʼ') ? normalized.replace(/[’ʼ]/g, "'") : normalized;
}
