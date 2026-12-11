import { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  CalendarClock,
  ChevronDown,
  CircleAlert,
  CircleDollarSign,
  Clock3,
  Gift,
  Home,
  LockKeyhole,
  ShieldCheck,
  Sparkles,
  Trophy,
  UserRound,
  Video,
  WalletCards,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { DiscoveryGuide } from '../components/DiscoveryGuide';
import { AssistantShortcut } from '../components/LocalAssistant';
import { OrbitalScene } from '../components/OrbitalScene';
import { Logo, ThemeToggle } from '../components/UI';
import { providers } from '../data/providers';
import { calculateProgress } from '../domain/leaderboard';
import { ApiError, apiRequest } from '../lib/api';
import { usePublicLeaderboard } from '../hooks/usePublicLeaderboard';
import type { PublicLeaderboardResponse, PublicRankingRow } from '../lib/api';

type AccountSummary = { pseudonym: string | null };
type MemberActivity = { id: string; at: string };
type MemberLeaderboardResponse = {
  current: { cycleNumber: number } | null;
  currentUser: { position: number; validatedAds: number } | null;
  activity: MemberActivity[];
};
type VideoAttempt = {
  id: string;
  state: 'started' | 'completed' | 'validated' | 'rejected' | 'cancelled';
  startedAt: string;
  completedAt: string | null;
  validatedAt: string | null;
  countedAt: string | null;
  cycleNumber: number | null;
};
type VideoHistoryResponse = { attempts: VideoAttempt[] };
type MemberState = 'loading' | 'anonymous' | 'ready' | 'unavailable';
type VideoHistoryState = 'loading' | 'ready' | 'anonymous' | 'unavailable';

const numberFormat = new Intl.NumberFormat('fr-FR');
const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });

function dateLabel(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? dateFormat.format(date) : 'Date indisponible';
}

function cyclePhaseLabel(phase: string) {
  if (phase === 'provisional') return 'Période de revue';
  if (phase === 'finalized') return 'Cycle finalisé';
  return 'Cycle actif';
}

function PublicDataState({
  data,
  loading,
  error,
  syntheticPreview,
}: {
  data: PublicLeaderboardResponse | null;
  loading: boolean;
  error: string;
  syntheticPreview: boolean;
}) {
  if (syntheticPreview || data?.syntheticPreview) {
    return <p className="tc-home-empty-state" role="status">Les rangs synthétiques sont masqués ici pour ne pas les confondre avec des résultats réels.</p>;
  }
  if (loading && !data) return <p className="tc-home-empty-state" role="status">Lecture des données du cycle…</p>;
  if (!data) return <p className="tc-home-empty-state" role="status">{error || 'Classement indisponible. Aucun chiffre n’est supposé.'}</p>;
  if (!data.current) return <p className="tc-home-empty-state">Aucun cycle actif ne fournit de classement.</p>;
  if (data.rows.length === 0) return <p className="tc-home-empty-state">Aucun rang publié pour ce cycle à cet instant.</p>;

  return (
    <ol className="tc-home-ranking-list" aria-label="Premières places du classement public">
      {data.rows.slice(0, 3).map((row: PublicRankingRow) => (
        <li className="tc-home-ranking-row" key={`${row.position}-${row.pseudonym}`}>
          <span className={`tc-home-ranking-row__position${row.position <= 3 ? ` tc-home-ranking-row__position--${row.position}` : ''}`}>{String(row.position).padStart(2, '0')}</span>
          <span className="tc-home-ranking-row__identity"><strong>{row.pseudonym}</strong><small>{numberFormat.format(row.validatedAds)} vidéo{row.validatedAds === 1 ? '' : 's'} validée{row.validatedAds === 1 ? '' : 's'}</small></span>
          <BadgeCheck size={17} aria-label="Données confirmées par le serveur" />
        </li>
      ))}
    </ol>
  );
}

