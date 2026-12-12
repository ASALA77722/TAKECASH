import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const useLeaderboard = vi.hoisted(() => vi.fn());
vi.mock('../hooks/usePublicLeaderboard', () => ({ usePublicLeaderboard: useLeaderboard }));

import { LandingLeaderboardPreview } from './LandingLeaderboardPreview';

const contest = {
  id: 'cycle-real-8',
  cycleNumber: 8,
  goalAds: 1200,
  validatedAds: 384,
  phase: 'active' as const,
  startedAt: '2026-11-01T00:00:00.000Z',
  targetReachedAt: null,
  reviewEndsAt: null,
  finalizedAt: null,
};

function renderPreview() {
  return renderToStaticMarkup(<MemoryRouter><LandingLeaderboardPreview /></MemoryRouter>);
}

describe('aperçu réel du classement sur l’accueil', () => {
  beforeEach(() => useLeaderboard.mockReset());

  it('utilise seulement les trois premières lignes servies et ne montre aucun montant', () => {
    useLeaderboard.mockReturnValue({
      data: {
        current: contest,
        rows: [
          { position: 3, pseudonym: 'Aube', validatedAds: 38, rewardCents: 50_000 },
          { position: 4, pseudonym: 'Rivière', validatedAds: 22, rewardCents: 25_000 },
          { position: 1, pseudonym: 'Camille', validatedAds: 61, rewardCents: 100_000 },
          { position: 2, pseudonym: 'Noor', validatedAds: 49, rewardCents: 75_000 },
        ],
        history: [],
      },
      loading: false,
      error: '',
    });
    const markup = renderPreview();

    expect(markup).toContain('Camille');
    expect(markup).toContain('Noor');
    expect(markup).toContain('Aube');
    expect(markup).not.toContain('Rivière');
    expect(markup).not.toContain('100000');
    expect(markup).not.toContain('€');
    expect(markup).toContain('61');
    expect(markup).toContain('vidéos validées');
    expect(markup.indexOf('Camille')).toBeLessThan(markup.indexOf('Noor'));
    expect(markup.indexOf('Noor')).toBeLessThan(markup.indexOf('Aube'));
  });

  it('masque entièrement les lignes de démonstration', () => {
    useLeaderboard.mockReturnValue({
      data: {
        current: contest,
        rows: [{ position: 1, pseudonym: 'FauxPseudo', validatedAds: 99, rewardCents: 12_000 }],
        history: [],
        syntheticPreview: true,
      },
      loading: false,
      error: '',
    });
    const markup = renderPreview();

    expect(markup).toContain('Les lignes de démonstration ne sont pas affichées comme des résultats réels.');
    expect(markup).not.toContain('FauxPseudo');
    expect(markup).not.toContain('99');
  });

  it('n’invente pas de positions quand il n’y a pas de cycle actif', () => {
    useLeaderboard.mockReturnValue({
      data: { current: null, rows: [], history: [] },
      loading: false,
      error: '',
    });
    const markup = renderPreview();

    expect(markup).toContain('Aucun cycle actif n’est fourni.');
    expect(markup).not.toContain('premium-rank-card');
  });
});
