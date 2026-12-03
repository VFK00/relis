/**
 * Fausses alertes trouvées par le banc de fiabilité (bench/) sur du texte correct, et fautes que
 * les corrections ne doivent pas faire perdre.
 */
import { describe, expect, it } from 'vitest';
import { byRule, check, covered } from './helpers.ts';

const CLEAN: Array<[string, string]> = [
  ['Escles est une commune française.', 'FR_SPELLING_RULE'],
  ['Traian Popovici est né en 1892.', 'FR_SPELLING_RULE'],
  ['La sous-espèce Phalacrocorax carbo sinensis décline.', 'FR_SPELLING_RULE'],
  ['Le Gouvernement et la région ont signé.', 'FR_HOMOPHONES'],
  ['Il se superpose à l’écran principal ou se rétracte.', 'FR_HOMOPHONES'],
  ['Je les aide souvent.', 'ACCORD_NOMBRE'],
  ['Il me raconta tout, quand à la frontière une armée est en danger, ou battue.', 'FR_CONFUSION'],
  ['Elle a eu une aide de 6 000 € en Outre-mer et en Corse.', 'FR_MAJUSCULE_LANGUES'],
  ['Il le tint serré pendant le retour, et quand au bout de quelques jours la fleur fut fanée, il la jeta.', 'FR_CONFUSION'],
  ['Pour contenir en elle ce Guermantes dont ils étaient duc et duchesse.', 'FR_CONFUSION'],
  ['Je ressentis devant elle ce désir de vivre.', 'FR_CONFUSION'],
  ['Il m’a demandé si je serais prêt à les rejoindre.', 'FR_SI_CONDITIONNEL'],
  ['Je ne sais pas s’il aurait eu ce courage.', 'FR_SI_CONDITIONNEL'],
  ['Je la retrouverai bien un soir ou l’autre.', 'FR_CONFUSION'],
  ['Pareils en cela à deux collégiens.', 'FR_CONFUSION'],
  ['Il faut laisser ça à papa.', 'FR_CONFUSION'],
  ['Le caractère de Robert a peu de rapports avec le sien.', 'FR_CONFUSION'],
  ['Derrière elles on voyait des citoyens.', 'FR_CONFUSION'],
  ['Tu seras pour toujours délivrée.', 'FR_INFINITIF'],
  ['Il écrit pour lui annoncer qu’il se sait condamné.', 'FR_INFINITIF'],
  ['Je trouve ça grotesque.', 'FR_HOMOPHONES'],
  ['Juliette pourrait reconnaître son pas ou sa voix.', 'FR_HOMOPHONES'],
  ['À cause de la solidarité qu’ont entre elles les parties d’un souvenir.', 'FR_HOMOPHONES'],
  ['C’est une espèce d’immense fait divers deviné.', 'ACCORD_NOMBRE'],
  ['Chaque fois que l’image de femmes si différentes pénètre en nous.', 'ACCORD_NOMBRE'],
  ['Ouvert les samedi 18 et dimanche 19 septembre.', 'ACCORD_NOMBRE'],
  ['Ils ont été élevés par leurs père et mère.', 'ACCORD_NOMBRE'],
  ['Il convient de prendre des précautions.', 'FR_ACCORD_SUJET_VERBE'],
  ['Je pense vraiment qu’il convient d’être prudent.', 'FR_ACCORD_SUJET_VERBE'],
  ['Il ment et il sent le danger.', 'FR_ACCORD_SUJET_VERBE'],
  ['Quelle est la reine de Hollande ?', 'FRENCH_ELISION'],
  ['Il est conservé à La Haye depuis 1950.', 'FRENCH_ELISION'],
  ['Une exoplanète en orbite autour de HIP 12961.', 'FRENCH_ELISION'],
  ['Ce qui est appelé le Y-1 est une cigarette.', 'FRENCH_ELISION'],
  ['Les critères sont définis par le ou les jurys.', 'FRENCH_ELISION'],
  ['La lettre et la e-lettre rouge sont distribuées.', 'FRENCH_ELISION'],
  ['Il se heurte à une double contrainte.', 'FRENCH_ELISION'],
  ['La semaine de haut-niveau des Nations unies.', 'FRENCH_ELISION'],
  ['Certains ayant pris part à l’abordage ont été jugés.', 'ACCORD_NOMBRE'],
  ['Il lutte contre la corruption en les obligeant à déclarer leurs revenus.', 'ACCORD_NOMBRE'],
  ['Il aime les super héros.', 'ACCORD_NOMBRE'],
  ['Il était membre des délégations aux première et deuxième conférences.', 'ACCORD_NOMBRE'],
  ['Il se présente en tant que divers droite.', 'ACCORD_NOMBRE'],
  ['Le groupe Duran Duran est très populaire.', 'WORD_REPEAT_RULE'],
  ['Pour échapper aux droïdes, Jar Jar Binks conduit les Jedi.', 'WORD_REPEAT_RULE'],
  ['Des moules (comme Modiolus modiolus) vivent ici.', 'WORD_REPEAT_RULE'],
  ['Qui fut le premier premier ministre du Canada ?', 'WORD_REPEAT_RULE'],
  ['La période éligible (i.e. en 2022 ou 2023) compte.', 'UPPERCASE_SENTENCE_START'],
  ['Les délais atteignent 3 mois. - l’Anah a mis en place une équipe.', 'UPPERCASE_SENTENCE_START'],
  ['Comment la Caf peut-elle m’aider ?', 'FR_SPELLING_RULE'],
  ['Où est né Guillermo Ortiz ?', 'FR_SPELLING_RULE'],
  ['Elle a chanté dans le groupe Madly in Anger with the World.', 'FR_SPELLING_RULE'],
  ['Il est né à Gdańsk en 1950.', 'FR_SPELLING_RULE'],
  ['Puisque après tout il pleut, restons.', 'FRENCH_ELISION'],
  ['Il est né dans le IIe arrondissement.', 'FRENCH_ELISION'],
  ['La houille et la hêtraie, le sentier de halage.', 'FRENCH_ELISION'],
  ['Elles te harcèlent et se hissent au sommet.', 'FRENCH_ELISION'],
  ['L’édition la plus complète de Bite Me est celle-ci.', 'FRENCH_ELISION'],
  ['Il parle de Urolak Prime et de ovocné knedliky.', 'FRENCH_ELISION'],
  ['Dis le encore.', 'FRENCH_ELISION'],
  ['Les inspecteurs, qui à leur tour formeront les enseignants.', 'FR_CONFUSION'],
  ['Ma grand-mère, qui à force de patience y arriva.', 'FR_CONFUSION'],
  ['Il ne voyait pas comment il pourrait jamais sortir.', 'FR_NEGATION_NE'],
  ['Il recueille leurs besoins en les accompagnant pour leurs demandes.', 'ACCORD_NOMBRE'],
  ['— Oh ! pas avant midi, dit-elle.', 'UPPERCASE_SENTENCE_START'],
  ['Le syndic professionnel quant à lui perçoit une rémunération.', 'FR_HOMOPHONES'],
  ['Ce dossier témoigne à lui seul des contrôles.', 'FR_HOMOPHONES'],
  ['On lui doit de nombreux travaux.', 'FR_HOMOPHONES'],
  ['Une photo d’elle et de sa mère.', 'FR_HOMOPHONES'],
  ['Elle s’est une nouvelle fois illustrée.', 'FR_HOMOPHONES'],
  ['Le son des cloches et son grand succès.', 'FR_HOMOPHONES'],
  ['On fait ce qu’on peut et ça marche.', 'FR_HOMOPHONES'],
  ['C’est tout à fait juste.', 'FR_HOMOPHONES'],
  ['Un draft avant les playoffs de la Navy.', 'FR_SPELLING_RULE'],
  ['Swann sortit. Il alla chez Swann.', 'FR_SPELLING_RULE'],
  ['Sur le site impots.gouv.fr, rien.', 'FR_SPELLING_RULE'],
  ['Ma grand’mère et les éco-organismes du biométhane.', 'FR_SPELLING_RULE'],
  ['Le film de Leonardo di Caprio.', 'FR_SPELLING_RULE'],
  ['Rien de prévu ce soir.', 'FR_ACCORD_LEXIQUE'],
  ['Le temps passe et les marches du palais restent.', 'FR_ACCORD_LEXIQUE'],
  ['Il a lieu demain.', 'FR_ACCORD_LEXIQUE'],
  ['Le chat et le chien.', 'FR_HOMOPHONES'],
  ['Le chat noir et blanc.', 'FR_HOMOPHONES'],
  ['Le chat et le chien dorment.', 'FR_HOMOPHONES'],
  ['Tu viens ou tu restes ?', 'FR_HOMOPHONES'],
  ['Il en faut un dans chaque ville.', 'FR_ACCORD_LEXIQUE'],
  ['Il cherchait à les placer partout.', 'ACCORD_NOMBRE'],
  ['L’évaluation du dispositif réalisée en 2022.', 'FR_ACCORD_LEXIQUE'],
  ['Une maison grande et belle.', 'FR_HOMOPHONES'],
  ['Dans une optique de prévention, et en complément des mesures.', 'FR_HOMOPHONES'],
  ['Il a un chien. Le chat a mangé. Ce qu’il mange a un goût.', 'FR_HOMOPHONES'],
  ['Un ensemble de dispositifs a vocation à aider.', 'FR_HOMOPHONES'],
  ['L’environnement dans lequel elle évolue a un effet.', 'FR_HOMOPHONES'],
  ['C’est une amie de la petite Simonet. Je connais la famille Simonet.', 'FR_SPELLING_RULE'],
  ['Il était au Trinity College avec Leonard Bernstein.', 'FR_SPELLING_RULE'],
  ['Le frelon Vespa velutina et les instituts médico-éducatifs.', 'FR_SPELLING_RULE'],
  ['Il a été chercher le pain.', 'FR_ACCORD_LEXIQUE'],
  ['Il mange peu. Elle peut seule décider. C’est un peu être naïf.', 'FR_HOMOPHONES'],
  ['Ils sont légion. Les mesures sont fonction des moyens. Ils sont chics.', 'FR_HOMOPHONES'],
  ['Des prisonniers qui sont jour et nuit éclairés.', 'FR_HOMOPHONES'],
  ['Je la vois qui, de son pas en roulis, s’éloigne.', 'FR_HOMOPHONES'],
  ['Il s’était imbu de cet esprit. Il s’est très bien battu.', 'FR_HOMOPHONES'],
  ['Pierre ou Paul viendra. Il mange ou se repose. Ou bien il part.', 'FR_HOMOPHONES'],
  ['Ou s’agit-il de tombes ?', 'FR_HOMOPHONES'],
  ['Je suis juge. Il y a cuisine et cuisine. J’ai eu affaire à lui.', 'FR_ACCORD_LEXIQUE'],
  ['Elle et son mari furent là. Il a 3 enfants et a 2 chats.', 'FR_HOMOPHONES'],
  ['On entendit ses pas dans le couloir.', 'FR_CONFUSION'],
  ['Il veut nous faire faire une promenade.', 'WORD_REPEAT_RULE'],
  ['Elle pensait qu’en en mettant une seule, tout irait.', 'WORD_REPEAT_RULE'],
  ['La sous-espèce Phalacrocorax carbo carbo se déplace.', 'WORD_REPEAT_RULE'],
  ['Elle la haïssait et il fallait se hâler.', 'FRENCH_ELISION'],
  ['Les massacres de Septembre et le Vendredi saint.', 'FR_MAJUSCULE_JOURS_MOIS'],
  ['Ni moi, ni elles à aucun piège.', 'FR_NEGATION_NE'],
  ['e . a . a . . e', 'COMMA_PARENTHESIS_WHITESPACE'],
  ['Le train accélérait sa marche.', 'FR_CONFUSION'],
  ['Donne-la moi, il la reforme.', 'FR_ACCORD_LEXIQUE'],
  ['Il est parti des Alpes. Elles se l’étaient disputé. Ce sont rouge et noir.', 'FR_ACCORD_LEXIQUE'],
  ['Il savait le nombre exact. On doit la peine aux criminels.', 'FR_ACCORD_LEXIQUE'],
  ['Elle sentait que c’était flatter son mari. Son père était officier de police.', 'FR_AUX_INFINITIF'],
];

