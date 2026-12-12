import { useEffect, useState } from 'react';
import { ArrowRight, BadgeCheck, CircleAlert, ShieldCheck, Trophy, Video } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLocalAssistant } from '../components/LocalAssistant';
import { OrbitalScene } from '../components/OrbitalScene';
import { VideoPlayerSurface } from '../components/VideoPlayerSurface';
import { Logo } from '../components/UI';
import { SignalTag } from '../components/PlatformUI';
import { providers } from '../data/providers';
import { ApiError, apiRequest } from '../lib/api';

type AccountSummary = { id: string; pseudonym: string | null; role: 'member' | 'admin' };
type PersonalLeaderboardResponse = {
  current: { cycleNumber: number } | null;
  currentUser: { position: number; pseudonym: string; validatedAds: number } | null;
};
type MemberSummary = {
  pseudonym: string;
  cycleNumber: number | null;
  position: number | null;
  validatedAds: number | null;
};
type MemberState = 'loading' | 'anonymous' | 'ready' | 'unavailable';

const numberFormat = new Intl.NumberFormat('fr-FR');

export function DashboardPage() {
  const syntheticPreview = import.meta.env.VITE_SYNTHETIC_PREVIEW === 'true';
  const openAssistant = useLocalAssistant();
  const [memberState, setMemberState] = useState<MemberState>(syntheticPreview ? 'anonymous' : 'loading');
  const [member, setMember] = useState<MemberSummary | null>(null);
  const providerCount = providers.length;

  useEffect(() => {
    if (syntheticPreview) return undefined;
    let active = true;

    void (async () => {
      try {
        const session = await apiRequest<{ user: AccountSummary | null }>('/auth/me');
        if (!active) return;
        if (!session.user) {
          setMember(null);
          setMemberState('anonymous');
          return;
        }

        try {
          const ranking = await apiRequest<PersonalLeaderboardResponse>('/leaderboard/current');
          if (!active) return;
          setMember({
            pseudonym: session.user.pseudonym?.trim() ?? '',
            cycleNumber: ranking.current?.cycleNumber ?? null,
            position: ranking.currentUser?.position ?? null,
            validatedAds: ranking.currentUser?.validatedAds ?? null,
          });
          setMemberState('ready');
        } catch {
          if (!active) return;
          setMember({ pseudonym: session.user.pseudonym?.trim() ?? '', cycleNumber: null, position: null, validatedAds: null });
          setMemberState('unavailable');
        }
      } catch (requestError) {
        if (!active) return;
        setMember(null);
        setMemberState(requestError instanceof ApiError && requestError.status === 401 ? 'anonymous' : 'unavailable');
      }
    })();

    return () => { active = false; };
  }, [syntheticPreview]);

  const personalRank = memberState === 'ready' && member?.position !== null && member?.position !== undefined;
  const personalVideos = memberState === 'ready' && member?.validatedAds !== null && member?.validatedAds !== undefined;
  const hasPersonalStats = personalRank || personalVideos;

  return (
    <div className="home-page home-page--audit">
      <section className="home-audit-hero" aria-labelledby="home-audit-title">
        <header className="home-audit-hero__header">
          <Logo light />
          <SignalTag tone={syntheticPreview ? 'warning' : 'neutral'} dot>
            {syntheticPreview ? 'DÉMO SYNTHÉTIQUE' : 'DONNÉES SERVEUR'}
          </SignalTag>
        </header>
        <div className="home-audit-hero__copy">
          <span className="home-audit-hero__kicker"><i aria-hidden="true" /> VOTRE ESPACE, VOS DONNÉES</span>
          <h1 id="home-audit-title">Ce qui compte est confirmé.</h1>
          <p>Les annonces restent indisponibles tant qu’aucune offre n’est reliée. Les activités personnelles ne s’affichent qu’après réponse authentifiée du serveur.</p>
          <Link className="home-audit-hero__cta" to="/app/gagner"><Video size={17} aria-hidden="true" /> Voir l’état du catalogue <ArrowRight size={17} aria-hidden="true" /></Link>
        </div>
        <div className="home-audit-hero__visual" role="img" aria-label="Symbole Play tridimensionnel entouré de trois orbites animées">
          <OrbitalScene variant="landing" className="home-audit-hero__scene" />
        </div>
        <div className="home-audit-hero__visual-note"><ShieldCheck size={15} aria-hidden="true" /><span>La validation ne vient jamais d’une animation du navigateur.</span></div>
      </section>

      {hasPersonalStats ? (
        <section className="home-personal-stats" aria-label="Données personnelles reçues du serveur">
          {personalVideos && <article className="home-personal-stat"><span className="home-personal-stat__icon"><BadgeCheck size={17} aria-hidden="true" /></span><span className="home-personal-stat__label">VIDÉOS VALIDÉES</span><strong>{numberFormat.format(member!.validatedAds!)}</strong><small>Cycle actuel · données serveur</small></article>}
          {personalRank && <article className="home-personal-stat"><span className="home-personal-stat__icon home-personal-stat__icon--rank"><Trophy size={17} aria-hidden="true" /></span><span className="home-personal-stat__label">CLASSEMENT PERSONNEL</span><strong>#{numberFormat.format(member!.position!)}</strong><small>{member?.cycleNumber ? `Cycle #${String(member.cycleNumber).padStart(4, '0')} · serveur` : 'Position reçue du serveur'}</small></article>}
        </section>
      ) : (
        <div className={`home-personal-state home-personal-state--${memberState}`} role={memberState === 'loading' || memberState === 'unavailable' ? 'status' : undefined}>
          {memberState === 'loading' ? <><span className="home-personal-state__pulse" aria-hidden="true" /> Lecture des données personnelles côté serveur…</>
            : memberState === 'anonymous' ? <><ShieldCheck size={16} aria-hidden="true" />{syntheticPreview ? 'Les données personnelles sont masquées dans cet aperçu synthétique.' : 'Aucune session membre reliée. Connectez-vous pour consulter votre suivi personnel.'}</>
              : <><CircleAlert size={16} aria-hidden="true" /> Suivi personnel indisponible; aucune donnée locale ne le remplace.</>}
        </div>
      )}

      <section className="home-audit-catalog" aria-labelledby="home-audit-catalog-title">
        <div className="home-audit-section-heading"><div><span className="home-audit-section-kicker">AUCUNE OFFRE SUPPOSÉE</span><h2 id="home-audit-catalog-title">Catalogue vidéo</h2><p>Les publicités n’apparaîtront qu’après confirmation réelle de leur disponibilité.</p></div></div>
        <VideoPlayerSurface availability="unknown" providerCount={providerCount} onAsk={openAssistant} />
      </section>

      <nav className="home-audit-destinations" aria-label="Autres rubriques">
        <Link to="/app/classement"><span className="home-audit-destinations__icon"><Trophy size={17} aria-hidden="true" /></span><span><strong>Classement</strong><small>Consulter les résultats reçus</small></span><ArrowRight size={16} aria-hidden="true" /></Link>
        <Link to="/app/recompenses"><span className="home-audit-destinations__icon"><BadgeCheck size={17} aria-hidden="true" /></span><span><strong>Récompenses</strong><small>Barème indicatif, non financé</small></span><ArrowRight size={16} aria-hidden="true" /></Link>
      </nav>

      <p className="home-audit-integrity"><ShieldCheck size={15} aria-hidden="true" /> Les chiffres ne sont affichés qu’à partir des données personnelles reçues et validées côté serveur.</p>
    </div>
  );
}
