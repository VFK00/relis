/**
 * Itération 26 : groupe nominal, sujet, formes verbales et confusions courantes.
 * Phrases écrites pour ce test. Liste des sujets inspirée des sommaires de grammaires usuelles.
 */
import { describe, expect, it } from 'vitest';
import { check, covered } from './helpers.ts';

/** « texte fautif » → [mot signalé, première correction, sous-règle]. */
type Case = [text: string, wrong: string, right: string, subId: string];

const table = (name: string, cases: Case[]): void => {
  it.each(cases)(`${name} : %s`, async (text, wrong, right, subId) => {
    const matches = await check(text);
    const match = matches.find((m) => m.rule.subId === subId);
    expect(match && [covered(text, match), match.replacements[0]?.value]).toEqual([wrong, right]);
  });
};

const silent = (name: string, texts: string[]): void => {
  it.each(texts)(`${name} : %s`, async (text) => {
    const matches = await check(text);
    expect(matches.filter((m) => ['GRAMMAR', 'CONFUSED_WORDS'].includes(m.rule.category.id)).map((m) => `${covered(text, m)} → ${m.replacements[0]?.value}`)).toEqual([]);
  });
};

describe('groupe nominal', () => {
  table('accord', [
    ['Une organisation internationale créé en 1950 gère le port.', 'créé', 'créée', 'GROUPE_GENRE'],
    ['Les conditions financière du contrat sont claires.', 'financière', 'financières', 'GROUPE_PLURIEL'],
    ['Il a transmis d’autre fruits au voisin.', 'autre', 'autres', 'GROUPE_PLURIEL'],
    ['Il a rencontré une dizaine de jour plus tard son frère.', 'jour', 'jours', 'COMPTE_PLURIEL'],
    ['Il fait froid dans cet pièce.', 'cet', 'cette', 'DET_GENRE'],
  ]);
  silent('se tait', [
    'Il défend la langue et la culture françaises.',
    'Les secteurs industriel et tertiaire progressent.',
    'La grève prévue le 28 mars prochain est annulée.',
    'Il a compté vingt et un complices.',
    'Il est tout d’un coup inquiet.',
    'Les lignes grande vitesse sont chères.',
    'Le gaz contient du soufre et des particules très fines produits par le four.',
    'Il rentrait vers la maison persuadé qu’elle dormait.',
    'Il avait avec quelques voisins préparé la fête.',
    'Il obéit à une règle, à une pensée anciennes.',
  ]);
});

describe('sujet, verbe et attribut', () => {
  table('accord', [
    ['Les facteurs qui régule la température sont connus.', 'régule', 'régulent', 'SUJET_VERBE_PLURIEL'],
    ['Les Français dispose de trois jours.', 'dispose', 'disposent', 'SUJET_VERBE_PLURIEL'],
    ['Les figures 3 et 4 montre deux types de courbes.', 'montre', 'montrent', 'SUJET_VERBE_PLURIEL'],
    ['La voie qui conduisent au port est fermée.', 'conduisent', 'conduit', 'SUJET_VERBE_SINGULIER'],
    ['Ces deux notions méritent d’être distingués.', 'distingués', 'distinguées', 'SUJET_ATTRIBUT'],
    ['Les situations restent contrastés selon les quartiers.', 'contrastés', 'contrastées', 'SUJET_ATTRIBUT'],
    ['Au total, 143 personnes sont blessés dans la région.', 'blessés', 'blessées', 'SUJET_ATTRIBUT'],
    ['Il seront conservés dans un bocal.', 'Il', 'Ils', 'PRONOM_PLURIEL'],
  ]);
  silent('se tait', [
    'Il a une facilité, une grâce et un abandon qui rappellent son père.',
    'La formation à sept membres qui lui a succédé joue encore.',
    'Trois hommes et un couffin est un film.',
    'Les Misérables est un roman.',
    'Les Échos publie un article.',
    'Elles se sont parlé longtemps.',
    'Elles se sont succédé à la barre.',
    'À quelle époque la guerre a-t-elle eu lieu ?',
    'La façade claire, la porte haute, la tour ronde apparaissaient.',
    'Il écoute la formation à huit puis sept membres qui lui a succédé.',
  ]);
});

