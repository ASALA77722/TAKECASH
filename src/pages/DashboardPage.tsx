import { useEffect, useState } from 'react';
import { ArrowRight, ArrowUpRight, CircleAlert, Gift, ShieldCheck, Trophy, Video } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLocalAssistant } from '../components/LocalAssistant';
import { ProgressTrack, SignalTag } from '../components/PlatformUI';
import { AnimatedNumber } from '../components/AnimatedNumber';
import { calculateProgress, LEADERBOARD_GOAL_ADS } from '../domain/leaderboard';
import { providers } from '../data/providers';
import { ApiError, apiRequest } from '../lib/api';
import { usePublicLeaderboard } from '../hooks/usePublicLeaderboard';

type AccountSummary = { id: string; pseudonym: string | null; role: 'member' | 'admin' };
type PersonalLeaderboardResponse = {
  current: { cycleNumber: number } | null;
  currentUser: { position: number; pseudonym: string; validatedAds: number } | null;
};
type PersonalState = 'loading' | 'anonymous' | 'ready' | 'unavailable';

const numberFormat = new Intl.NumberFormat('fr-FR');

export function DashboardPage() {
  const syntheticPreview = import.meta.env.VITE_SYNTHETIC_PREVIEW === 'true';
  const openAssistant = useLocalAssistant();
  const { data, loading, error } = usePublicLeaderboard();
  const [personal, setPersonal] = useState<PersonalLeaderboardResponse['currentUser']>(null);
  const [memberState, setMemberState] = useState<PersonalState>('loading');
  const [profileName, setProfileName] = useState('');

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const session = await apiRequest<{ user: AccountSummary | null }>('/auth/me');
        if (!active) return;
        if (!session.user) {
          setMemberState('anonymous');
          return;
        }
        if (!syntheticPreview) setProfileName(session.user.pseudonym?.trim() ?? '');
        const ranking = await apiRequest<PersonalLeaderboardResponse>('/leaderboard/current');
        if (!active) return;
        setPersonal(ranking.currentUser ?? null);
        setMemberState('ready');
      } catch (requestError) {
        if (!active) return;
        setMemberState(requestError instanceof ApiError && requestError.status === 401 ? 'anonymous' : 'unavailable');
      }
    })();
    return () => { active = false; };
  }, [syntheticPreview]);

  const contest = data?.current ?? null;
  const progress = contest ? calculateProgress(contest.validatedAds, contest.goalAds) : null;
  const progressLoading = loading && !data;
  const progressUnavailable = !loading && !data;
  const displayRank = memberState === 'ready' && personal ? `#${personal.position}` : memberState === 'loading' ? '…' : '—';
  const rankDetail = syntheticPreview
    ? 'Aucune position de compte dans l’aperçu'
    : memberState === 'anonymous' ? 'Aucune session membre'
      : memberState === 'unavailable' ? 'Classement du compte indisponible'
        : personal ? `${numberFormat.format(personal.validatedAds)} vidéos validées` : 'Aucune position enregistrée';
  const providerCount = providers.length;

  return (
    <div className="home-page home-page--hub">
      <header className="home-heading">
        <div><span className="home-eyebrow"><span /> {syntheticPreview ? 'APERÇU SYNTHÉTIQUE' : 'ESPACE TAKECASH'}</span><h1>{profileName ? `Bonjour, ${profileName}.` : 'Une prochaine étape, à votre rythme.'}</h1><p>Vidéos, classement et règles — sans chiffres ni opérations inventés.</p></div>
        <SignalTag tone={syntheticPreview ? 'warning' : 'neutral'} dot>{syntheticPreview ? 'Démo · lecture seule' : 'Pré-lancement'}</SignalTag>
      </header>

      <Link className="home-discovery-link" to="/" aria-label="Revenir à la découverte guidée TAKECASH"><span><span className="home-discovery-link__step">GUIDE RAPIDE</span><strong>Reprendre la découverte guidée</strong><small>Choisissez un sujet, consultez les règles, puis ouvrez la rubrique utile.</small></span><ArrowUpRight size={18} aria-hidden="true" /></Link>

      <section className="dashboard-hub-grid" aria-label="Accès aux vidéos et progression">
        <article className="dashboard-video-card">
          <div className="dashboard-video-card__top"><span className="dashboard-video-card__mark"><Video size={18} /></span><SignalTag tone="warning" dot>{providerCount} fournisseur connecté{providerCount === 1 ? '' : 's'}</SignalTag></div>
          <span className="video-panel-kicker">ESPACE VIDÉOS</span>
          <h2>Aucune vidéo disponible</h2>
          <p>Le catalogue s’ouvrira lorsqu’un fournisseur publicitaire réel sera opérationnel.</p>
          <div className="dashboard-video-card__actions"><Link className="button button--lime" to="/app/gagner">Ouvrir Vidéos <ArrowRight size={15} /></Link><button type="button" onClick={() => openAssistant('video-unavailable')}>Pourquoi ?</button></div>
          <span className="dashboard-video-card__note"><ShieldCheck size={14} /> Aucun visionnage ou gain n’est simulé.</span>
        </article>

        <section className="home-progress-card home-progress-card--compact" aria-labelledby="home-progress-title">
          <div className="home-progress-card__top"><span className="home-progress-card__icon"><Trophy size={17} /></span><SignalTag tone={syntheticPreview ? 'warning' : progressUnavailable ? 'neutral' : 'positive'} dot>{syntheticPreview ? 'COMPTEUR FICTIF' : progressUnavailable ? 'INDISPONIBLE' : contest ? 'SERVEUR' : 'EN ATTENTE'}</SignalTag></div>
          <div className="home-progress-card__copy"><span className="home-card-kicker">OBJECTIF COLLECTIF</span><h2 id="home-progress-title">{contest ? `Cycle #${String(contest.cycleNumber).padStart(4, '0')}` : 'Objectif prévu'}</h2></div>
          <div className="home-progress-card__value"><strong>{progressLoading ? '…' : contest ? <AnimatedNumber value={progress?.validatedAds ?? 0} /> : '—'}</strong><span>{contest ? `/ ${numberFormat.format(contest.goalAds)} vidéos` : `${numberFormat.format(LEADERBOARD_GOAL_ADS)} vidéos prévues`}</span></div>
          <ProgressTrack value={contest ? progress?.validatedAds ?? 0 : null} max={contest?.goalAds ?? LEADERBOARD_GOAL_ADS} label={contest ? 'Progression du cycle' : progressLoading ? 'Lecture du cycle' : progressUnavailable ? 'Progression indisponible' : 'Aucun cycle actif'} valueLabel={contest ? `${progress?.roundedPercentage ?? 0} %` : progressLoading ? 'Lecture…' : progressUnavailable ? 'Indisponible' : 'En attente'} />
          <p className="home-progress-card__note">{syntheticPreview ? 'Donnée de démonstration synthétique; aucune vidéo réelle ne l’alimente.' : error ? 'Aucune valeur locale ne remplace les données du service.' : contest ? 'Seules les validations confirmées côté serveur comptent.' : 'Aucun cycle actif ne fournit de progression.'}</p>
        </section>
      </section>

      <section className="home-shortcut-grid home-shortcut-grid--hub" aria-label="Autres rubriques">
        <Link className="home-shortcut-card home-shortcut-card--rank" to="/app/classement"><span className="home-shortcut-card__icon"><Trophy size={19} /></span><span className="home-shortcut-card__body"><small>CLASSEMENT</small><strong>{displayRank}</strong><span>{rankDetail}</span></span><ArrowUpRight className="home-shortcut-card__arrow" size={17} /></Link>
        <Link className="home-shortcut-card home-shortcut-card--rewards" to="/app/recompenses"><span className="home-shortcut-card__icon"><Gift size={19} /></span><span className="home-shortcut-card__body"><small>RÉCOMPENSES</small><strong>Aucune disponible</strong><span>Barème indicatif · non financé</span></span><ArrowUpRight className="home-shortcut-card__arrow" size={17} /></Link>
      </section>

      {(memberState === 'unavailable' || (error && !data)) && <p className="home-status-note" role="status"><CircleAlert size={15} /> Les données du service sont momentanément indisponibles.</p>}
    </div>
  );
}