export function LandingPage() {
  const syntheticPreview = import.meta.env.VITE_SYNTHETIC_PREVIEW === 'true';
  const { data, loading, error } = usePublicLeaderboard();
  const [memberState, setMemberState] = useState<MemberState>(syntheticPreview ? 'anonymous' : 'loading');
  const [accountName, setAccountName] = useState('');
  const [memberActivity, setMemberActivity] = useState<MemberActivity[]>([]);
  const [memberCycleNumber, setMemberCycleNumber] = useState<number | null>(null);
  const [memberRank, setMemberRank] = useState<number | null>(null);
  const [validatedVideos, setValidatedVideos] = useState<VideoAttempt[]>([]);
  const [videoHistoryState, setVideoHistoryState] = useState<VideoHistoryState>(syntheticPreview ? 'anonymous' : 'loading');

  useEffect(() => {
    if (syntheticPreview) return undefined;
    let active = true;

    void (async () => {
      try {
        const session = await apiRequest<{ user: AccountSummary | null }>('/auth/me');
        if (!active) return;
        if (!session.user) {
          setMemberState('anonymous');
          return;
        }

        const name = session.user.pseudonym?.trim() ?? '';
        setAccountName(name);
        const ranking = await apiRequest<MemberLeaderboardResponse>('/leaderboard/current');
        if (!active) return;
        setMemberActivity(Array.isArray(ranking.activity) ? ranking.activity : []);
        setMemberCycleNumber(ranking.current?.cycleNumber ?? null);
        setMemberRank(ranking.currentUser?.position ?? null);
        setMemberState('ready');
      } catch (requestError) {
        if (!active) return;
        setMemberState(requestError instanceof ApiError && requestError.status === 401 ? 'anonymous' : 'unavailable');
      }
    })();

    return () => { active = false; };
  }, [syntheticPreview]);

  useEffect(() => {
    if (syntheticPreview) return undefined;
    let active = true;
    void apiRequest<VideoHistoryResponse>('/video/history?limit=5')
      .then((response) => {
        if (!active) return;
        const attempts = Array.isArray(response.attempts) ? response.attempts : [];
        setValidatedVideos(attempts.filter((attempt) => attempt.state === 'validated').slice(0, 5));
        setVideoHistoryState('ready');
      })
      .catch((requestError: unknown) => {
        if (!active) return;
        setVideoHistoryState(requestError instanceof ApiError && requestError.status === 401 ? 'anonymous' : 'unavailable');
      });
    return () => { active = false; };
  }, [syntheticPreview]);

  const publicSynthetic = syntheticPreview || data?.syntheticPreview === true;
  const currentCycle = publicSynthetic ? null : data?.current ?? null;
  const rankingRows = publicSynthetic ? [] : data?.rows ?? [];
  const progress = currentCycle ? calculateProgress(currentCycle.validatedAds, currentCycle.goalAds) : null;
  const providerCount = providers.length;
  const providerStatus = providerCount === 0
    ? 'Aucun fournisseur public connecté.'
    : 'Sources publicitaires à vérifier.';
  const providerStatusShort = providerCount === 0 ? 'NON CONNECTÉ' : 'À VÉRIFIER';
  const personalRankValue = publicSynthetic
    ? '—'
    : memberState === 'loading' ? '…'
      : memberState === 'ready' && memberCycleNumber !== null && memberRank !== null ? `#${numberFormat.format(memberRank)}` : '—';
  const personalRankDetail = publicSynthetic
    ? 'Rang réel masqué dans cet aperçu.'
    : memberState === 'loading' ? 'Lecture du rang côté serveur…'
      : memberState === 'anonymous' ? 'Connexion requise pour consulter votre rang.'
        : memberState === 'unavailable' ? 'Rang personnel indisponible; aucune donnée locale ne le remplace.'
          : memberCycleNumber === null ? 'Aucun cycle personnel actif.'
            : memberRank === null ? 'Aucun rang renvoyé pour le cycle actuel.'
              : `Cycle #${String(memberCycleNumber).padStart(4, '0')} · serveur`;
  const validatedVideosValue = publicSynthetic
    ? '—'
    : videoHistoryState === 'loading' ? '…'
      : videoHistoryState === 'ready' ? numberFormat.format(validatedVideos.length) : '—';
  const validatedVideosDetail = publicSynthetic
    ? 'Journal réel masqué dans cet aperçu.'
    : videoHistoryState === 'loading' ? 'Lecture du journal serveur…'
      : videoHistoryState === 'anonymous' ? 'Connexion requise pour consulter le journal.'
        : videoHistoryState === 'unavailable' ? 'Journal indisponible; aucune donnée locale ne le remplace.'
          : validatedVideos.length === 0 ? 'Aucune vidéo validée dans les dernières tentatives.'
            : `Confirmées côté serveur · ${validatedVideos.length} résultat${validatedVideos.length === 1 ? '' : 's'} récent${validatedVideos.length === 1 ? '' : 's'}.`;
  const currentCycleValue = publicSynthetic
    ? '—'
    : loading && !data ? '…'
      : currentCycle ? `#${String(currentCycle.cycleNumber).padStart(4, '0')}` : '—';
  const currentCycleDetail = publicSynthetic
    ? 'Données de cycle masquées dans cet aperçu.'
    : currentCycle ? `${numberFormat.format(currentCycle.validatedAds)} / ${numberFormat.format(currentCycle.goalAds)} vidéos confirmées.`
      : loading && !data ? 'Lecture des données serveur…'
        : !data ? 'Progression indisponible; aucun cycle supposé.' : 'Aucun cycle actif.';
  const rewardStatus = publicSynthetic
    ? 'Données masquées'
    : loading && !data ? 'Lecture…'
      : !data ? 'Indisponible'
        : currentCycle ? 'Aucune attribution' : 'Aucun cycle actif';
  const rewardDetail = publicSynthetic
    ? 'Les données de récompense synthétiques ne sont pas affichées.'
    : loading && !data ? 'Lecture des données du cycle…'
      : !data ? error || 'Les données de récompenses sont indisponibles.'
        : currentCycle ? 'Barème indicatif; aucune attribution individuelle n’est communiquée ici.'
          : 'Aucun cycle actif ne fournit de montant à afficher.';
  const userRankLabel = publicSynthetic
    ? 'Aucune donnée réelle dans cet aperçu'
    : memberState === 'ready'
      ? memberCycleNumber === null ? 'Aucun cycle actif' : memberRank === null ? 'Sans rang' : `Rang ${memberRank}`
      : memberState === 'anonymous' ? 'Connexion requise' : memberState === 'unavailable' ? 'Indisponible' : 'Lecture…';

  return (
    <div className="takecash-landing">
      <div className="tc-home-atmosphere" aria-hidden="true" />
      <header className="tc-home-header">
        <div className="tc-home-brand">
          <Logo light />
          <span className="tc-home-brand__descriptor">PUBLICITÉS · VALIDATION CÔTÉ SERVEUR</span>
        </div>
        <nav className="tc-home-header__links" aria-label="Navigation principale">
          <a href="#fonctionnement">Fonctionnement</a>
          <a href="#cycle">Classement</a>
          <Link to="/app/recompenses">Récompenses</Link>
        </nav>
        <div className="tc-home-header__actions">
          {!syntheticPreview && <Link className="tc-home-login" to="/compte?mode=login">Connexion</Link>}
          <AssistantShortcut label="Aide" />
          <ThemeToggle />
          <Link className="tc-home-profile" to="/app/profil" aria-label={accountName ? `Ouvrir le profil de ${accountName}` : 'Ouvrir le profil'} title="Profil"><UserRound size={18} aria-hidden="true" /></Link>
        </div>
      </header>

      <main className="tc-home-main">
        <section className="tc-home-real-strip" aria-label="Solde et rang réels">
          <Link className="tc-home-real-card" to="/app/portefeuille" aria-label="Ouvrir le portefeuille. Solde réel indisponible, aucun portefeuille relié.">
            <span className="tc-home-real-card__icon"><WalletCards size={18} aria-hidden="true" /></span>
            <span className="tc-home-real-card__copy"><small>SOLDE RÉEL</small><strong>— <span>€</span></strong><em>Aucun portefeuille relié</em></span>
            <ArrowUpRight className="tc-home-real-card__arrow" size={16} aria-hidden="true" />
          </Link>
          <Link className="tc-home-real-card tc-home-real-card--rank" to="/app/classement" aria-label={`Ouvrir le classement. ${personalRankDetail}`}>
            <span className="tc-home-real-card__icon"><Trophy size={18} aria-hidden="true" /></span>
            <span className="tc-home-real-card__copy"><small>RANG PERSONNEL RÉEL</small><strong>{personalRankValue}</strong><em>{personalRankDetail}</em></span>
            <ArrowUpRight className="tc-home-real-card__arrow" size={16} aria-hidden="true" />
          </Link>
        </section>

        <section className="tc-home-hero" aria-labelledby="tc-home-title">
          <div className="tc-home-hero__copy">
            <span className="tc-home-eyebrow"><i aria-hidden="true" /> PUBLICITÉS · VALIDATION CÔTÉ SERVEUR</span>
            <h1 id="tc-home-title"><span>REGARDE</span><span>GAGNE</span><span>RECOMMENCE</span></h1>
            <p>Chaque vidéo compte uniquement après une validation réelle côté serveur. Aucun gain n’est simulé; les offres et les récompenses dépendent des données effectivement disponibles.</p>
            <Link className="tc-home-inventory-inline" to="/app/gagner" aria-label="Consulter le catalogue publicitaire, disponibilité non communiquée">
              <span className="tc-home-inventory-inline__icon"><Video size={17} aria-hidden="true" /></span>
              <span><strong>Disponibilité non communiquée</strong><small>{providerStatus}</small></span>
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>

          <aside className="tc-home-visual" aria-label={`Scène orbitale TAKECASH. ${providerStatus} Aucune quantité d’annonces n’est publiée par le serveur.`}>
            <OrbitalScene variant="landing" className="tc-home-visual__orbit" />
            <span className="tc-home-visual__coordinate">TC / ORBITAL PLAY SIGNAL</span>
            <div className="tc-home-visual__proof">
              <span><ShieldCheck size={16} aria-hidden="true" /></span>
              <span><small>VALIDATION</small><strong>Côté serveur</strong></span>
            </div>
            <div className="tc-home-visual__panel">
              <div className="tc-home-visual__panel-head"><span><Activity size={14} aria-hidden="true" /> CATALOGUE PUBLICITAIRE</span><span className="tc-home-status"><i aria-hidden="true" />{providerStatusShort}</span></div>
              <div className="tc-home-visual__count-row"><strong className="tc-home-visual__count">—</strong><span className="tc-home-visual__label">annonces<br />disponibles</span></div>
              <p>Aucune quantité d’annonces n’est publiée par l’API.</p>
              <div className="tc-home-visual__data-note"><LockKeyhole size={13} aria-hidden="true" /> {providerStatus}</div>
            </div>
            <span className="tc-home-visual__footnote"><span /> AUCUNE PUBLICITÉ SIMULÉE</span>
          </aside>

          <div className="tc-home-hero__lower">
            <div className="tc-home-hero__actions">
              <Link className="tc-home-primary-action" to="/app/gagner"><Video size={19} aria-hidden="true" /><span>REGARDER LES PUBLICITÉS</span><ArrowUpRight size={17} aria-hidden="true" /></Link>
              <Link className="tc-home-secondary-action" to="/app/classement">Voir le classement <ArrowRight size={16} aria-hidden="true" /></Link>
              <a className="tc-home-secondary-action" href="#fonctionnement">Comment ça marche <ArrowRight size={16} aria-hidden="true" /></a>
            </div>
            <div className="tc-home-hero__trust"><ShieldCheck size={17} aria-hidden="true" /><span>Seules les confirmations reçues et contrôlées par le serveur sont comptées.</span></div>
          </div>
        </section>

        <section className="tc-home-snapshot" aria-label="Indicateurs réels de vidéos, cycle et récompenses">
          <article className="tc-home-snapshot-card tc-home-snapshot-card--catalogue">
            <span className="tc-home-snapshot-card__icon"><Video size={19} aria-hidden="true" /></span>
            <span className="tc-home-snapshot-card__label">CATALOGUE PUBLICITAIRE</span>
            <strong className="tc-home-snapshot-card__text-value">{providerCount === 0 ? 'Non connecté' : 'À vérifier'}</strong>
            <p>{providerStatus}</p>
            <Link to="/app/gagner">Voir les vidéos <ArrowRight size={14} aria-hidden="true" /></Link>
          </article>
          <article className="tc-home-snapshot-card tc-home-snapshot-card--videos">
            <span className="tc-home-snapshot-card__icon"><BadgeCheck size={19} aria-hidden="true" /></span>
            <span className="tc-home-snapshot-card__label">VIDÉOS VALIDÉES</span>
            <strong>{validatedVideosValue}</strong>
            <p>{validatedVideosDetail}</p>
            <Link to="/app/historique">Ouvrir l’historique <ArrowRight size={14} aria-hidden="true" /></Link>
          </article>
          <article className="tc-home-snapshot-card tc-home-snapshot-card--cycle">
            <span className="tc-home-snapshot-card__icon"><Activity size={19} aria-hidden="true" /></span>
            <span className="tc-home-snapshot-card__label">CYCLE ACTUEL</span>
            <strong>{currentCycleValue}</strong>
            <p>{currentCycleDetail}</p>
            <Link to="/app/classement">Voir le classement <ArrowRight size={14} aria-hidden="true" /></Link>
          </article>
          <article className="tc-home-snapshot-card tc-home-snapshot-card--rewards">
            <span className="tc-home-snapshot-card__icon"><Gift size={19} aria-hidden="true" /></span>
            <span className="tc-home-snapshot-card__label">RÉCOMPENSES DU CYCLE</span>
            <strong className="tc-home-snapshot-card__text-value">{rewardStatus}</strong>
            <p>{rewardDetail}</p>
            <Link to="/app/recompenses">Voir les conditions <ArrowRight size={14} aria-hidden="true" /></Link>
          </article>
        </section>

        <section className="tc-home-latest-videos" aria-labelledby="tc-home-latest-title">
          <div className="tc-home-section-heading">
            <div><span className="tc-home-section-kicker">JOURNAL SERVEUR</span><h2 id="tc-home-latest-title">Dernières vidéos validées</h2></div>
            <Link to="/app/historique">Historique complet <ArrowRight size={15} aria-hidden="true" /></Link>
          </div>
          <div className="tc-home-latest-videos__panel">
            {publicSynthetic
              ? <p className="tc-home-latest-videos__state" role="status"><LockKeyhole size={17} aria-hidden="true" /> Le journal réel est masqué dans cet aperçu synthétique.</p>
              : videoHistoryState === 'loading' ? <p className="tc-home-latest-videos__state" role="status"><Clock3 size={17} aria-hidden="true" /> Lecture des validations reçues par le serveur…</p>
                : videoHistoryState === 'anonymous' ? <p className="tc-home-latest-videos__state"><LockKeyhole size={17} aria-hidden="true" /> Connectez-vous pour consulter vos dernières vidéos validées. <Link to="/compte?mode=login">Se connecter <ArrowRight size={14} aria-hidden="true" /></Link></p>
                  : videoHistoryState === 'unavailable' ? <p className="tc-home-latest-videos__state" role="status"><CircleAlert size={17} aria-hidden="true" /> Journal indisponible; aucune donnée locale ne le remplace.</p>
                    : validatedVideos.length === 0 ? <p className="tc-home-latest-videos__state"><Clock3 size={17} aria-hidden="true" /> Aucune vidéo validée pour le moment.</p>
                      : <ol className="tc-home-latest-list" aria-label="Dernières vidéos confirmées par le serveur">{validatedVideos.slice(0, 3).map((attempt) => <li key={attempt.id}>
                        <span className="tc-home-latest-list__icon"><BadgeCheck size={17} aria-hidden="true" /></span>
                        <span className="tc-home-latest-list__copy"><strong>Vidéo validée</strong><small>{dateLabel(attempt.validatedAt ?? attempt.countedAt ?? attempt.completedAt ?? attempt.startedAt)}{attempt.cycleNumber ? ` · cycle #${attempt.cycleNumber}` : ''}</small></span>
                        <span className="tc-home-latest-list__status">CONFIRMÉE</span>
                      </li>)}</ol>}
          </div>
        </section>

        <section className="tc-home-cycle" id="cycle" aria-labelledby="tc-home-cycle-title">
          <div className="tc-home-section-heading">
            <div><span className="tc-home-section-kicker">PROGRESSION TRANSPARENTE</span><h2 id="tc-home-cycle-title">Le cycle, tel qu’il existe vraiment.</h2></div>
            <Link to="/app/classement">Classement complet <ArrowRight size={15} aria-hidden="true" /></Link>
          </div>
          <div className="tc-home-cycle-grid">
            <article className="tc-home-cycle-card tc-home-progress-card">
              <div className="tc-home-card-heading"><span className="tc-home-card-heading__icon"><Activity size={17} aria-hidden="true" /></span><span><small>AVANCEMENT COLLECTIF</small><strong>{loading && !data ? 'Lecture du cycle…' : currentCycle ? `Cycle #${String(currentCycle.cycleNumber).padStart(4, '0')}` : 'Cycle non renseigné'}</strong></span><span className={`tc-home-phase${currentCycle ? ' tc-home-phase--active' : ''}`}><i aria-hidden="true" />{currentCycle ? cyclePhaseLabel(currentCycle.phase) : data && !data.syntheticPreview ? 'Inactif' : 'Indisponible'}</span></div>
              {progress ? (
                <>
                  <div className="tc-home-progress-numbers"><strong>{numberFormat.format(progress.validatedAds)}</strong><span>/ {numberFormat.format(currentCycle!.goalAds)} vidéos validées</span></div>
                  <div className="tc-home-progress-track" role="progressbar" aria-label="Progression réelle du cycle" aria-valuemin={0} aria-valuemax={currentCycle!.goalAds} aria-valuenow={progress.validatedAds} aria-valuetext={`${progress.roundedPercentage} % du cycle confirmé par le serveur`}><span style={{ width: `${progress.roundedPercentage}%` }} /></div>
                  <p>{numberFormat.format(progress.remainingAds)} validations confirmées restantes · reçu et contrôlé côté serveur.</p>
                </>
              ) : (
                <p className="tc-home-empty-state" role="status">{syntheticPreview || data?.syntheticPreview ? 'Données de cycle synthétiques masquées.' : loading && !data ? 'Aucun chiffre avant la réponse du serveur.' : error || 'Aucun cycle actif ne fournit une progression.'}</p>
              )}
              <div className="tc-home-progress-footer"><span><ShieldCheck size={14} aria-hidden="true" /> Compteur serveur</span><span>{currentCycle ? `Cycle ${currentCycle.cycleNumber}` : 'Sans estimation locale'}</span></div>
            </article>

            <article className="tc-home-cycle-card tc-home-ranking-card">
              <div className="tc-home-card-heading"><span className="tc-home-card-heading__icon"><Trophy size={17} aria-hidden="true" /></span><span><small>CLASSEMENT PUBLIC</small><strong>Les premières places</strong></span><Link to="/app/classement" aria-label="Consulter le classement"><ArrowUpRight size={17} aria-hidden="true" /></Link></div>
              <PublicDataState data={data} loading={loading} error={error} syntheticPreview={syntheticPreview} />
              {rankingRows.length > 0 && <p className="tc-home-ranking-note">Pseudonymes et vidéos confirmés par les données publiques du serveur.</p>}
            </article>
          </div>
          {memberState === 'ready' && <div className="tc-home-member-strip" aria-live="polite"><span><UserRound size={16} aria-hidden="true" /> {accountName || 'Votre compte'}</span><span>{userRankLabel}</span><span>{memberRank === null ? 'Aucun rang personnel reçu' : `${numberFormat.format(memberActivity.length)} activité${memberActivity.length === 1 ? '' : 's'} récente${memberActivity.length === 1 ? '' : 's'}`}</span><Link to="/app/profil">Mon profil <ArrowRight size={14} aria-hidden="true" /></Link></div>}
        </section>

        <section className="tc-home-how" id="fonctionnement" aria-labelledby="tc-home-how-title">
          <div className="tc-home-section-heading">
            <div><span className="tc-home-section-kicker">DU VISIONNAGE À LA VALIDATION</span><h2 id="tc-home-how-title">Une étape ne remplace pas la suivante.</h2></div>
            <span className="tc-home-how__aside"><ShieldCheck size={15} aria-hidden="true" /> Contrôle côté serveur</span>
          </div>
          <div className="tc-home-steps">
            <article className="tc-home-step"><span className="tc-home-step__number">01</span><span className="tc-home-step__icon"><Video size={18} aria-hidden="true" /></span><h3>Une annonce réelle</h3><p>Un catalogue n’apparaît que si un fournisseur autorisé est effectivement connecté.</p></article>
            <article className="tc-home-step"><span className="tc-home-step__number">02</span><span className="tc-home-step__icon"><BadgeCheck size={18} aria-hidden="true" /></span><h3>Une confirmation vérifiée</h3><p>Le retour du fournisseur puis la validation serveur sont nécessaires pour compter une activité.</p></article>
            <article className="tc-home-step"><span className="tc-home-step__number">03</span><span className="tc-home-step__icon"><CircleDollarSign size={18} aria-hidden="true" /></span><h3>Des fonds, avant toute somme</h3><p>Un barème ou un rang ne constitue pas un solde. Un financement doit être vérifié séparément.</p></article>
          </div>
        </section>

        <details className="tc-home-guide">
          <summary><span><Sparkles size={17} aria-hidden="true" /><span><small>PARCOURS FACULTATIF</small><strong>Explorer TAKECASH étape par étape</strong></span></span><ChevronDown size={18} aria-hidden="true" /></summary>
          <div className="tc-home-guide__content"><DiscoveryGuide /></div>
        </details>

        <footer className="tc-home-footer">
          <Logo compact light />
          <span>Des données réelles, des limites visibles.</span>
          <div><Link to="/confidentialite">Confidentialité</Link><Link to="/app/assistance">Aide</Link><Link to="/app">Espace TAKECASH <ArrowRight size={14} aria-hidden="true" /></Link></div>
          <small><CalendarClock size={14} aria-hidden="true" /> Disponibilité et rémunération soumises à confirmation réelle.</small>
        </footer>
      </main>

      <nav className="tc-home-bottom-nav" aria-label="Navigation rapide">
        <Link className="is-active" to="/" aria-current="page"><Home size={19} aria-hidden="true" /><span>Accueil</span></Link>
        <Link to="/app/gagner"><Video size={19} aria-hidden="true" /><span>Vidéos</span></Link>
        <Link to="/app/classement"><Trophy size={19} aria-hidden="true" /><span>Classement</span></Link>
        <Link to="/app/recompenses"><Gift size={19} aria-hidden="true" /><span>Récompenses</span></Link>
        <Link to="/app/profil"><UserRound size={19} aria-hidden="true" /><span>Profil</span></Link>
      </nav>
    </div>
  );
}