describe('formes verbales', () => {
  table('forme', [
    ['Elle reçu de nombreuses lettres.', 'reçu', 'reçut', 'PASSE_SIMPLE'],
    ['Il y eu quelques orages.', 'eu', 'eut', 'PASSE_SIMPLE'],
    ['La réunion eu lieu hier.', 'eu', 'eut', 'LOCUTION'],
    ['Il a mit la table.', 'mit', 'mis', 'PARTICIPE_CONJUGUE'],
    ['Les voisins ont toujours su manifesté leur joie.', 'manifesté', 'manifester', 'INFINITIF_APRES_VERBE'],
    ['Cela inclue les frais de port.', 'inclue', 'inclut', 'SUBJONCTIF_SEUL'],
    ['Ses paroles ont conduits le peuple à la victoire.', 'conduits', 'conduit', 'AVOIR_PARTICIPE'],
  ]);
  silent('se tait', [
    'Les lettres qu’elle a reçues sont belles.',
    'Il faut que cela inclue les frais de port.',
    'Il l’y a éveillée doucement.',
    'Elle avait été chercher son fils.',
  ]);
});

describe('confusions courantes', () => {
  table('mots de même son', [
    ['Tout les jours, il court.', 'Tout', 'Tous', 'TOUT_TOUS'],
    ['Il travaille toute les semaines.', 'toute', 'toutes', 'TOUT_TOUS'],
    ['Leur enfants jouent dehors.', 'Leur', 'Leurs', 'LEUR_LEURS'],
    ['Il ma dit la vérité.', 'ma', "m'a", 'MA_M_A'],
    ['Tu la vu hier.', 'la', "l'as", 'MA_M_A'],
    ['Il ses trompé de route.', 'ses', "s'est", 'SES_S_EST'],
    ['Elle a était malade.', 'était', 'été', 'ETAIT_ETE'],
    ['On n’a mangé au restaurant hier soir.', 'On n’a', 'On a', 'ON_N_A'],
    ['Il s’est ce qu’il veut.', 's’est', 'sait', 'SEST_SAIT'],
    ['Cela n’a rien avoir avec toi.', 'avoir', 'à voir', 'A_VOIR'],
    ['C’est du au froid.', 'du', 'dû', 'DU_PARTICIPE'],
    ['Il est tant de partir.', 'tant', 'temps', 'TANT_TEMPS'],
    ['Il a mal au dos, hors il travaille.', 'hors', 'or', 'HORS_OR'],
    ['Tu veux du thé où du café ?', 'où', 'ou', 'OU_CHOIX'],
    ['Le voleur rode autour de la maison.', 'rode', 'rôde', 'RODER_RODER'],
    ['Je suis sur de moi.', 'sur', 'sûr', 'SUR_SUR'],
  ]);
  table('mots voisins', [
    ['Nous partons en ballade dans la forêt.', 'ballade', 'balade', 'BALADE'],
    ['Ils ont un différent avec leur voisin.', 'différent', 'différend', 'DIFFEREND'],
    ['Nous touchons le fonds du problème.', 'fonds', 'fond', 'FOND_FONDS'],
    ['C’est un fond d’investissement.', 'fond', 'fonds', 'FOND_FONDS'],
    ['Le navire entre dans le golf du Mexique.', 'golf', 'golfe', 'GOLF_GOLFE'],
    ['Il est arrivé plutôt que prévu.', 'plutôt', 'plus tôt', 'PLUS_TOT'],
    ['Faisons une pose de dix minutes.', 'pose', 'pause', 'POSE_PAUSE'],
    ['Il a fait une tâche de vin sur la nappe.', 'tâche', 'tache', 'TACHE'],
    ['Il doit accomplir une tache difficile.', 'tache', 'tâche', 'TACHE'],
    ['Il en veut d’avantage.', 'd’avantage', 'davantage', 'DAVANTAGE'],
    ['Quoiqu’il en soit, je pars.', 'Quoiqu’', 'Quoi qu’', 'QUOI_QUE'],
    ['Le danger est éminent.', 'éminent', 'imminent', 'IMMINENT'],
    ['Par acquis de conscience, il a vérifié.', 'acquis', 'acquit', 'ACQUIT'],
    ['Je vous serais gré de répondre.', 'serais', 'saurais', 'SAVOIR_GRE'],
  ]);
  table('personne du verbe', [
    ['C’est moi qui a fait le gâteau.', 'a', 'ai', 'QUI_PERSONNE'],
    ['C’est toi qui peut le faire.', 'peut', 'peux', 'QUI_PERSONNE'],
    ['Nous somme prêts.', 'somme', 'sommes', 'NOUS_SOMMES'],
    ['Vous avait raison.', 'avait', 'avez', 'VOUS_VERBE'],
    ['Si j’avais su, je ne serai pas venu.', 'serai', 'serais', 'SI_CONDITIONNEL'],
    ['Je voudrai vous poser une question.', 'voudrai', 'voudrais', 'POLITESSE'],
    ['La plupart des élèves est partie.', 'est', 'sont', 'LA_PLUPART'],
    ['Les français aiment le fromage.', 'français', 'Français', 'PEUPLE_MAJUSCULE'],
  ]);
  table('accords particuliers', [
    ['Il a payé quatre-vingt euros.', 'quatre-vingt', 'quatre-vingts', 'NOMBRE_ECRIT'],
    ['Il a payé deux cent euros.', 'cent', 'cents', 'NOMBRE_ECRIT'],
    ['Il a gagné trois milles euros.', 'milles', 'mille', 'NOMBRE_ECRIT'],
    ['Elle attend depuis une heure et demi.', 'demi', 'demie', 'DEMI'],
    ['Elle porte des robes marrons.', 'marrons', 'marron', 'COULEUR'],
    ['Elle porte des chemises bleues claires.', 'bleues claires', 'bleu clair', 'COULEUR'],
    ['Prenez le plus de fruits possibles.', 'possibles', 'possible', 'POSSIBLE'],
    ['Les fleurs que j’ai acheté sont belles.', 'acheté', 'achetées', 'COD_AVANT'],
    ['Elle s’est lavée les mains.', 'lavée', 'lavé', 'PRONOMINAL'],
    ['Elles se sont parlées longtemps.', 'parlées', 'parlé', 'PRONOMINAL'],
    ['Vous êtes tous invité à la fête.', 'invité', 'invités', 'TOUS_ACCORD'],
    ['Beaucoup de personne sont venues.', 'personne', 'personnes', 'BEAUCOUP_DE'],
  ]);
  silent('se tait', [
    'Ils ont tous le même avis.',
    'Il leur donne des enfants à garder.',
    'Il la fait rire.',
    'Si on la lui avait décrite, il aurait compris.',
    'On n’a rien mangé.',
    'On n’aurait pu mieux dire.',
    'C’est lui qui vous avait prévenu.',
    'Il nous somme de partir.',
    'L’un d’entre vous qui a raison parlera.',
    'Je crois que j’ai oublié quelque chose.',
    'L’idée que j’ai oublié mon sac me gêne.',
    'Les fleurs que j’ai fait livrer sont belles.',
    'Le bouquet de fleurs que j’ai acheté est beau.',
    'Les lettres qu’il en avait reçues sont perdues.',
    'Elle s’est coupée le premier jour.',
    'La langue qu’ils ont parlée est morte.',
    'Il a deux cent trente euros.',
    'Il est midi et demi.',
    'Trois milles marins nous séparent.',
    'Il ramasse des marrons.',
    'Il a des yeux bleus vifs et curieux.',
    'Le jour précédant la fête, il est venu.',
    'Peut être utilisé comme colle.',
    'Un prêt de la banque suffit.',
    'Il fait une pose de carrelage.',
    'La plupart du temps est perdu.',
    'Il pense avoir avec lui ses clés.',
    'En tant que maire, il décide.',
    'Quoiqu’il soit malade, il travaille.',
    'Il n’y a pas d’avantage à partir.',
    'Il est sur de bons rails.',
    'Les portes-fenêtres sont ouvertes.',
    'J’aimerai toujours cette ville.',
    'Si j’ai le temps, je partirai.',
    'Il rode son moteur.',
    'Il est grand temps de partir.',
  ]);
});
