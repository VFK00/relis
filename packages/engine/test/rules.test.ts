import { describe, expect, it } from 'vitest';
import { byRule, check, covered } from './helpers.ts';

interface Case {
  text: string;
  rule: string;
  covered: string;
  replacement?: string;
  language?: string;
  level?: 'default' | 'picky';
}

const POSITIVE: Case[] = [
  // Français - typographie
  { text: 'Vraiment? Oui.', rule: 'FRENCH_WHITESPACE', covered: '?', replacement: ' ?' },
  { text: 'Attention: danger.', rule: 'FRENCH_WHITESPACE', covered: ':', replacement: ' :' },
  { text: 'Il a dit «bonjour ».', rule: 'FRENCH_WHITESPACE', covered: '«', replacement: '« ' },
  { text: 'Vraiment ? Oui.', rule: 'FRENCH_WHITESPACE', covered: ' ', replacement: ' ', level: 'picky' },
  { text: 'Il pleut , hélas.', rule: 'COMMA_PARENTHESIS_WHITESPACE', covered: ' ,', replacement: ',' },
  { text: 'Il pleut,hélas.', rule: 'COMMA_PARENTHESIS_WHITESPACE', covered: ',', replacement: ', ' },
  { text: 'Il pleut  beaucoup.', rule: 'WHITESPACE_RULE', covered: '  ', replacement: ' ' },
  { text: 'Et puis... rien.', rule: 'ELLIPSIS', covered: '...', replacement: '…' },
  { text: 'Le 2ème jour.', rule: 'FR_ORDINAUX', covered: '2ème', replacement: '2e' },
  { text: 'Est-ce-que tu viens ?', rule: 'FR_TRAIT_UNION', covered: 'Est-ce-que', replacement: 'Est-ce que' },
  { text: 'Il fait beau,, non ?', rule: 'DOUBLE_PUNCTUATION', covered: ',,', replacement: ',' },
  { text: 'Une parenthèse (jamais fermée.', rule: 'UNPAIRED_BRACKETS', covered: '(' },
  // Français - grammaire
  { text: 'Le arbre est grand.', rule: 'FRENCH_ELISION', covered: 'Le arbre', replacement: "L'arbre" },
  { text: 'Je pense que il viendra.', rule: 'FRENCH_ELISION', covered: 'que il', replacement: "qu'il" },
  { text: 'Je aime le hibou et la histoire.', rule: 'FRENCH_ELISION', covered: 'Je aime', replacement: "J'aime" },
  { text: 'Je vois les maison du village.', rule: 'ACCORD_NOMBRE', covered: 'maison', replacement: 'maisons' },
  { text: 'Des journal anciens.', rule: 'ACCORD_NOMBRE', covered: 'journal', replacement: 'journaux' },
  { text: 'Je suis aller au marché.', rule: 'FR_AUX_INFINITIF', covered: 'aller', replacement: 'allé' },
  { text: "Elle est tomber de vélo.", rule: 'FR_AUX_INFINITIF', covered: 'tomber', replacement: 'tombée' },
  { text: "J'ai manger une pomme.", rule: 'FR_AUX_INFINITIF', covered: 'manger', replacement: 'mangé' },
  { text: 'Ils on raison.', rule: 'FR_CONFUSION', covered: 'on', replacement: 'ont' },
  { text: 'Il à faim.', rule: 'FR_CONFUSION', covered: 'à', replacement: 'a' },
  { text: 'Sa va bien.', rule: 'FR_CONFUSION', covered: 'Sa', replacement: 'Ça' },
  { text: 'Quand à moi, je reste.', rule: 'FR_CONFUSION', covered: 'Quand', replacement: 'Quant' },
  { text: 'Il est parti a cause de la pluie.', rule: 'FR_CONFUSION', covered: 'a', replacement: 'à' },
  { text: 'Les fautes apparaissent au fur et a mesure.', rule: 'FR_CONFUSION', covered: 'a', replacement: 'à' },
  { text: "Je reste jusqu'a demain grâce a toi.", rule: 'FR_CONFUSION', covered: 'a', replacement: 'à' },
  { text: 'Le jour ou il est venu.', rule: 'FR_CONFUSION', covered: 'ou', replacement: 'où' },
  { text: 'Il faut pallier à ce problème.', rule: 'FR_CONFUSION', covered: 'pallier à', replacement: 'pallier' },
  { text: 'Je pense que que tu as raison.', rule: 'WORD_REPEAT_RULE', covered: 'que que', replacement: 'que' },
  { text: 'bonjour à tous.', rule: 'UPPERCASE_SENTENCE_START', covered: 'bonjour', replacement: 'Bonjour' },
  { text: 'Fin. ensuite on part.', rule: 'UPPERCASE_SENTENCE_START', covered: 'ensuite', replacement: 'Ensuite' },
  { text: 'Rendez-vous mardi ou Lundi prochain.', rule: 'FR_MAJUSCULE_JOURS_MOIS', covered: 'Lundi', replacement: 'lundi' },
  // Français - style
  { text: 'Il faut prévoir à l’avance.', rule: 'FR_PLEONASME', covered: 'prévoir à l’avance', replacement: 'prévoir' },
  { text: 'Nous montons en haut.', rule: 'FR_PLEONASME', covered: 'montons en haut', replacement: 'montons' },
  { text: 'Malgré que tu sois là.', rule: 'FR_REGISTRE', covered: 'Malgré que', replacement: 'Bien que' },
  { text: 'Le jardin est beau. Ce jardin fleurit au printemps.', rule: 'STYLE_REPEATED_WORD', covered: 'jardin' },
  // Anglais
  { text: 'This is a apple.', rule: 'EN_A_VS_AN', covered: 'a', replacement: 'an', language: 'en-US' },
  { text: 'It took an hour and an car.', rule: 'EN_A_VS_AN', covered: 'an', replacement: 'a', language: 'en-US' },
  { text: 'He said i am late.', rule: 'I_LOWERCASE', covered: 'i', replacement: 'I', language: 'en-US' },
  { text: 'You could of asked.', rule: 'EN_CONFUSION', covered: 'of', replacement: 'have', language: 'en-US' },
  { text: 'It is better then nothing.', rule: 'EN_CONFUSION', covered: 'then', replacement: 'than', language: 'en-US' },
  { text: 'See you on monday.', rule: 'EN_DAYS_MONTHS_CAPITAL', covered: 'monday', replacement: 'Monday', language: 'en-US' },
  { text: 'This is the end result.', rule: 'EN_REDUNDANCY', covered: 'end result', replacement: 'result', language: 'en-US' },
  { text: 'Hello !', rule: 'COMMA_PARENTHESIS_WHITESPACE', covered: ' !', replacement: '!', language: 'en-US' },
  { text: 'Bonjour ou va le monde ?', rule: 'FR_CONFUSION', covered: 'ou', replacement: 'où' },
  { text: 'Ou sont mes clés ?', rule: 'FR_CONFUSION', covered: 'Ou', replacement: 'Où' },
  { text: 'Ou est-il passé ?', rule: 'FR_CONFUSION', covered: 'Ou', replacement: 'Où' },
  { text: "D'ou viens-tu ?", rule: 'FR_CONFUSION', covered: 'ou', replacement: 'où' },
  { text: 'Bonjour où va le monde ?', rule: 'FR_VIRGULE_SALUTATION', covered: 'Bonjour', replacement: 'Bonjour,' },
  { text: 'Salut Marie, tu viens ?', rule: 'FR_VIRGULE_SALUTATION', covered: 'Salut', replacement: 'Salut,' },
  // Français - second lot (accord, négation, infinitif, homophones, locutions, typographie)
  { text: "Tu peut venir.", rule: 'FR_ACCORD_SUJET_VERBE', covered: "peut", replacement: "peux" },
  { text: "Il viens demain.", rule: 'FR_ACCORD_SUJET_VERBE', covered: "viens", replacement: "vient" },
  { text: "Ils mange tard.", rule: 'FR_ACCORD_SUJET_VERBE', covered: "mange", replacement: "mangent" },
  { text: "Tu mange quoi ?", rule: 'FR_ACCORD_SUJET_VERBE', covered: "mange", replacement: "manges" },
  { text: "Il manges trop.", rule: 'FR_ACCORD_SUJET_VERBE', covered: "manges", replacement: "mange" },
  { text: "Elles est là.", rule: 'FR_ACCORD_SUJET_VERBE', covered: "est", replacement: "sont" },
  { text: "J'attend le bus.", rule: 'FR_ACCORD_SUJET_VERBE', covered: "attend", replacement: "attends" },
  { text: "Je le fait.", rule: 'FR_ACCORD_SUJET_VERBE', covered: "fait", replacement: "fais" },
  { text: "Je sais pas.", rule: 'FR_NEGATION_NE', covered: "sais", replacement: "ne sais" },
  { text: "On a rien vu.", rule: 'FR_NEGATION_NE', covered: "a", replacement: "n'a" },
  { text: "C'est pas grave.", rule: 'FR_NEGATION_NE', covered: "C'est", replacement: "Ce n'est" },
  { text: "Il y a pas de souci.", rule: 'FR_NEGATION_NE', covered: "y", replacement: "n'y" },
  { text: "Il faut mangé.", rule: 'FR_INFINITIF', covered: "mangé", replacement: "manger" },
  { text: "Je vais allez au marché.", rule: 'FR_INFINITIF', covered: "allez", replacement: "aller" },
  { text: "Vous pouvez nous contactez.", rule: 'FR_INFINITIF', covered: "contactez", replacement: "contacter" },
  { text: "Il commence à mangé.", rule: 'FR_INFINITIF', covered: "mangé", replacement: "manger" },
  { text: "Il y à du monde.", rule: 'FR_CONFUSION', covered: "à", replacement: "a" },
  { text: "Il ce lève tôt.", rule: 'FR_CONFUSION', covered: "ce", replacement: "se" },
  { text: "Fais se que tu veux.", rule: 'FR_CONFUSION', covered: "se", replacement: "ce" },
  { text: "Il c'est trompé.", rule: 'FR_CONFUSION', covered: "c'", replacement: "s'" },
  { text: "Elle et partie.", rule: 'FR_CONFUSION', covered: "et", replacement: "est" },
  { text: "Ils son partis.", rule: 'FR_CONFUSION', covered: "son", replacement: "sont" },
  { text: "À sont avis, non.", rule: 'FR_CONFUSION', covered: "sont", replacement: "son" },
  { text: "Ont va au cinéma.", rule: 'FR_CONFUSION', covered: "Ont", replacement: "On" },
  { text: "Un peut de sel.", rule: 'FR_CONFUSION', covered: "peut", replacement: "peu" },
  { text: "Il est sensé venir.", rule: 'FR_CONFUSION', covered: "sensé", replacement: "censé" },
  { text: "Je veux voire ça.", rule: 'FR_CONFUSION', covered: "voire", replacement: "voir" },
  { text: "Quant il viendra, on verra.", rule: 'FR_CONFUSION', covered: "Quant", replacement: "Quand" },
  { text: "Je suis sur que oui.", rule: 'FR_CONFUSION', covered: "sur", replacement: "sûr" },
  { text: "Bien sur !", rule: 'FR_CONFUSION', covered: "sur", replacement: "sûr" },
  { text: "C'est le notre.", rule: 'FR_CONFUSION', covered: "notre", replacement: "nôtre" },
  { text: "J'ai du partir.", rule: 'FR_CONFUSION', covered: "du", replacement: "dû" },
  { text: "Je suis près à partir.", rule: 'FR_CONFUSION', covered: "près", replacement: "prêt" },
  { text: "Je leurs ai dit.", rule: 'FR_CONFUSION', covered: "leurs", replacement: "leur" },
  { text: "Il ni a rien.", rule: 'FR_CONFUSION', covered: "ni", replacement: "n'y" },
  { text: "En faite, non.", rule: 'FR_CONFUSION', covered: "faite", replacement: "fait" },
  { text: "Temps pis.", rule: 'FR_LOCUTIONS', covered: "Temps pis", replacement: "Tant pis" },
  { text: "Je me rends conte.", rule: 'FR_LOCUTIONS', covered: "rends conte", replacement: "rends compte" },
  { text: "Au cour de la réunion.", rule: 'FR_LOCUTIONS', covered: "Au cour de", replacement: "Au cours de" },
  { text: "Hors, il pleuvait.", rule: 'FR_LOCUTIONS', covered: "Hors", replacement: "Or" },
  { text: "Voir ci dessous.", rule: 'FR_TYPOGRAPHIE', covered: "ci dessous", replacement: "ci-dessous" },
  { text: "Qu'est ce que c'est ?", rule: 'FR_TYPOGRAPHIE', covered: "Qu'est ce que", replacement: "Qu'est-ce que" },
  { text: "Est ce que tu viens ?", rule: 'FR_TYPOGRAPHIE', covered: "Est ce que", replacement: "Est-ce que" },
  { text: "J'ai pris rendez vous.", rule: 'FR_TYPOGRAPHIE', covered: "rendez vous", replacement: "rendez-vous" },
  { text: "Un rabais de 10% ici.", rule: 'FR_TYPOGRAPHIE', covered: "10%", replacement: "10\u00a0%" },
  { text: "Des pommes, etc...", rule: 'FR_TYPOGRAPHIE', covered: "etc...", replacement: "etc." },
  { text: "Je parle Anglais.", rule: 'FR_MAJUSCULE_LANGUES', covered: "Anglais", replacement: "anglais" },
  { text: "Ça fait du sens.", rule: 'FR_ANGLICISMES', covered: "fait du sens", replacement: "a du sens" },
  { text: "Je suis en charge du projet.", rule: 'FR_ANGLICISMES', covered: "en charge du", replacement: "chargé du" },
  { text: "Il faut reporter à plus tard.", rule: 'FR_PLEONASME', covered: "reporter à plus tard", replacement: "reporter" },
  { text: 'Il est 14h30.', rule: 'FR_HEURES', covered: '14h30', replacement: '14\u00a0h\u00a030', level: 'picky' },
  // Espagnol / allemand
  { text: 'Como estas?', rule: 'ES_SIGNOS_APERTURA', covered: 'Como', replacement: '¿Como', language: 'es' },
  { text: 'Vamos a subir arriba.', rule: 'ES_REDUNDANCIA', covered: 'subir arriba', replacement: 'subir', language: 'es' },
  { text: 'Das habe ich bereits schon gesehen.', rule: 'DE_REDUNDANZ', covered: 'bereits schon', language: 'de-DE' },
  // Niveau exigeant
  { text: "Il a dit \"oui\" à l'instant.", rule: 'TYPOGRAPHIC_QUOTES', covered: '"oui"', replacement: '« oui »', level: 'picky' },
  { text: "C'est l'heure.", rule: 'TYPOGRAPHIC_APOSTROPHE', covered: "'", replacement: '’', level: 'picky' },
];

