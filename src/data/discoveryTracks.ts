import { CircleHelp, Gift, Trophy, Video } from 'lucide-react';

export type DiscoveryTrackId = 'videos' | 'ranking' | 'rewards' | 'how-it-works';
export type DiscoveryTrack = {
  id: DiscoveryTrackId;
  label: string;
  choiceDescription: string;
  icon: typeof Video;
  heading: string;
  functionTitle: string;
  functionText: string;
  understandingTitle: string;
  understandingText: string;
  destination: string;
  destinationLabel: string;
  nextLabel: string;
};

export const discoveryTracks: DiscoveryTrack[] = [
  {
    id: 'videos',
    label: 'Découvrir les vidéos',
    choiceDescription: 'Voir où le catalogue apparaîtra.',
    icon: Video,
    heading: 'Les vidéos, sans faux lecteur.',
    functionTitle: 'Disponibilité non communiquée.',
    functionText: 'Aucun fournisseur publicitaire réel n’est connecté dans cet aperçu. La quantité d’annonces n’est pas publiée; aucun contenu de démonstration n’est lancé.',
    understandingTitle: 'Aucun clic ne crée un visionnage rémunéré.',
    understandingText: 'Une éventuelle validation devra être reçue et vérifiée par le serveur. Dans cette version, aucun lecteur ni callback publicitaire n’est actif.',
    destination: '/app/gagner',
    destinationLabel: 'Ouvrir les vidéos',
    nextLabel: 'Voir l’état du lecteur',
  },
  {
    id: 'ranking',
    label: 'Comprendre le classement',
    choiceDescription: 'Découvrir les rangs et leurs règles.',
    icon: Trophy,
    heading: 'Un classement qui dépend du serveur.',
    functionTitle: 'Seules les validations confirmées peuvent compter.',
    functionText: 'Le classement prévu repose sur des événements vidéo reçus et enregistrés côté serveur, pas sur un compteur modifiable dans le navigateur.',
    understandingTitle: 'Les rangs de démonstration ne sont pas réels.',
    understandingText: 'Si des rangs synthétiques apparaissent, ils sont signalés comme données fictives. Ils ne représentent ni des membres ni une activité réelle.',
    destination: '/app/classement',
    destinationLabel: 'Ouvrir le classement',
    nextLabel: 'Consulter les données et les filtres',
  },
  {
    id: 'rewards',
    label: 'Comprendre les récompenses',
    choiceDescription: 'Distinguer barème indicatif et paiement.',
    icon: Gift,
    heading: 'Un barème n’est pas un solde.',
    functionTitle: 'Les montants sont indicatifs.',
    functionText: 'Le barème configuré décrit un modèle de répartition. Il ne prouve ni financement, ni récompense disponible, ni somme due.',
    understandingTitle: 'Plusieurs contrôles restent requis.',
    understandingText: 'L’objectif, le nombre de participants admissibles, la revue humaine et un financement vérifié sont nécessaires. Aucun paiement n’est activé.',
    destination: '/app/recompenses',
    destinationLabel: 'Ouvrir les récompenses',
    nextLabel: 'Consulter le barème et les conditions',
  },
  {
    id: 'how-it-works',
    label: 'Découvrir le fonctionnement',
    choiceDescription: 'Parcourir les étapes prévues, sans promesse.',
    icon: CircleHelp,
    heading: 'Une prochaine étape à la fois.',
    functionTitle: 'Une activité vidéo, si un partenaire est autorisé.',
    functionText: 'Le parcours envisagé sépare le catalogue, la confirmation fournisseur, le classement et la revue. Ces étapes ne sont pas activées par cette démonstration.',
    understandingTitle: 'La confirmation ne vient pas du navigateur.',
    understandingText: 'Un résultat ne peut être comptabilisé qu’après vérification côté serveur. Les paiements restent désactivés, et aucune date de lancement n’est annoncée.',
    destination: '/app/gagner',
    destinationLabel: 'Voir le parcours Vidéos',
    nextLabel: 'Commencer par l’activité principale',
  },
];

export const DISCOVERY_STORAGE_KEY = 'takecash-discovery-complete-v1';

export function findDiscoveryTrack(id: DiscoveryTrackId | null) {
  return discoveryTracks.find((track) => track.id === id) ?? null;
}
