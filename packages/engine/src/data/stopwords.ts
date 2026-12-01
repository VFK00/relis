import type { BaseLanguage } from '../languages.ts';

/** Mots-outils fréquents : détection de langue et règle de répétitions (ignorés). */
export const STOPWORDS: Record<BaseLanguage, readonly string[]> = {
  fr: [
    'le', 'la', 'les', 'de', 'des', 'du', 'un', 'une', 'et', 'est', 'en', 'que', 'qui', 'dans', 'pour', 'pas', 'sur', 'au', 'aux', 'avec',
    'ce', 'cette', 'ces', 'il', 'elle', 'ils', 'elles', 'nous', 'vous', 'je', 'tu', 'on', 'mais', 'ou', 'où', 'donc', 'car', 'ne', 'plus',
    'par', 'sont', 'été', 'être', 'avoir', 'fait', 'comme', 'tout', 'tous', 'toute', 'toutes', 'leur', 'leurs', 'son', 'sa', 'ses', 'mon',
    'ma', 'mes', 'notre', 'votre', 'très', 'aussi', 'bien', 'même', 'autres', 'autre', 'alors', 'quand', 'parce', 'sans', 'sous', 'entre',
    'cela', 'ça', 'était', 'avait', 'peut', 'faire', 'deux', 'après', 'avant', 'encore', 'chez', 'depuis', 'pendant', 'quelque', 'quelques',
    'aujourd\'hui', 'beaucoup', 'toujours', 'jamais', 'rien', 'chaque', 'dont', 'lui', 'moi', 'toi', 'soi', 'eux', 'celle', 'celui', 'ceux',
  ],
  en: [
    'the', 'of', 'and', 'to', 'a', 'in', 'is', 'it', 'you', 'that', 'he', 'was', 'for', 'on', 'are', 'with', 'as', 'his', 'they', 'be',
    'at', 'one', 'have', 'this', 'from', 'or', 'had', 'by', 'not', 'but', 'what', 'some', 'we', 'can', 'out', 'other', 'were', 'all',
    'there', 'when', 'up', 'use', 'your', 'how', 'said', 'an', 'each', 'she', 'which', 'do', 'their', 'time', 'if', 'will', 'way', 'about',
    'many', 'then', 'them', 'would', 'these', 'so', 'her', 'him', 'has', 'more', 'could', 'been', 'than', 'its', 'who', 'into', 'our',
    'should', 'because', 'also', 'very', 'just', 'where', 'while', 'those', 'through', 'after', 'before', 'being', 'does', 'did', 'my',
  ],
  es: [
    'de', 'la', 'que', 'el', 'en', 'y', 'a', 'los', 'se', 'del', 'las', 'un', 'por', 'con', 'no', 'una', 'su', 'para', 'es', 'al', 'lo',
    'como', 'más', 'pero', 'sus', 'le', 'ya', 'o', 'este', 'sí', 'porque', 'esta', 'entre', 'cuando', 'muy', 'sin', 'sobre', 'también',
    'me', 'hasta', 'hay', 'donde', 'quien', 'desde', 'todo', 'nos', 'durante', 'todos', 'uno', 'les', 'ni', 'contra', 'otros', 'ese',
    'eso', 'ante', 'ellos', 'e', 'esto', 'mí', 'antes', 'algunos', 'qué', 'unos', 'yo', 'otro', 'otras', 'otra', 'él', 'tanto', 'esa',
    'estos', 'mucho', 'quienes', 'nada', 'muchos', 'cual', 'poco', 'ella', 'estar', 'estas', 'algunas', 'algo', 'nosotros', 'está', 'son',
  ],
  de: [
    'der', 'die', 'und', 'in', 'den', 'von', 'zu', 'das', 'mit', 'sich', 'des', 'auf', 'für', 'ist', 'im', 'dem', 'nicht', 'ein', 'eine',
    'als', 'auch', 'es', 'an', 'werden', 'aus', 'er', 'hat', 'dass', 'sie', 'nach', 'wird', 'bei', 'einer', 'um', 'am', 'sind', 'noch',
    'wie', 'einem', 'über', 'einen', 'so', 'zum', 'war', 'haben', 'nur', 'oder', 'aber', 'vor', 'zur', 'bis', 'mehr', 'durch', 'man',
    'sein', 'wurde', 'sei', 'ich', 'du', 'wir', 'ihr', 'mich', 'dich', 'uns', 'euch', 'ihm', 'ihn', 'sehr', 'schon', 'wenn', 'kann',
    'hier', 'dann', 'denn', 'weil', 'doch', 'immer', 'diese', 'dieser', 'dieses', 'kein', 'keine', 'was', 'wer', 'wo', 'ja', 'nein',
  ],
};

export const STOPWORD_SETS: Record<BaseLanguage, Set<string>> = {
  fr: new Set(STOPWORDS.fr),
  en: new Set(STOPWORDS.en),
  es: new Set(STOPWORDS.es),
  de: new Set(STOPWORDS.de),
};