describe('règles (cas positifs)', () => {
  for (const c of POSITIVE) {
    it(`${c.rule} : ${c.text}`, async () => {
      const matches = byRule(await check(c.text, c.language ?? 'fr-FR', { level: c.level }), c.rule);
      const match = matches.find((m) => covered(c.text, m) === c.covered);
      expect(match, `aucune alerte ${c.rule} sur « ${c.covered} » (trouvé : ${matches.map((m) => covered(c.text, m)).join(', ')})`).toBeDefined();
      if (c.replacement !== undefined) expect(match!.replacements.map((r) => r.value)).toContain(c.replacement);
    });
  }
});

const NEGATIVE: Array<{ text: string; language?: string; rules?: string[] }> = [
  { text: 'Bonjour ! Comment allez-vous ? Très bien : merci.' },
  { text: 'Nous nous sommes vus. Vous vous trompez.' },
  { text: "Je les mange. Marie les trouve belles. On les aime." },
  { text: 'Le héros mange des haricots. La hache est lourde.' },
  { text: 'Il est 10:30 et le score est 3,5 sur 10. Voir http://exemple.org :)' },
  { text: "L'homme qu'il a vu hier est fier d'être premier." },
  { text: 'Elle est partie tôt. Ils sont arrivés hier.' },
  { text: "C'est-à-dire que nous partons au-delà du fleuve." },
  { text: 'Il faut les aider à manger les pommes.' },
  { text: 'Tu viens ou tu restes ? Thé ou café ? Tu le veux ou est-ce trop cher ?' },
  { text: 'Il part ou il reste. Ou alors il va ailleurs.' },
  { text: 'Bonjour à tous. Bonjour, Marie. Bonjour ou bonsoir ? Salut tout le monde ! Il m’a dit bonjour hier.', rules: ['FR_CONFUSION', 'FR_VIRGULE_SALUTATION'] },
  { text: "Lui et elle mangent. Ils le mangent. Il les mange. Elle-même viendra. Peut-il venir ?", rules: ['FR_ACCORD_SUJET_VERBE', 'FR_NEGATION_NE', 'FR_INFINITIF', 'FR_CONFUSION', 'FR_LOCUTIONS', 'FR_TYPOGRAPHIE', 'FR_MAJUSCULE_LANGUES', 'FR_ANGLICISMES'] },
  { text: "On a plus de temps. Il y a pas mal de monde. Il fait un pas. Pas à pas, il avance.", rules: ['FR_ACCORD_SUJET_VERBE', 'FR_NEGATION_NE', 'FR_INFINITIF', 'FR_CONFUSION', 'FR_LOCUTIONS', 'FR_TYPOGRAPHIE', 'FR_MAJUSCULE_LANGUES', 'FR_ANGLICISMES'] },
  { text: "Un parking pour employés. Le savoir accumulé. Pour chez moi, merci. La prise en charge des patients.", rules: ['FR_ACCORD_SUJET_VERBE', 'FR_NEGATION_NE', 'FR_INFINITIF', 'FR_CONFUSION', 'FR_LOCUTIONS', 'FR_TYPOGRAPHIE', 'FR_MAJUSCULE_LANGUES', 'FR_ANGLICISMES'] },
  { text: "Il est bien sur la photo. Bien sur la table, il y a un vase. C'est qui ce type ? Le problème est ce que tu dis.", rules: ['FR_ACCORD_SUJET_VERBE', 'FR_NEGATION_NE', 'FR_INFINITIF', 'FR_CONFUSION', 'FR_LOCUTIONS', 'FR_TYPOGRAPHIE', 'FR_MAJUSCULE_LANGUES', 'FR_ANGLICISMES'] },
  { text: "Un prêt de 1000 euros. Il a du pain et du sucre. Ça a du sens. Rendez-vous demain. Les Français aiment le pain.", rules: ['FR_ACCORD_SUJET_VERBE', 'FR_NEGATION_NE', 'FR_INFINITIF', 'FR_CONFUSION', 'FR_LOCUTIONS', 'FR_TYPOGRAPHIE', 'FR_MAJUSCULE_LANGUES', 'FR_ANGLICISMES'] },
  { text: "Il a fin juin pour finir. Elle a peu à peu compris. Je ne sais pas. Il n'y a rien. Ce n'est pas grave. Il se trouve que oui.", rules: ['FR_ACCORD_SUJET_VERBE', 'FR_NEGATION_NE', 'FR_INFINITIF', 'FR_CONFUSION', 'FR_LOCUTIONS', 'FR_TYPOGRAPHIE', 'FR_MAJUSCULE_LANGUES', 'FR_ANGLICISMES'] },
  { text: 'This is an hour, a university, an FBI agent and a UFO.', language: 'en-US' },
  { text: 'I had had enough. That that is true.', language: 'en-US' },
  { text: 'Ich weiß, dass die die Regeln kennen.', language: 'de-DE', rules: ['WORD_REPEAT_RULE'] },
];

describe('règles (absence de faux positifs)', () => {
  for (const c of NEGATIVE) {
    it(c.text, async () => {
      const matches = await check(c.text, c.language ?? 'fr-FR');
      const relevant = c.rules ? matches.filter((m) => c.rules!.includes(m.rule.id)) : matches;
      expect(relevant.map((m) => `${m.rule.id}: ${covered(c.text, m)}`)).toEqual([]);
    });
  }
});
