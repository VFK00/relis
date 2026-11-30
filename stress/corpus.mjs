// Corpus de phrases françaises (avec et sans fautes) + générateurs.
export const FR_SENTENCES = [
  "Je suis aller a l'ecole hier matin avec mes amis.",
  "Les enfant jouent dans le jardin pendant que leur parents discutent.",
  "Il faut que tu fais attention a ce que tu dis.",
  "Nous avons manger des pommes et des poires toute la journée.",
  "Malgré que il pleuvait, nous sommes sortis faire une promenade.",
  "C'est une erreure que beaucoup de gens font sans s'en rendre compte.",
  "Elle a acheter une nouvelle voiture la semaine dernière.",
  "Le chat dort sur le canapé , il a l'air très fatigué.",
  "Quand est-ce que tu viens nous voir ?",
  "Au jour d'aujourd'hui, la technologie évolue très rapidement.",
  "Ils se sont rendus compte de leur erreur trop tard.",
  "Je vous prie d'agréer mes salutations distinguées.",
  "Il y a beaucoups de problèmes dans ce texte texte.",
  "La réunion a été reporté a une date ultérieure.",
  "On a monté en haut de la tour Eiffel pour voir Paris.",
  "Ces livres sont tres interessants mais un peu long.",
  "Si j'aurais su, je ne serais pas venu.",
  "Les résultats sont plus meilleurs que prévu.",
  "Il est parti sans dire au revoir à personne.",
  "Voici le rapport que vous m'avez demandé , veuillez le relire.",
  "Je pense que c'est une bonne idée, mais il faudrait vérifier.",
  "les élèves ont rendus leurs devoirs en retard.",
  "Ça fait longtemps que on ne s'est pas vus!",
  "Elle m'a dit qu'elle viendrait demain soir.",
  "Le gouvernement a annoncé de nouvelles mesures économiques.",
];
export const EN_SENTENCES = [
  "Their going to the store tomorrow morning.", "I has a apple in my bag.", "This is a very very good idea.",
  "She dont like coffee at all.", "The quick brown fox jumps over the lazy dog.", "Its a beautiful day outside.",
];
export const ES_SENTENCES = ["El niño esta jugando en el parque.", "¿Donde estas tu ahora?", "Me gusta mucho la musica clasica."];
export const DE_SENTENCES = ["Ich habe das Buch gelessen.", "Das ist ein sehr schönes Hauss.", "Wir gehen morgen ins Kino."];

let seed = 12345;
export function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
export function pick(a) { return a[Math.floor(rnd() * a.length)]; }

/** Texte « réaliste » unique (chaque paragraphe distinct, pour contourner le cache). */
export function frText(targetLen, { paragraphSentences = 5, singleParagraph = false } = {}) {
  let out = ''; let k = 0;
  while (out.length < targetLen) {
    const para = [];
    for (let i = 0; i < paragraphSentences; i++) para.push(pick(FR_SENTENCES));
    para.push(`Référence numéro ${k++}.`);
    out += para.join(' ') + (singleParagraph ? ' ' : '\n\n');
  }
  return out.slice(0, targetLen);
}
