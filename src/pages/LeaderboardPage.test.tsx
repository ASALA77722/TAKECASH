import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const useLeaderboard = vi.hoisted(() => vi.fn());
vi.mock('../hooks/usePublicLeaderboard', () => ({ usePublicLeaderboard: useLeaderboard }));

import { filterRankingRows, LeaderboardPage, sortRankingRows } from './LeaderboardPage';

const sampleRows = [
  { position: 3, pseudonym: 'Étoile', validatedAds: 90, rewardCents: 2800 },
  { position: 1, pseudonym: 'Camille', validatedAds: 130, rewardCents: 10500 },
  { position: 2, pseudonym: 'Aube', validatedAds: 110, rewardCents: 5250 },
];

function renderPage() {
  return renderToStaticMarkup(<MemoryRouter><LeaderboardPage /></MemoryRouter>);
}

describe('états publics du classement', () => {
  beforeEach(() => useLeaderboard.mockReset());

  it('distingue le chargement initial d’un cycle vide', () => {
    useLeaderboard.mockReturnValue({ data: null, loading: true, error: '' });
    const markup = renderPage();

    expect(markup).toContain('CLASSEMENT · CHARGEMENT');
    expect(markup).toContain('Lecture des résultats.');
    expect(markup).toContain('Aucun rang n’est affiché avant la réponse du serveur.');
    expect(markup).not.toContain('AUCUN CYCLE OUVERT');
  });

  it('signale l’indisponibilité initiale sans inventer de décompte', () => {
    useLeaderboard.mockReturnValue({ data: null, loading: false, error: 'API indisponible' });
    const markup = renderPage();

    expect(markup).toContain('Résultats indisponibles.');
    expect(markup).toContain('API indisponible');
    expect(markup).toContain('Aucun participant ni cycle n’est supposé.');
    expect(markup).not.toContain('0 participant');
    expect(markup).not.toContain('AUCUN CYCLE OUVERT');
  });

  it('n’annonce l’absence de cycle qu’après une réponse serveur confirmée', () => {
    useLeaderboard.mockReturnValue({
      data: { current: null, rows: [], history: [] },
      loading: false,
      error: '',
    });
    const markup = renderPage();

    expect(markup).toContain('AUCUN CYCLE OUVERT');
    expect(markup).toContain('Le classement n’est pas actif.');
    expect(markup).toContain('Aucune progression ni participant réel n’est affiché sans données de cycle servies.');
    expect(markup).not.toContain('0 cycle');
  });

  it('marque explicitement les rangs synthétiques dans la page classement', () => {
    useLeaderboard.mockReturnValue({
      data: { current: null, rows: [], history: [], syntheticPreview: true },
      loading: false,
      error: '',
    });
    const markup = renderPage();

    expect(markup).toContain('Données 100 % synthétiques — démonstration.');
    expect(markup).toContain('ranking-orbit-hero__visual');
    expect(markup).toContain('Chaque pseudo et compteur est fictif.');
    expect(markup).toContain('Aucun participant n’est présent dans les données de cette période.');
  });

  it('filtre les pseudos sans sensibilité aux majuscules ni altérer la source', () => {
    const filtered = filterRankingRows(sampleRows, 'ÉTO');

    expect(filtered.map((row) => row.pseudonym)).toEqual(['Étoile']);
    expect(sampleRows).toHaveLength(3);
    expect(filterRankingRows(sampleRows, '   ')).toBe(sampleRows);
  });

  it('affiche un premier lot de rangs puis conserve le reste accessible', () => {
    const rows = Array.from({ length: 25 }, (_, index) => ({
      position: index + 1,
      pseudonym: `Membre ${index + 1}`,
      validatedAds: 100 - index,
      rewardCents: 5000 - index,
    }));
    useLeaderboard.mockReturnValue({
      data: {
        current: {
          id: 'cycle-7', cycleNumber: 7, goalAds: 1_500_000, validatedAds: 15_420,
          phase: 'active', startedAt: '2026-01-01T00:00:00.000Z', targetReachedAt: null,
          reviewEndsAt: null, finalizedAt: null,
        },
        rows,
        history: [],
        syntheticPreview: true,
      },
      loading: false,
      error: '',
    });
    const markup = renderPage();

    expect(markup.match(/class="lb-mobile-rank"/g)).toHaveLength(10);
    expect(markup).toContain('Affichage de 10 sur 25 résultats.');
    expect(markup).toContain('Afficher les 10 rangs suivants');
    expect(markup).toContain('Voir les premières places');
  });

  it('trie par vidéos validées ou pseudo en conservant un résultat stable', () => {
    expect(sortRankingRows(sampleRows, 'videos').map((row) => row.pseudonym)).toEqual(['Camille', 'Aube', 'Étoile']);
    expect(sortRankingRows(sampleRows, 'name').map((row) => row.pseudonym)).toEqual(['Aube', 'Camille', 'Étoile']);
    expect(sampleRows.map((row) => row.pseudonym)).toEqual(['Étoile', 'Camille', 'Aube']);
  });
});
