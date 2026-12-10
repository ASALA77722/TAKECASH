import { useEffect, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  CircleAlert,
  Clock3,
  FileClock,
  Gift,
  LockKeyhole,
  Trophy,
  UserRound,
  Users,
  Video,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { AnimatedNumber } from '../components/AnimatedNumber';
import { EmptyPanel, ProgressTrack, SignalTag, StatTile, SurfaceHeading } from '../components/PlatformUI';
import { PreviewNotice } from '../components/UI';
import { calculateProgress, LEADERBOARD_GOAL_ADS, PRIZE_BUDGET_CENTS, REWARD_WINNER_COUNT } from '../domain/leaderboard';
import { ApiError, apiRequest } from '../lib/api';
import { usePublicLeaderboard } from '../hooks/usePublicLeaderboard';

type AccountSummary = { id: string; pseudonym: string | null; role: 'member' | 'admin' };
type PersonalPosition = { position: number; pseudonym: string; validatedAds: number } | null;
type PersonalLeaderboardResponse = { current: { cycleNumber: number } | null; currentUser: PersonalPosition; activity: Array<{ id: string; at: string }> };
type RecentAttempt = {
  id: string;
  state: 'started' | 'completed' | 'validated' | 'rejected' | 'cancelled';
  startedAt: string;
  completedAt: string | null;
  validatedAt: string | null;
  rejectedAt: string | null;
  cancelledAt: string | null;
  cycleNumber: number | null;
  corrected: number;
};
type RecentHistoryResponse = { attempts: RecentAttempt[] };
type MemberState = 'loading' | 'anonymous' | 'ready' | 'error';

const numberFormat = new Intl.NumberFormat('fr-FR');
const currencyFormat = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });

function euro(cents: number) { return currencyFormat.format(cents / 100); }
function formattedDate(value: string) {
  const timestamp = new Date(value);
  return Number.isFinite(timestamp.getTime()) ? dateFormat.format(timestamp) : 'Date indisponible';
}
function initials(value: string) {
  const parts = value.trim().split(/\s+/).slice(0, 2);
  return parts.map((part) => part.charAt(0).toLocaleUpperCase('fr-FR')).join('') || 'TC';
}
function attemptDate(attempt: RecentAttempt) {
  return attempt.validatedAt ?? attempt.rejectedAt ?? attempt.cancelledAt ?? attempt.completedAt ?? attempt.startedAt;
}
function attemptLabel(attempt: RecentAttempt) {
  if (attempt.state === 'validated' && !attempt.corrected) return { label: 'Validée par le serveur', tone: 'positive' as const };
  if (attempt.state === 'validated') return { label: 'Validée · correction enregistrée', tone: 'warning' as const };
  if (attempt.state === 'completed') return { label: 'Terminée · contrôle attendu', tone: 'warning' as const };
  if (attempt.state === 'rejected') return { label: 'Refusée · non comptée', tone: 'danger' as const };
  if (attempt.state === 'cancelled') return { label: 'Annulée · non comptée', tone: 'neutral' as const };
  return { label: 'Commencée · non comptée', tone: 'neutral' as const };
}

