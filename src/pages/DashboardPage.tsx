import { useEffect, useState } from 'react';
import { ArrowRight, ArrowUpRight, CircleAlert, Gift, ShieldCheck, Trophy, Video } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLocalAssistant } from '../components/LocalAssistant';
import { OrbitalScene } from '../components/OrbitalScene';
import { ProgressRing, SignalTag } from '../components/PlatformUI';
import { Logo } from '../components/UI';
import { AnimatedNumber } from '../components/AnimatedNumber';
import { calculateProgress, getPrizeForRank, LEADERBOARD_GOAL_ADS } from '../domain/leaderboard';
import { providers } from '../data/providers';
import { ApiError, apiRequest } from '../lib/api';
import { usePublicLeaderboard } from '../hooks/usePublicLeaderboard';

type AccountSummary = { id: string; pseudonym: string | null; role: 'member' | 'admin' };
type PersonalLeaderboardResponse = {
  current: { cycleNumber: number } | null;
  currentUser: { position: number; pseudonym: string; validatedAds: number } | null;
};
type PersonalState = 'loading' | 'anonymous' | 'ready' | 'unavailable';
type HomeTopic = 'videos' | 'ranking' | 'rewards';

const numberFormat = new Intl.NumberFormat('fr-FR');
const currencyFormat = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });

function euro(cents: number) {
  return currencyFormat.format(cents / 100);
}