describe('banc : pas de fausse alerte sur du texte correct', () => {
  for (const [text, rule] of CLEAN) {
    it(`${rule} : ${text}`, async () => {
      expect(byRule(await check(text), rule).map((m) => covered(text, m))).toEqual([]);
    });
  }
});

describe('banc : « Tout corriger » ne remplace pas un nom propre ou un mot étranger', () => {
  for (const text of ['Quel succès d’Elvis Presley a-t-il chanté ?', 'Le cardinal Juan Jesus Posadas est mort.', 'Il lit Shostakovitch et Ushuaia.']) {
    it(text, async () => {
      expect((await check(text)).filter((m) => m.confident).map((m) => covered(text, m))).toEqual([]);
    });
  }
});

describe('banc : les fautes restent signalées', () => {
  const ERRORS: Array<[string, string, string, string]> = [
    ['Il aiment le chocolat.', 'FR_ACCORD_SUJET_VERBE', 'aiment', 'aime'],
    ['Il oublient tout.', 'FR_ACCORD_SUJET_VERBE', 'oublient', 'oublie'],
    ['Je pense que il viendra.', 'FRENCH_ELISION', 'que il', 'qu’il'],
    ['Le arbre est grand.', 'FRENCH_ELISION', 'Le arbre', 'L’arbre'],
    ['Il ne y avait rien.', 'FRENCH_ELISION', 'ne y', 'n’y'],
    ['Elle me a fait un éloge.', 'FRENCH_ELISION', 'me a', 'm’a'],
    ['Ne est-ce pas votre neveu ?', 'FRENCH_ELISION', 'Ne est-ce', 'N’est-ce'],
    ['Plus de un million de visiteurs.', 'FRENCH_ELISION', 'de un', 'd’un'],
    ['Il à la grippe.', 'FR_CONFUSION', 'à', 'a'],
    ['Les enfant jouent.', 'ACCORD_NOMBRE', 'enfant', 'enfants'],
    ['S’est à prendre ou à laisser.', 'FR_HOMOPHONES', 'S’', 'C’'],
    ['Il prit ça valise et partit.', 'FR_HOMOPHONES', 'ça', 'sa'],
    ['Les études son indispensables.', 'FR_HOMOPHONES', 'son', 'sont'],
    ['Il accrocha sont chapeau.', 'FR_HOMOPHONES', 'sont', 'son'],
    ['Ces gens on commencé par détruire le parc.', 'FR_HOMOPHONES', 'on', 'ont'],
    ['Ont remonta en voiture.', 'FR_HOMOPHONES', 'Ont', 'On'],
    ['Il reste a voir comment.', 'FR_HOMOPHONES', 'a', 'à'],
    ['Elle nous à écrit.', 'FR_HOMOPHONES', 'à', 'a'],
    ['Celle qui et en pension.', 'FR_HOMOPHONES', 'et', 'est'],
    ['Il avait la réputations d’être habile.', 'FR_ACCORD_LEXIQUE', 'réputations', 'réputation'],
    ['Le capitaines affirma.', 'FR_ACCORD_LEXIQUE', 'capitaines', 'capitaine'],
    ['Afin de lutté contre les abus.', 'FR_ACCORD_LEXIQUE', 'lutté', 'lutter'],
    ['Plus de 500 projets ont ainsi été accompagnes.', 'FR_ACCORD_LEXIQUE', 'accompagnes', 'accompagnés'],
    ['Dans les année 1990, tout change.', 'ACCORD_NOMBRE', 'année', 'années'],
    ['Pour les projet plus ambitieux, le taux baisse.', 'ACCORD_NOMBRE', 'projet', 'projets'],
    ['Les aide sont plafonnées.', 'ACCORD_NOMBRE', 'aide', 'aides'],
    ['Il me raconta tout, quand à moi, je reste.', 'FR_CONFUSION', 'quand', 'quant'],
    ['Quand aux salariés qui exercent une activité, ils déclarent tout.', 'FR_CONFUSION', 'Quand', 'Quant'],
    ['Les inculpes comparaissent.', 'FR_ACCORD_LEXIQUE', 'inculpes', 'inculpés'],
    ['L’accueil y et chaleureux.', 'FR_HOMOPHONES', 'et', 'est'],
    ['Une brochure ou il parlait de Racine.', 'FR_HOMOPHONES', 'ou', 'où'],
    ['Un problème tres grave.', 'FR_SPELLING_RULE', 'tres', 'très'],
    ['Les règles précédents continuent.', 'FR_ACCORD_LEXIQUE', 'précédents', 'précédentes'],
    ['Les informations erronés circulent.', 'FR_ACCORD_LEXIQUE', 'erronés', 'erronées'],
    ['Le SNU et régi par le code.', 'FR_HOMOPHONES', 'et', 'est'],
    ['Je suis a cheval sur la route.', 'FR_HOMOPHONES', 'a', 'à'],
    ['Mais il va rarement a la plage.', 'FR_HOMOPHONES', 'a', 'à'],
    ['Cet acte a été intégrer à l’ensemble.', 'FR_ACCORD_LEXIQUE', 'intégrer', 'intégré'],
    ['Jean n’a aborder le problème.', 'FR_AUX_INFINITIF', 'aborder', 'abordé'],
    ['Chaque collectivité peu en outre proposer un système.', 'FR_HOMOPHONES', 'peu', 'peut'],
    ['Des territoires peut denses.', 'FR_HOMOPHONES', 'peut', 'peu'],
    ['Il siffla sont chien.', 'FR_HOMOPHONES', 'sont', 'son'],
    ['Ses pouvoirs son donc plus développés.', 'FR_HOMOPHONES', 'son', 'sont'],
    ['Je dis que s’est bête.', 'FR_HOMOPHONES', 's’', 'c’'],
    ['Dans la mesure ou il remplace tout.', 'FR_HOMOPHONES', 'ou', 'où'],
    ['Je sais ou ils sont.', 'FR_HOMOPHONES', 'ou', 'où'],
    ['Tout le monde s’y fût laisse prendre.', 'FR_ACCORD_LEXIQUE', 'laisse', 'laissé'],
    ['Le cahier des charges à été publié.', 'FR_HOMOPHONES', 'à', 'a'],
    ['Consultations de 9h a 11h30.', 'FR_HOMOPHONES', 'a', 'à'],
    ['Le désir de les ramener a une vue plus équitable.', 'FR_HOMOPHONES', 'a', 'à'],
    ['Elle et évaluée régulièrement.', 'FR_HOMOPHONES', 'et', 'est'],
    ['Ce restaurant fait parti des meilleurs.', 'FR_ACCORD_LEXIQUE', 'parti', 'partie'],
    ['Un séjour des plus agréable.', 'FR_ACCORD_LEXIQUE', 'agréable', 'agréables'],
    ['Il ne réussi qu’une seule passe.', 'FR_ACCORD_LEXIQUE', 'réussi', 'réussit'],
    ['Les serveurs sont accueillant.', 'FR_ACCORD_LEXIQUE', 'accueillant', 'accueillants'],
    ['Je vois les maison du village.', 'ACCORD_NOMBRE', 'maison', 'maisons'],
    ['Créé en 1964, Sifca est est le premier groupe.', 'WORD_REPEAT_RULE', 'est est', 'est'],
    ['Il fait beau. cette loi est bonne.', 'UPPERCASE_SENTENCE_START', 'cette', 'Cette'],
    ['Parlons de ces gens-la.', 'FR_ACCORD_LEXIQUE', 'gens-la', 'gens-là'],
    ['Postes proposés en Janvier 2019.', 'FR_MAJUSCULE_JOURS_MOIS', 'Janvier', 'janvier'],
    ['Il a mis en en œuvre le plan.', 'WORD_REPEAT_RULE', 'en en', 'en'],
    ['Rien ne proue que ce soit vrai.', 'FR_ACCORD_LEXIQUE', 'proue', 'prouve'],
    ['L’époque de la reforme protestante.', 'FR_ACCORD_LEXIQUE', 'reforme', 'réforme'],
    ['Un lieu très bien decore.', 'FR_SPELLING_RULE', 'decore', 'décoré'],
    ['Il regardd la mer.', 'FR_SPELLING_RULE', 'regardd', 'regarde'],
  ];
  for (const [text, rule, span, fix] of ERRORS) {
    it(`${rule} : ${text}`, async () => {
      const hits = byRule(await check(text), rule);
      expect(hits.map((m) => covered(text, m))).toContain(span);
      expect(hits.find((m) => covered(text, m) === span)!.replacements[0]!.value.replace(/'/g, '’')).toBe(fix);
    });
  }
  it('« Tout corriger » ne touche ni aux mots anglais ni à l’accent des majuscules', async () => {
    const text = 'L’Etat aime le heavy metal et un problème different.';
    expect((await check(text)).filter((m) => m.confident).map((m) => covered(text, m))).toEqual([]);
  });
  it('« Tout corriger » ne prend pas parti entre deux corrections voisines', async () => {
    const res = await check('Les experts son unanimes.');
    expect(res.filter((m) => m.confident).map((m) => covered('Les experts son unanimes.', m))).toEqual(['son']);
  });
  it('« Tout corriger » ajoute toujours les accents oubliés', async () => {
    const text = 'Une éléctronique de précision et un problème tres grave.';
    expect((await check(text)).filter((m) => m.confident).map((m) => m.replacements[0]!.value)).toEqual(['électronique', 'très']);
  });
});
