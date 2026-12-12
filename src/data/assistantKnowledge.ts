export type AssistantTopicId =
  | 'video-unavailable'
  | 'video-validation'
  | 'video-provider'
  | 'ranking-rules'
  | 'ranking-ties'
  | 'ranking-finalization'
  | 'reward-budget'
  | 'reward-availability'
  | 'synthetic-data'
  | 'personal-history'
  | 'local-preferences'
  | 'wallet-status'
  | 'support-status'
  | 'product-flow'
  | 'privacy-status';

export type AssistantTopic = {
  id: AssistantTopicId;
  question: string;
  answer: string;
  action?: { label: string; to: string };
};

export const assistantKnowledge: Record<AssistantTopicId, AssistantTopic> = {
  'video-unavailable': {
    id: 'video-unavailable',
    question: 'Pourquoi la disponibilité des vidéos n’est-elle pas communiquée ?',
    answer: 'Aucun fournisseur publicitaire réel n’est connecté dans cet aperçu. La disponibilité et la quantité d’annonces ne sont pas communiquées; aucun contenu, visionnage ou gain n’est simulé.',
    action: { label: 'Ouvrir Vidéos', to: '/app/gagner' },
  },
  'video-validation': {
    id: 'video-validation',
    question: 'Comment une vidéo serait-elle validée ?',
    answer: 'Une confirmation doit venir du fournisseur autorisé, être contrôlée et enregistrée côté serveur. Le navigateur ne peut pas décider qu’un visionnage est rémunéré. Aucun fournisseur ni callback public n’est connecté dans cette version.',
    action: { label: 'Voir l’état du lecteur', to: '/app/gagner' },
  },
  'video-provider': {
    id: 'video-provider',
    question: 'Qui fournit les publicités ?',
    answer: 'Aucun fournisseur publicitaire n’est actuellement approuvé ou connecté dans l’aperçu. Aucun nom de partenaire, contenu ou durée de vidéo n’est annoncé.',
    action: { label: 'Consulter le catalogue', to: '/app/gagner' },
  },
  'ranking-rules': {
    id: 'ranking-rules',
    question: 'Comment fonctionne le classement ?',
    answer: 'Seules les vidéos confirmées et comptabilisées par le serveur peuvent entrer dans le classement. Dans l’aperçu public, les rangs affichés sont explicitement synthétiques et ne représentent pas des membres réels.',
    action: { label: 'Ouvrir le classement', to: '/app/classement' },
  },
  'ranking-ties': {
    id: 'ranking-ties',
    question: 'Comment sont départagés les ex æquo ?',
    answer: 'À nombre égal de vidéos validées, le modèle utilise l’horodatage de validation puis un identifiant stable. Ce critère n’invente pas de validation et ne transforme pas une donnée de démonstration en résultat réel.',
    action: { label: 'Consulter le classement', to: '/app/classement' },
  },
  'ranking-finalization': {
    id: 'ranking-finalization',
    question: 'Quand un classement est-il finalisé ?',
    answer: 'Atteindre l’objectif ne suffit pas : une période de revue de 24 heures, au moins 100 participants distincts admissibles, une décision humaine et un financement vérifié sont requis avant toute finalisation ou attribution.',
    action: { label: 'Comprendre les conditions', to: '/app/recompenses' },
  },
  'reward-budget': {
    id: 'reward-budget',
    question: 'Que signifie le budget affiché ?',
    answer: 'Le barème présenté est indicatif. Il n’est ni financé, ni dû, ni disponible sur un portefeuille. Aucun retrait ni paiement réel n’est activé.',
    action: { label: 'Voir le barème indicatif', to: '/app/recompenses' },
  },
  'reward-availability': {
    id: 'reward-availability',
    question: 'Quand les récompenses seront-elles disponibles ?',
    answer: 'Aucune date ni récompense disponible n’est annoncée. L’objectif, l’admissibilité, la revue humaine et la vérification des fonds doivent tous être satisfaits avant toute décision; cette version ne déclenche aucun paiement.',
    action: { label: 'Consulter les conditions', to: '/app/recompenses' },
  },
  'synthetic-data': {
    id: 'synthetic-data',
    question: 'Simulation ou paiement réel : quelle différence ?',
    answer: 'Les rangs et compteurs de l’aperçu sont des fixtures de démonstration marquées « synthétique ». Ils ne correspondent à aucune activité ou personne réelle. Aucun revenu, solde, retrait ou paiement n’est créé.',
    action: { label: 'Voir les données de démonstration', to: '/app/classement' },
  },
  'personal-history': {
    id: 'personal-history',
    question: 'Où est mon historique personnel ?',
    answer: 'L’historique personnel ne peut être lu qu’avec une session de compte authentifiée. L’aperçu public n’a pas de compte membre et son journal est vide; aucune opération n’est reconstituée dans le navigateur.',
    action: { label: 'Ouvrir Historique', to: '/app/historique' },
  },
  'local-preferences': {
    id: 'local-preferences',
    question: 'Quelles préférences puis-je modifier ?',
    answer: 'La page Profil permet uniquement de choisir la densité d’affichage, de réduire les animations et de changer le thème. Ces préférences restent dans le stockage local de cet appareil; elles ne créent pas de compte.',
    action: { label: 'Ouvrir Profil et préférences', to: '/app/profil' },
  },
  'wallet-status': {
    id: 'wallet-status',
    question: 'Pourquoi le portefeuille est-il vide ?',
    answer: 'Cette version ne fournit pas de portefeuille utilisateur, de solde disponible ou de prestataire de paiement. Un tiret signifie que la donnée n’est pas fournie, pas qu’un montant nul a été versé.',
    action: { label: 'Consulter le portefeuille', to: '/app/portefeuille' },
  },
  'support-status': {
    id: 'support-status',
    question: 'Comment contacter le support ?',
    answer: 'Aucun canal de support ni formulaire n’est connecté dans l’aperçu public. Ne saisis pas de donnée personnelle ici. Cette aide locale ne transmet aucun message.',
    action: { label: 'Ouvrir le centre d’aide', to: '/app/assistance' },
  },
  'product-flow': {
    id: 'product-flow',
    question: 'Comment fonctionne TAKECASH ?',
    answer: 'Le parcours prévu est : une publicité autorisée, une validation reçue et contrôlée par le serveur, puis une revue avant toute clôture. Aujourd’hui, le fournisseur vidéo et les paiements ne sont pas activés.',
    action: { label: 'Découvrir les vidéos', to: '/app/gagner' },
  },
  'privacy-status': {
    id: 'privacy-status',
    question: 'Quelles données sont conservées ?',
    answer: 'L’aperçu public de démonstration ne requiert pas de compte TAKECASH et ses préférences d’interface sont stockées localement. Les modalités de l’hébergement doivent être vérifiées séparément avant toute exploitation réelle.',
    action: { label: 'Lire la page Confidentialité', to: '/confidentialite' },
  },
};