export function DashboardPage() {
  const syntheticPreview = import.meta.env.VITE_SYNTHETIC_PREVIEW === 'true';
  const openAssistant = useLocalAssistant();
  const { data, loading, error } = usePublicLeaderboard();
  const [personal, setPersonal] = useState<PersonalLeaderboardResponse['currentUser']>(null);
  const [personalCycleNumber, setPersonalCycleNumber] = useState<number | null>(null);
  const [memberState, setMemberState] = useState<PersonalState>(syntheticPreview ? 'anonymous' : 'loading');
  const [profileName, setProfileName] = useState('');
  const [selectedTopic, setSelectedTopic] = useState<HomeTopic>(providers.length > 0 ? 'videos' : 'ranking');

  useEffect(() => {
    if (syntheticPreview) return undefined;
    let active = true;
    void (async () => {
      try {
        const session = await apiRequest<{ user: AccountSummary | null }>('/auth/me');
        if (!active) return;
        if (!session.user) {
          setPersonal(null);
          setPersonalCycleNumber(null);
          setMemberState('anonymous');
          return;
        }
        setProfileName(session.user.pseudonym?.trim() ?? '');
        const ranking = await apiRequest<PersonalLeaderboardResponse>('/leaderboard/current');
        if (!active) return;
        setPersonal(ranking.currentUser ?? null);
        setPersonalCycleNumber(ranking.current?.cycleNumber ?? null);
        setMemberState('ready');
      } catch (requestError) {
        if (!active) return;
        setPersonal(null);
        setPersonalCycleNumber(null);
        setMemberState(requestError instanceof ApiError && requestError.status === 401 ? 'anonymous' : 'unavailable');
      }
    })();
    return () => { active = false; };
  }, [syntheticPreview]);

  const contest = data?.current ?? null;
  const progress = contest ? calculateProgress(contest.validatedAds, contest.goalAds) : null;
  const initialLoading = loading && !data;
  const progressUnavailable = !loading && !data;
  const publicSynthetic = syntheticPreview || data?.syntheticPreview === true;
  const providerCount = providers.length;
  const currentPersonal = memberState === 'ready'
    && personal
    && contest
    && personalCycleNumber === contest.cycleNumber
    ? personal
    : null;
  const displayRank = publicSynthetic
    ? '—'
    : memberState === 'loading' ? '…'
      : currentPersonal ? `#${currentPersonal.position}` : '—';
  const personalCount = publicSynthetic
    ? '—'
    : memberState === 'loading' ? '…'
      : currentPersonal ? numberFormat.format(currentPersonal.validatedAds) : '—';
  const personalNote = publicSynthetic
    ? 'Les données personnelles ne sont pas exposées dans cet aperçu.'
    : memberState === 'loading' ? 'Lecture de la session et du cycle…'
      : memberState === 'anonymous' ? 'Connectez-vous pour voir votre suivi personnel.'
        : memberState === 'unavailable' ? 'Le suivi personnel est indisponible; aucune donnée locale ne le remplace.'
          : !contest ? 'Aucun cycle actuel ne fournit de rang personnel.'
            : currentPersonal ? `Rang ${currentPersonal.position} · confirmations serveur uniquement.`
              : 'Aucune position personnelle n’est renvoyée pour le cycle actuel.';
  const rankPreview = data?.rows?.slice(0, 3) ?? [];
  const selectedStepNumber = selectedTopic === 'videos' ? '01' : selectedTopic === 'ranking' ? '02' : '03';
  const rankingStatus = publicSynthetic
    ? 'Données synthétiques'
    : initialLoading ? 'Lecture du serveur'
      : error && data ? 'Mise à jour indisponible'
        : progressUnavailable ? 'Indisponible'
        : contest ? `Cycle #${String(contest.cycleNumber).padStart(4, '0')}` : 'Aucun cycle ouvert';
  const collectiveProgress = contest ? progress?.roundedPercentage ?? 0 : 0;
  const collectiveProgressPercentage = contest ? progress?.percentage ?? 0 : 0;
  const collectiveHeadline = contest
    ? `${collectiveProgress} %`
    : initialLoading ? 'Lecture…' : progressUnavailable ? 'Indisponible' : 'En attente';
  const collectiveDetail = contest
    ? `${numberFormat.format(progress?.validatedAds ?? 0)} / ${numberFormat.format(contest.goalAds)} vidéos confirmées`
    : initialLoading ? 'Lecture du serveur…' : progressUnavailable ? 'Données indisponibles' : 'Aucun cycle actif';
  const cycleNumberLabel = contest
    ? `#${String(contest.cycleNumber).padStart(4, '0')}`
    : initialLoading ? '…' : '—';
  const cycleStatusLabel = contest
    ? 'Cycle actif'
    : initialLoading ? 'Lecture…' : progressUnavailable ? 'Indisponible' : 'Aucun cycle ouvert';
  const objectiveEyebrow = contest && !progress?.isComplete ? 'PROCHAIN OBJECTIF' : 'OBJECTIF DU CYCLE';
  const objectiveTitle = contest
    ? progress?.isComplete ? 'Cible collective atteinte' : 'Atteindre la cible collective'
      : initialLoading ? 'Chargement de l’objectif'
        : progressUnavailable ? 'Objectif indisponible' : 'Aucun objectif';
  const objectiveDetail = contest
    ? progress?.isComplete
      ? `${numberFormat.format(contest.goalAds)} vidéos confirmées par le serveur`
      : `${numberFormat.format(progress?.remainingAds ?? 0)} vidéos confirmées restantes`
    : initialLoading ? 'Lecture des données du cycle…'
      : progressUnavailable ? 'Données de cycle indisponibles' : 'Aucune cible fournie.';
  const personalStatusLabel = currentPersonal
    ? 'Cycle actuel'
    : memberState === 'loading' ? 'Lecture…'
      : memberState === 'anonymous' ? 'Visiteur'
        : memberState === 'unavailable' ? 'Indisponible' : 'Sans rang';

  const selectedTopicContent = selectedTopic === 'videos'
    ? {
      title: 'Découvrir les vidéos',
      status: providerCount > 0 ? 'Catalogue connecté' : 'Catalogue en attente',
      description: providerCount > 0
        ? 'Le catalogue est transmis par les fournisseurs configurés. Les validations et le suivi restent pilotés par le serveur.'
        : 'Aucun fournisseur publicitaire réel n’est connecté. Le lecteur reste désactivé; aucun visionnage ni gain n’est simulé.',
      href: '/app/gagner',
      action: 'Voir les vidéos',
      assistantTopic: 'video-unavailable' as const,
      assistantLabel: 'Pourquoi ?',
    }
    : selectedTopic === 'ranking'
      ? {
        title: 'Consulter le classement',
        status: rankingStatus,
        description: currentPersonal
          ? `Votre rang actuel est ${currentPersonal.position}, avec ${numberFormat.format(currentPersonal.validatedAds)} vidéo${currentPersonal.validatedAds === 1 ? '' : 's'} validée${currentPersonal.validatedAds === 1 ? '' : 's'} par le serveur.`
          : publicSynthetic
            ? 'Les rangs présentés dans cet aperçu sont clairement marqués comme synthétiques et ne représentent pas des membres réels.'
            : progressUnavailable
              ? 'Le service ne fournit pas de classement pour le moment. Aucun rang n’est fabriqué dans cette page.'
              : contest
                ? 'Consultez les résultats réellement transmis et les règles de période. Votre rang personnel n’apparaît qu’avec une session authentifiée.'
                : 'Aucun cycle ouvert n’est fourni par le serveur. Les règles restent consultables sans supposer de rang.',
        href: '/app/classement',
        action: 'Ouvrir le classement',
        assistantTopic: 'ranking-rules' as const,
        assistantLabel: 'Comprendre les règles',
      }
      : {
        title: 'Comprendre les récompenses',
        status: 'Barème indicatif · non financé',
        description: 'Le barème configuré et ses conditions sont consultables. Aucun montant n’est disponible ou dû et aucun versement n’est activé.',
        href: '/app/recompenses',
        action: 'Voir le barème',
        assistantTopic: 'reward-budget' as const,
        assistantLabel: 'Que signifie le barème ?',
      };

  return (
    <div className="home-page home-page--hub">
      <section className={`home-command-hero${publicSynthetic ? ' home-command-hero--synthetic' : ''}`} aria-labelledby="home-command-title">
        <OrbitalScene variant="dashboard" className="home-command-hero__scene" />
        <header className="home-command-hero__header">
          <Logo light />
          <SignalTag tone={publicSynthetic ? 'warning' : 'neutral'} dot>{publicSynthetic ? 'DÉMO SYNTHÉTIQUE' : 'PRÉ-LANCEMENT'}</SignalTag>
        </header>

        <div className="home-command-hero__copy">
          <h1 id="home-command-title">{profileName ? `Bonjour, ${profileName}.` : 'Bienvenue sur TAKECASH !'}</h1>
          <p>Suivez votre progression et le classement, confirmés par le serveur.</p>
          <Link className="button button--lime home-command-hero__cta" to="/app/gagner">Voir les vidéos <ArrowRight size={19} aria-hidden="true" /></Link>
        </div>

        <div className="home-command-stage">
          <span className="home-command-stage__glow" aria-hidden="true" />
          <img
            className="home-command-stage__asset"
            src="/assets/takecash-hero-orbit-cutout.webp"
            width={1024}
            height={1024}
            alt=""
            aria-hidden="true"
            decoding="async"
            fetchPriority="high"
          />
          <div className="home-command-progress" role="group" aria-label="Suivi du cycle et du compte">
            <div className="home-command-progress__ring">
              <ProgressRing
                value={contest ? progress?.validatedAds ?? 0 : null}
                max={contest?.goalAds ?? LEADERBOARD_GOAL_ADS}
                label="Progression collective du cycle"
                valueLabel={`${collectiveProgress} %`}
                emptyLabel={initialLoading ? '…' : '—'}
              />
            </div>
            <div className="home-command-progress__copy">
              <span>PROGRESSION DU CYCLE</span>
              <strong>{contest ? <><AnimatedNumber value={collectiveProgress} /> %</> : collectiveHeadline}</strong>
              <div
                className={`home-command-progress__rail${contest ? ' is-active' : ''}`}
                role={contest ? 'progressbar' : undefined}
                aria-label={contest ? 'Progression collective du cycle' : undefined}
                aria-valuemin={contest ? 0 : undefined}
                aria-valuemax={contest ? contest.goalAds : undefined}
                aria-valuenow={contest ? progress?.validatedAds ?? 0 : undefined}
                aria-valuetext={contest ? `${collectiveProgress} % de l’objectif` : undefined}
              ><span style={{ width: `${collectiveProgressPercentage}%` }} /></div>
              <small>{collectiveDetail}</small>
            </div>
          </div>
        </div>

        <div className="home-command-stats" role="group" aria-label="Indicateurs du compte et du cycle">
          <Link className="home-command-stat" to="/app/gagner" aria-label={`Vidéos confirmées : ${personalCount}. Ouvrir les vidéos`} aria-description={personalNote} title={personalNote}>
            <span className="home-command-stat__label">VIDÉOS</span>
            <strong>{currentPersonal ? <AnimatedNumber value={currentPersonal.validatedAds} /> : personalCount}</strong>
            <small>{currentPersonal ? 'confirmées' : personalStatusLabel}</small>
          </Link>
          <Link className="home-command-stat" to="/app/classement" aria-label={`Rang personnel : ${displayRank}. Ouvrir le classement`}>
            <span className="home-command-stat__label">RANG</span>
            <strong>{displayRank}</strong>
            <small>personnel</small>
          </Link>
          <Link className="home-command-stat" to="/app/classement" aria-label={`Cycle : ${cycleNumberLabel}. ${cycleStatusLabel}`}>
            <span className="home-command-stat__label">CYCLE</span>
            <strong>{cycleNumberLabel}</strong>
            <small>{contest ? 'actif' : initialLoading ? 'Lecture…' : progressUnavailable ? 'Indisponible' : 'Aucun cycle'}</small>
          </Link>
        </div>

        <article className="home-command-next" aria-label="Prochain objectif du cycle">
          <span className="home-command-next__icon"><Trophy size={20} aria-hidden="true" /></span>
          <div className="home-command-next__copy">
            <span className="home-command-next__eyebrow">{objectiveEyebrow}</span>
            <strong>{objectiveTitle}</strong>
            <small>{objectiveDetail}</small>
          </div>
          <button type="button" className="home-command-next__help" onClick={() => openAssistant('ranking-rules')} aria-label="Comprendre l’objectif du cycle"><ArrowRight size={19} aria-hidden="true" /></button>
        </article>

        <p className="home-command-integrity"><ShieldCheck size={16} aria-hidden="true" /> Aucune publicité, progression ni récompense n’est simulée.</p>
      </section>

      <Link className="home-discovery-link" to="/" aria-label="Ouvrir le parcours de découverte facultatif">
        <span><span className="home-discovery-link__step">PARCOURS FACULTATIF</span><strong>Explorer TAKECASH pas à pas</strong><small>Choisissez un sujet, consultez les règles puis ouvrez la rubrique utile.</small></span>
        <ArrowUpRight size={19} aria-hidden="true" />
      </Link>

      <section className="home-journey-panel" aria-labelledby="home-journey-title">
        <div className="home-journey-panel__heading">
          <div><span className="home-card-kicker">VOTRE PROCHAINE ÉTAPE</span><h2 id="home-journey-title">Choisissez une rubrique.</h2><p>La sélection met à jour ce résumé sans modifier vos données de compte.</p></div>
          <span className="home-journey-panel__step">CHOIX <span>{selectedStepNumber}</span> / 03</span>
        </div>
        <div className="home-journey-panel__layout">
          <div className="home-journey-options" role="group" aria-label="Choisir une rubrique pour voir son état et la prochaine action">
            <button type="button" className={`home-journey-option${selectedTopic === 'videos' ? ' is-selected' : ''}`} aria-pressed={selectedTopic === 'videos'} aria-controls="home-journey-detail" onClick={() => setSelectedTopic('videos')}>
              <span className="home-journey-option__number">01</span><span className="home-journey-option__copy"><strong>Vidéos</strong><small>{providerCount > 0 ? 'Catalogue connecté' : 'En attente d’un fournisseur'}</small></span><Video size={19} aria-hidden="true" />
            </button>
            <button type="button" className={`home-journey-option${selectedTopic === 'ranking' ? ' is-selected' : ''}`} aria-pressed={selectedTopic === 'ranking'} aria-controls="home-journey-detail" onClick={() => setSelectedTopic('ranking')}>
              <span className="home-journey-option__number">02</span><span className="home-journey-option__copy"><strong>Classement</strong><small>{rankingStatus}</small></span><Trophy size={19} aria-hidden="true" />
            </button>
            <button type="button" className={`home-journey-option${selectedTopic === 'rewards' ? ' is-selected' : ''}`} aria-pressed={selectedTopic === 'rewards'} aria-controls="home-journey-detail" onClick={() => setSelectedTopic('rewards')}>
              <span className="home-journey-option__number">03</span><span className="home-journey-option__copy"><strong>Récompenses</strong><small>Barème indicatif</small></span><Gift size={19} aria-hidden="true" />
            </button>
          </div>
          <article className="home-journey-detail" id="home-journey-detail" aria-live="polite">
            <div className="home-journey-detail__top"><span className="home-journey-detail__icon">{selectedTopic === 'videos' ? <Video size={20} /> : selectedTopic === 'ranking' ? <Trophy size={20} /> : <Gift size={20} />}</span><SignalTag tone={selectedTopic === 'videos' && providerCount === 0 ? 'warning' : 'neutral'} dot>{selectedTopicContent.status}</SignalTag></div>
            <div><span className="home-card-kicker">RUBRIQUE SÉLECTIONNÉE</span><h3>{selectedTopicContent.title}</h3><p>{selectedTopicContent.description}</p></div>
            <div className="home-journey-detail__actions"><Link className="button button--lime" to={selectedTopicContent.href}>{selectedTopicContent.action} <ArrowRight size={16} /></Link><button type="button" className="home-journey-detail__help" onClick={() => openAssistant(selectedTopicContent.assistantTopic)}>{selectedTopicContent.assistantLabel}</button></div>
          </article>
        </div>
      </section>

      <section className="home-insight-grid" aria-label="Aperçus du classement réel et du barème configuré">
        <article className="home-ranking-preview" aria-labelledby="home-ranking-title">
          <header className="home-insight-heading"><span className="home-insight-heading__icon"><Trophy size={19} /></span><span><small>{publicSynthetic ? 'APERÇU · SYNTHÉTIQUE' : 'RÉSULTATS SERVEUR'}</small><h2 id="home-ranking-title">Classement</h2></span><Link to="/app/classement" aria-label="Ouvrir le classement complet">Tout voir <ArrowRight size={15} /></Link></header>
          {initialLoading ? <p className="home-insight-state" role="status">Lecture des résultats du serveur… Aucun rang n’est affiché avant la réponse du serveur.</p>
            : progressUnavailable ? <p className="home-insight-state" role="status">Classement indisponible. Aucun rang n’est supposé.</p>
              : rankPreview.length ? <ol className="home-ranking-list">{rankPreview.map((row) => <li key={row.position}><Link className="home-ranking-row" to="/app/classement" aria-label={`Consulter le rang ${row.position}, ${row.pseudonym}, ${numberFormat.format(row.validatedAds)} vidéos validées`}><span className="home-ranking-row__position">{String(row.position).padStart(2, '0')}</span><strong>{row.pseudonym}</strong><span className="home-ranking-row__count">{numberFormat.format(row.validatedAds)} vidéos</span><ArrowUpRight size={16} aria-hidden="true" /></Link></li>)}</ol>
                : <p className="home-insight-state">{contest ? 'Aucun rang public n’est transmis pour ce cycle.' : 'Aucun cycle ouvert ni rang reçu dans les données.'}</p>}
          <p className="home-insight-footnote">{publicSynthetic ? 'Chaque rang visible est une donnée fictive de démonstration.' : 'Seules les lignes renvoyées par le service sont affichées.'}</p>
        </article>

        <article className="home-reward-preview" aria-labelledby="home-reward-title">
          <header className="home-insight-heading"><span className="home-insight-heading__icon"><Gift size={19} /></span><span><small>BARÈME CONFIGURÉ</small><h2 id="home-reward-title">Récompenses</h2></span><SignalTag tone="warning">Non financé</SignalTag></header>
          <div className="home-reward-preview__amount"><strong>{euro(getPrizeForRank(1))}</strong><span>Rang 1 · montant théorique</span></div>
          <p>Montant indicatif issu du barème existant; il n’est ni financé, ni dû, ni disponible pour un retrait.</p>
          <Link className="home-reward-preview__link" to="/app/recompenses">Consulter les conditions <ArrowRight size={16} /></Link>
        </article>
      </section>

      {error && <p className="home-status-note" role="status"><CircleAlert size={16} />{data ? ' Mise à jour du service indisponible; les dernières données reçues sont conservées.' : ' Le classement est momentanément indisponible.'}</p>}
    </div>
  );
}
