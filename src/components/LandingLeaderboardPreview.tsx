import { usePublicLeaderboard } from '../hooks/usePublicLeaderboard';
import { Link } from 'react-router-dom';
import { ArrowRight, CircleAlert, Crown, Medal, ShieldCheck, Trophy } from 'lucide-react';

const validatedCount = new Intl.NumberFormat('fr-FR');

/** The homepage preview only reflects verified, non-synthetic rows from the public service. */
export function LandingLeaderboardPreview() {
  const { data, loading, error } = usePublicLeaderboard();
  const syntheticPreview = data?.syntheticPreview === true;
  const topThree = !syntheticPreview && data?.current
    ? [...data.rows]
      .filter((row) => row.position >= 1 && row.position <= 3)
      .sort((left, right) => left.position - right.position)
    : [];
  const current = !syntheticPreview ? data?.current ?? null : null;

  let stateMessage: string | null = null;
  let stateTone = 'loading';
  if (syntheticPreview) {
    stateMessage = 'Les lignes de démonstration ne sont pas affichées comme des résultats réels.';
    stateTone = 'preview';
  } else if (loading && !data) {
    stateMessage = 'Lecture du classement en cours. Aucun rang ne sera affiché avant la réponse du service.';
  } else if (!data) {
    stateMessage = error
      ? 'Le classement est momentanément indisponible; aucun pseudo ni rang n’est supposé.'
      : 'Aucune donnée de classement n’est disponible pour le moment.';
    stateTone = 'unavailable';
  } else if (!current) {
    stateMessage = 'Aucun cycle actif n’est fourni. Les positions sont masquées en attendant des données officielles.';
    stateTone = 'unavailable';
  } else if (!topThree.length) {
    stateMessage = 'Aucune position de tête n’est fournie pour le cycle actuel.';
    stateTone = 'unavailable';
  }

  return (
    <section className="premium-rank-section" id="classement" aria-labelledby="premium-rank-title">
      <div className="premium-section-heading">
        <div>
          <span className="premium-section-kicker"><Trophy size={14} aria-hidden="true" /> CLASSEMENT · SOURCE PUBLIQUE</span>
          <h2 id="premium-rank-title">Les premières places, sans rangs inventés.</h2>
          <p>Seuls les pseudos et compteurs réellement reçus du service apparaissent ici. Aucun montant de gain n’est affiché.</p>
        </div>
        <Link className="premium-text-link" to="/app/classement">Consulter le classement <ArrowRight size={16} aria-hidden="true" /></Link>
      </div>

      {current && topThree.length > 0 ? (
        <>
          <div className="premium-rank-meta" role="status">
            <span className="premium-rank-meta__signal" aria-hidden="true" />
            <span>Cycle #{String(current.cycleNumber).padStart(4, '0')}</span>
            <span>{current.phase === 'provisional' ? 'Résultats provisoires · revue humaine' : current.phase === 'finalized' ? 'Cycle finalisé' : 'Résultats fournis par le service'}</span>
          </div>
          <ol className={`premium-rank-list premium-rank-list--${topThree.length}`} aria-label="Trois premières positions du classement public">
            {topThree.map((row) => (
              <li className={`premium-rank-card premium-rank-card--${row.position}`} key={`${row.position}-${row.pseudonym}`}>
                <span className="premium-rank-card__medal" aria-hidden="true">
                  {row.position === 1 ? <Crown size={17} /> : <Medal size={17} />}
                </span>
                <span className="premium-rank-card__position">{String(row.position).padStart(2, '0')}</span>
                <span className="premium-rank-card__identity">
                  <small>{row.position === 1 ? 'PREMIÈRE PLACE' : `${row.position}E PLACE`}</small>
                  <strong>{row.pseudonym}</strong>
                </span>
                <span className="premium-rank-card__count">
                  <strong>{validatedCount.format(row.validatedAds)}</strong>
                  <small>vidéos validées</small>
                </span>
              </li>
            ))}
          </ol>
          <p className="premium-rank-footnote"><ShieldCheck size={14} aria-hidden="true" /> Activités comptées côté serveur. Un rang ne confirme ni financement, ni paiement, ni revenu disponible.</p>
          {error && <p className="premium-rank-stale" role="status"><CircleAlert size={14} aria-hidden="true" /> Mise à jour indisponible; les dernières données reçues restent affichées.</p>}
        </>
      ) : (
        <div className={`premium-rank-state premium-rank-state--${stateTone}`} role="status">
          <span className="premium-rank-state__icon" aria-hidden="true">{stateTone === 'unavailable' ? <CircleAlert size={17} /> : <ShieldCheck size={17} />}</span>
          <p>{stateMessage}</p>
          {stateTone !== 'loading' && <Link to="/app/classement">Voir l’état du classement <ArrowRight size={14} aria-hidden="true" /></Link>}
        </div>
      )}
    </section>
  );
}