export function DashboardPage() {
  const syntheticPreview = import.meta.env.VITE_SYNTHETIC_PREVIEW === 'true';
  const { data, loading, error } = usePublicLeaderboard();
  const [account, setAccount] = useState<AccountSummary | null>(null);
  const [personal, setPersonal] = useState<PersonalLeaderboardResponse | null>(null);
  const [recentAttempts, setRecentAttempts] = useState<RecentAttempt[]>([]);
  const [memberState, setMemberState] = useState<MemberState>('loading');

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const session = await apiRequest<{ user: AccountSummary | null }>('/auth/me');
        if (!active) return;
        setAccount(session.user);
        if (!session.user) {
          setMemberState('anonymous');
          return;
        }

        const [positionResult, historyResult] = await Promise.allSettled([
          apiRequest<PersonalLeaderboardResponse>('/leaderboard/current'),
          apiRequest<RecentHistoryResponse>('/video/history?limit=5'),
        ]);
        if (!active) return;
        if (positionResult.status === 'fulfilled') setPersonal(positionResult.value);
        if (historyResult.status === 'fulfilled') setRecentAttempts(historyResult.value.attempts ?? []);
        const rejected = [positionResult, historyResult].filter((result) => result.status === 'rejected');
        const unauthorized = rejected.some((result) => result.status === 'rejected'
          && result.reason instanceof ApiError && result.reason.status === 401);
        if (unauthorized) {
          setMemberState('anonymous');
        } else if (rejected.length > 0) {
          setMemberState('error');
        } else {
          setMemberState('ready');
        }
      } catch {
        if (active) setMemberState('error');
      }
    })();
    return () => { active = false; };
  }, []);

  const contest = data?.current ?? null;
  const cyclePending = loading && !data;
  const cycleUnavailable = !data && Boolean(error);
  const progress = contest ? calculateProgress(contest.validatedAds, contest.goalAds) : null;
  const rankingRows = data?.rows ?? [];
  const topRows = rankingRows.filter((row) => row.position <= 3);
  const personalPosition = personal?.currentUser ?? null;
  const displayName = syntheticPreview ? null : account?.pseudonym?.trim() || null;
  const phaseLabel = syntheticPreview ? 'Données fictives' : cyclePending ? 'Lecture serveur'
    : cycleUnavailable ? 'Indisponible'
      : contest?.phase === 'provisional' ? 'Revue humaine'
        : contest?.phase === 'finalized' ? 'Cycle finalisé'
          : contest ? 'Cycle en cours' : 'Aucun cycle actif';

  return (
    <div className="page-stack dashboard-page">
      <header className="dashboard-welcome">
        <div>
          <span className="dashboard-welcome__eyebrow"><span /> {syntheticPreview ? 'APERÇU PUBLIC' : 'ESPACE MEMBRE'}</span>
          <h1>{syntheticPreview ? 'Explorer TAKECASH, sans données réelles.' : displayName ? `Bonjour, ${displayName}.` : 'Tout voir, sans rien deviner.'}</h1>
          <p>{syntheticPreview ? 'Les profils, rangs et compteurs présentés dans cet aperçu sont fictifs.' : 'Le résumé du cycle, des règles et des activités enregistrées — en un seul regard.'}</p>
        </div>
        <Link className="dashboard-profile" to="/app/profil" aria-label="Ouvrir le profil et les paramètres">
          <span className="dashboard-profile__avatar">{displayName ? initials(displayName) : <UserRound size={19} />}</span>
          <span><small>{syntheticPreview ? 'PROFIL FICTIF' : 'VOTRE COMPTE'}</small><strong>{syntheticPreview ? 'Membre de démonstration' : displayName ?? 'Voir le profil'}</strong></span>
          <ArrowUpRight size={16} />
        </Link>
      </header>

      <PreviewNotice compact />

      {error && <div className="dashboard-api-alert" role="status"><CircleAlert size={16} /><span>{syntheticPreview ? 'Les données synthétiques ne sont pas disponibles pour le moment.' : 'Le classement collectif ne répond pas pour le moment. Aucun chiffre de démonstration n’est utilisé.'}</span></div>}

      <section className="dashboard-cycle surface" aria-labelledby="dashboard-cycle-title">
        <div className="dashboard-cycle__top">
          <div>
            <span className="dashboard-section-label"><Trophy size={14} /> {syntheticPreview ? 'CYCLE FICTIF · DONNÉES SYNTHÉTIQUES' : 'PROGRESSION DU CYCLE · BASE SERVEUR'}</span>
            <h2 id="dashboard-cycle-title">{syntheticPreview ? `Cycle de démonstration #${String(contest?.cycleNumber ?? 1).padStart(4, '0')}` : cyclePending ? 'Lecture du cycle…' : cycleUnavailable ? 'Statut du cycle indisponible' : contest ? `Cycle #${String(contest.cycleNumber).padStart(4, '0')}` : 'Le prochain cycle n’est pas ouvert'}</h2>
            <p>{syntheticPreview ? 'Les nombres et le profil du cycle sont des fixtures fictives. Aucun événement réel n’est reçu ni comptabilisé.' : cyclePending ? 'Lecture du statut et de la progression depuis le service de classement.' : cycleUnavailable ? 'Le serveur n’a pas répondu. La progression n’est pas supposée ni remplacée par une valeur de démonstration.' : contest ? 'Le compteur ne comprend que les événements vidéo validés et conservés par le serveur.' : 'Un cycle ne s’ouvre qu’après vérification et réservation intégrale du financement requis.'}</p>
          </div>
          <SignalTag tone={contest?.phase === 'active' ? 'positive' : 'warning'} dot>{phaseLabel}</SignalTag>
        </div>
        <div className="dashboard-cycle__body">
          <div className="dashboard-cycle__progress">
            <div className="dashboard-cycle__numbers">
              <strong>{loading && !data ? 'Chargement…' : contest ? <AnimatedNumber value={progress?.validatedAds ?? 0} /> : '—'}</strong>
              <span>/ {numberFormat.format(contest?.goalAds ?? LEADERBOARD_GOAL_ADS)} {syntheticPreview ? 'publicités fictives' : 'vidéos validées'}</span>
            </div>
            <ProgressTrack
              value={contest ? progress?.validatedAds ?? 0 : null}
              max={contest?.goalAds ?? LEADERBOARD_GOAL_ADS}
              label="Avancement de l’objectif"
              valueLabel={contest ? `${progress?.roundedPercentage ?? 0} %` : undefined}
            />
            <p className="dashboard-cycle__footnote">{syntheticPreview ? 'Compteur fictif de démonstration; aucune vidéo réelle n’est comptée.' : contest ? `${numberFormat.format(progress?.remainingAds ?? contest.goalAds)} validations restantes` : cyclePending ? 'En attente des données de cycle du serveur.' : cycleUnavailable ? 'Progression non disponible pendant l’indisponibilité du service.' : 'Le compteur est arrêté tant qu’aucun cycle réel n’est actif.'}</p>
          </div>
          <div className="dashboard-cycle__facts">
            <div><span>{syntheticPreview ? 'PLACES FICTIVES' : 'PLACES PRÉVUES'}</span><strong>{numberFormat.format(REWARD_WINNER_COUNT)}</strong><small>{syntheticPreview ? 'barème de démonstration' : 'barème indicatif'}</small></div>
            <div><span>{syntheticPreview ? 'BARÈME FICTIF' : 'BUDGET DU BARÈME'}</span><strong>{euro(PRIZE_BUDGET_CENTS)}</strong><small>non financé · non garanti</small></div>
            <div><span>FINANCEMENT</span><SignalTag tone="warning" dot>Non confirmé</SignalTag><small>Aucun fonds déclaré disponible ici</small></div>
          </div>
        </div>
      </section>

      <section className="dashboard-stat-grid" aria-label="Indicateurs du compte et du cycle">
        <StatTile
          label={syntheticPreview ? 'Vidéos fictives' : 'Vidéos validées'}
          value={contest ? <AnimatedNumber value={progress?.validatedAds ?? 0} /> : '—'}
          detail={syntheticPreview ? 'Valeur de démonstration' : contest ? 'Compteur courant du serveur' : cyclePending ? 'Lecture des données du cycle' : cycleUnavailable ? 'Progression indisponible' : 'Cycle inactif · aucun compteur'}
          icon={<Video size={18} />}
          tone="green"
        />
        <StatTile
          label={syntheticPreview ? 'Rangs fictifs' : 'Rangs publiés'}
          value={contest ? <AnimatedNumber value={rankingRows.length} /> : '—'}
          detail={syntheticPreview ? 'Fixtures de classement' : contest ? 'Lignes renvoyées par l’API publique' : cyclePending ? 'Lecture de l’API publique' : cycleUnavailable ? 'Classement indisponible' : 'Aucun rang sans cycle actif'}
          icon={<Users size={18} />}
        />
        <StatTile
          label={syntheticPreview ? 'Position fictive' : 'Ta position'}
          value={memberState === 'ready' && personalPosition ? `#${personalPosition.position}` : '—'}
          detail={syntheticPreview ? personalPosition ? `${numberFormat.format(personalPosition.validatedAds)} publicités fictives` : 'Donnée synthétique indisponible'
            : memberState === 'anonymous' ? 'Connexion requise pour cette donnée'
              : memberState === 'ready' ? personalPosition ? `${numberFormat.format(personalPosition.validatedAds)} vidéos validées`
                : personal?.current ? 'Aucune position enregistrée dans le cycle' : 'Aucun cycle actif'
                : memberState === 'error' ? 'Service de compte indisponible' : 'Vérification de la session…'}
          icon={<Trophy size={18} />}
          tone="gold"
        />
        <StatTile
          label={syntheticPreview ? 'Places fictives prévues' : 'Récompenses prévues'}
          value={numberFormat.format(REWARD_WINNER_COUNT)}
          detail={syntheticPreview ? 'Barème de démonstration · non payable' : 'Places du barème · attribution conditionnelle'}
          icon={<Gift size={18} />}
          tone="quiet"
        />
      </section>

      <section className="dashboard-focus-grid">
        <article className="surface dashboard-ranking-preview">
          <SurfaceHeading
            eyebrow={syntheticPreview ? 'CLASSEMENT · SYNTHÉTIQUE' : 'APERÇU DU CLASSEMENT'}
            title={syntheticPreview ? 'Rangs de démonstration' : 'Les rangs publiés'}
            description={syntheticPreview ? 'Rangs fictifs de démonstration; ils ne représentent aucun membre réel.' : cyclePending ? 'Lecture des résultats publiés côté serveur.' : cycleUnavailable ? 'Le serveur ne répond pas ; aucun participant ni résultat local n’est affiché.' : error && contest ? 'Dernière valeur reçue du serveur conservée ; actualisation indisponible.' : contest ? 'Extrait des résultats actuellement exposés par le serveur.' : 'Aucun cycle ouvert : aucun participant ni résultat n’est inventé.'}
            action={<Link className="surface-heading__link" to="/app/classement">Classement complet <ArrowRight size={15} /></Link>}
          />
          {loading && !data ? <div className="dashboard-skeleton-list" aria-label="Chargement du classement"><span /><span /><span /></div>
            : topRows.length ? <ol className="dashboard-podium-list">{topRows.map((row) => <li key={row.position} className={`dashboard-podium-list__row dashboard-podium-list__row--${row.position}`}>
              <span className="dashboard-podium-list__rank">{String(row.position).padStart(2, '0')}</span>
              <span className="dashboard-podium-list__medal"><Trophy size={15} /></span>
              <span className="dashboard-podium-list__name">{row.pseudonym}</span>
              <strong><AnimatedNumber value={row.validatedAds} /></strong>
              <small>vidéos</small>
            </li>)}</ol>
              : <EmptyPanel icon={<Trophy size={20} />} title={error ? 'Classement indisponible' : 'Aucun rang publié'}>
                {error ? 'Réessaie lorsque le service sera de nouveau accessible.' : 'Les rangs apparaîtront uniquement après une activité réellement validée côté serveur.'}
              </EmptyPanel>}
        </article>

        <article className="surface dashboard-activity">
          <SurfaceHeading
            eyebrow={syntheticPreview ? 'ACTIVITÉ · SYNTHÉTIQUE' : 'ACTIVITÉ RÉCENTE'}
            title={syntheticPreview ? 'Journal fictif vide' : 'Ce qui est enregistré'}
            description={syntheticPreview ? 'Aucun événement vidéo réel ou fictif n’est enregistré.' : 'Historique privé chargé depuis l’API du compte.'}
            action={<Link className="surface-heading__icon-link" to="/app/historique" aria-label="Ouvrir tout l’historique"><ArrowUpRight size={16} /></Link>}
          />
          {memberState === 'loading' ? <div className="dashboard-skeleton-list" aria-label="Chargement de l’historique"><span /><span /><span /></div>
            : memberState === 'anonymous' ? <EmptyPanel icon={<LockKeyhole size={20} />} title="Connexion nécessaire">
              Connecte-toi pour consulter les événements associés à ton compte.
              <Link className="empty-panel__link" to="/compte?mode=login">Ouvrir la connexion <ArrowRight size={14} /></Link>
            </EmptyPanel>
              : memberState === 'error' ? <EmptyPanel icon={<CircleAlert size={20} />} title="Activité momentanément indisponible">
                Le service du compte n’a pas répondu. Aucun événement local ou fictif n’est affiché.
              </EmptyPanel>
                : recentAttempts.length ? <ol className="dashboard-activity-list">{recentAttempts.slice(0, 4).map((attempt) => {
                  const status = attemptLabel(attempt);
                  return <li key={attempt.id}>
                    <span className="dashboard-activity-list__icon"><BadgeCheck size={16} /></span>
                    <span className="dashboard-activity-list__copy"><strong>Publicité vidéo</strong><small>{formattedDate(attemptDate(attempt))}{attempt.cycleNumber ? ` · cycle #${attempt.cycleNumber}` : ''}</small></span>
                    <SignalTag tone={status.tone}>{status.label}</SignalTag>
                  </li>;
                })}</ol>
                  : <EmptyPanel icon={<FileClock size={20} />} title={syntheticPreview ? 'Journal de démonstration vide' : 'Aucune activité enregistrée'}>
                    {syntheticPreview ? 'Aucune tentative vidéo ni session TAKECASH réelle n’est créée.' : 'Aucune tentative vidéo n’est associée à cette session.'}
                  </EmptyPanel>}
        </article>
      </section>

      <section className="dashboard-quick-links" aria-labelledby="dashboard-quick-title">
        <div><span className="dashboard-section-label">{syntheticPreview ? 'RUBRIQUES DU SITE' : 'ACCÈS RAPIDE'}</span><h2 id="dashboard-quick-title">{syntheticPreview ? 'Explorer les rubriques.' : 'Et ensuite ?'}</h2></div>
        <div className="dashboard-quick-links__grid">
          <Link to="/app/gagner"><span><Video size={18} /></span><strong>Publicités</strong><small>État des offres disponibles</small><ArrowUpRight size={15} /></Link>
          <Link to="/app/classement"><span><Trophy size={18} /></span><strong>Classement</strong><small>{syntheticPreview ? 'Rangs fictifs, sans membre réel' : 'Résultats issus du serveur'}</small><ArrowUpRight size={15} /></Link>
          <Link to="/app/recompenses"><span><Gift size={18} /></span><strong>Récompenses</strong><small>Barème et conditions</small><ArrowUpRight size={15} /></Link>
          <Link to="/app/historique"><span><Clock3 size={18} /></span><strong>Historique</strong><small>{syntheticPreview ? 'Journal de démonstration vide' : 'Événements de ton compte'}</small><ArrowUpRight size={15} /></Link>
        </div>
      </section>

      {memberState === 'error' && <p className="dashboard-footnote"><CircleAlert size={15} />{syntheticPreview ? 'Les fixtures du profil et de l’historique ne sont pas disponibles actuellement.' : 'La progression publique reste consultable; le profil et l’historique privés n’ont pas pu être chargés.'}</p>}
    </div>
  );
}
