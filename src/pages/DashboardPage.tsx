import { useEffect, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  CircleAlert,
  Gift,
  LockKeyhole,
  ShieldCheck,
  Trophy,
  UserRound,
  Video,
  WalletCards,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { AnimatedNumber } from '../components/AnimatedNumber';
import { ProgressTrack, SignalTag } from '../components/PlatformUI';
import { calculateProgress, LEADERBOARD_GOAL_ADS, REWARD_WINNER_COUNT } from '../domain/leaderboard';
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
    ? personal ? `${numberFormat.format(personal.validatedAds)} vidéos · donnée fictive` : 'Position synthétique indisponible'
    : memberState === 'anonymous' ? 'Aucune session membre'
      : memberState === 'unavailable' ? 'Classement du compte indisponible'
        : personal ? `${numberFormat.format(personal.validatedAds)} vidéos validées` : 'Aucune position enregistrée';

  return (
    <div className="home-page">
      <header className="home-heading">
        <div>
          <span className="home-eyebrow"><span /> {syntheticPreview ? 'APERÇU TAKECASH' : 'ESPACE MEMBRE'}</span>
          <h1>{profileName ? `Bonjour, ${profileName}.` : 'Ton espace, sans détour.'}</h1>
          <p>Les repères essentiels, sans promesse ni chiffre inventé.</p>
        </div>
        <SignalTag tone={syntheticPreview ? 'warning' : 'neutral'} dot>{syntheticPreview ? 'Données fictives' : 'Pré-lancement'}</SignalTag>
      </header>

      <section className="home-hero-grid" aria-label="Solde et progression">
        <article className="home-balance-card">
          <div className="home-balance-card__top">
            <span><WalletCards size={17} /> SOLDE DISPONIBLE</span>
            <span className="home-balance-card__badge"><LockKeyhole size={13} /> NON ACTIVÉ</span>
          </div>
          <div className="home-balance-card__main">
            <p>Ton solde</p>
            <strong>— <small>€</small></strong>
            <span>Pas de solde utilisateur fourni par cette version.</span>
          </div>
          <div className="home-balance-card__actions">
            <Link className="home-video-cta" to="/app/gagner"><Video size={17} /> Ouvrir les vidéos <ArrowRight size={16} /></Link>
            <Link className="home-balance-card__link" to="/app/portefeuille">Détails du portefeuille <ArrowUpRight size={14} /></Link>
          </div>
          <div className="home-balance-card__foot"><ShieldCheck size={14} /> Le tiret ne signifie pas zéro. Aucun paiement n’est activé.</div>
          <span className="home-balance-card__orb" aria-hidden="true" />
        </article>

        <article className="home-progress-card">
          <div className="home-progress-card__top">
            <span className="home-progress-card__icon"><Video size={17} /></span>
            <SignalTag tone={syntheticPreview ? 'warning' : progressUnavailable ? 'neutral' : 'positive'} dot>
              {syntheticPreview ? 'FICTIF' : progressUnavailable ? 'INDISPONIBLE' : contest ? 'CYCLE SERVEUR' : 'EN ATTENTE'}
            </SignalTag>
          </div>
          <div className="home-progress-card__copy">
            <span className="home-card-kicker">PROGRESSION VIDÉO</span>
            <h2>{contest ? `Cycle #${String(contest.cycleNumber).padStart(4, '0')}` : 'Objectif du cycle'}</h2>
          </div>
          <div className="home-progress-card__value">
            <strong>{progressLoading ? '…' : contest ? <AnimatedNumber value={progress?.validatedAds ?? 0} /> : '—'}</strong>
            <span>/ {numberFormat.format(contest?.goalAds ?? LEADERBOARD_GOAL_ADS)} vidéos</span>
          </div>
          <ProgressTrack
            value={contest ? progress?.validatedAds ?? 0 : null}
            max={contest?.goalAds ?? LEADERBOARD_GOAL_ADS}
            label="Progression du cycle"
            valueLabel={contest ? `${progress?.roundedPercentage ?? 0} %` : progressLoading ? 'Lecture…' : 'En attente'}
          />
          <p className="home-progress-card__note">
            {syntheticPreview
              ? 'Compteur de démonstration uniquement; aucune vidéo réelle n’a été vue ou comptée.'
              : error ? 'Le service ne répond pas. Aucun compteur local n’est substitué.'
                : contest ? 'Seules les validations confirmées côté serveur peuvent compter.'
                  : 'Aucun cycle actif ne fournit de progression.'}
          </p>
        </article>
      </section>

      <section className="home-shortcut-grid" aria-label="Classement et récompenses">
        <Link className="home-shortcut-card home-shortcut-card--rank" to="/app/classement">
          <span className="home-shortcut-card__icon"><Trophy size={19} /></span>
          <span className="home-shortcut-card__body"><small>TON CLASSEMENT</small><strong>{displayRank}</strong><span>{rankDetail}</span></span>
          <ArrowUpRight className="home-shortcut-card__arrow" size={17} />
        </Link>
        <Link className="home-shortcut-card home-shortcut-card--rewards" to="/app/recompenses">
          <span className="home-shortcut-card__icon"><Gift size={19} /></span>
          <span className="home-shortcut-card__body"><small>RÉCOMPENSES</small><strong>Aucune disponible</strong><span>{numberFormat.format(REWARD_WINNER_COUNT)} places au barème · non financé</span></span>
          <ArrowUpRight className="home-shortcut-card__arrow" size={17} />
        </Link>
      </section>

      {(memberState === 'unavailable' || (error && !data)) && (
        <p className="home-status-note" role="status"><CircleAlert size={15} /> Les données du service sont momentanément indisponibles.</p>
      )}
      {syntheticPreview && <p className="home-integrity-note"><UserRound size={14} /> Ce profil, ce rang et ce compteur sont des fixtures synthétiques. Aucun compte réel n’est connecté.</p>}
    </div>
  );
}