export type AssistantContext = { title: string; intro: string; topics: AssistantTopicId[] };

const contexts: Array<{ matches: (pathname: string) => boolean; context: AssistantContext }> = [
  { matches: (path) => path === '/app/gagner', context: { title: 'Vidéos', intro: 'La disponibilité du catalogue n’est pas communiquée; les règles de validation sont au premier plan.', topics: ['video-unavailable', 'video-validation', 'video-provider'] } },
  { matches: (path) => path === '/app/classement', context: { title: 'Classement', intro: 'Les réponses ci-dessous s’appuient sur les règles prévues et les données visibles.', topics: ['ranking-rules', 'ranking-ties', 'ranking-finalization'] } },
  { matches: (path) => path === '/app/recompenses', context: { title: 'Récompenses', intro: 'Le barème reste indicatif; aucune somme n’est disponible.', topics: ['reward-budget', 'reward-availability', 'synthetic-data'] } },
  { matches: (path) => path === '/app/historique', context: { title: 'Historique', intro: 'Seules les entrées réellement renvoyées par le serveur seraient affichées.', topics: ['personal-history', 'video-validation', 'wallet-status'] } },
  { matches: (path) => path === '/app/profil', context: { title: 'Profil', intro: 'Ici, seules des préférences d’interface locales sont modifiables.', topics: ['local-preferences', 'privacy-status', 'support-status'] } },
  { matches: (path) => path === '/app/portefeuille', context: { title: 'Portefeuille', intro: 'Aucun solde ni paiement n’est actif dans l’aperçu.', topics: ['wallet-status', 'reward-budget', 'synthetic-data'] } },
  { matches: (path) => path === '/app/assistance', context: { title: 'Aide', intro: 'Cette aide fonctionne localement et n’envoie aucun message.', topics: ['support-status', 'video-unavailable', 'personal-history'] } },
  { matches: (path) => path === '/confidentialite', context: { title: 'Confidentialité', intro: 'Les réponses décrivent l’aperçu visible; elles ne remplacent pas les informations de l’hébergeur.', topics: ['privacy-status', 'synthetic-data', 'local-preferences'] } },
  { matches: (path) => path.startsWith('/app/parametres'), context: { title: 'Paramètres', intro: 'Les paramètres de compte sont désactivés dans l’aperçu public.', topics: ['local-preferences', 'privacy-status', 'support-status'] } },
  { matches: (path) => path.startsWith('/compte'), context: { title: 'Compte', intro: 'La disponibilité des comptes dépend du mode de déploiement; aucune inscription publique n’est proposée ici.', topics: ['local-preferences', 'privacy-status', 'support-status'] } },
  { matches: (path) => path.startsWith('/admin'), context: { title: 'Administration', intro: 'La console opérateur n’est pas activée dans l’aperçu public.', topics: ['privacy-status', 'synthetic-data', 'product-flow'] } },
];

const defaultContext: AssistantContext = {
  title: 'Découverte',
  intro: 'Choisissez une question. Les réponses sont rédigées localement à partir des pages et règles de TAKECASH.',
  topics: ['video-unavailable', 'ranking-rules', 'reward-budget', 'product-flow'],
};

export function getAssistantContext(pathname: string): AssistantContext {
  return contexts.find(({ matches }) => matches(pathname))?.context ?? defaultContext;
}
