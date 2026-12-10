import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const useLeaderboard = vi.hoisted(() => vi.fn());
vi.mock('../hooks/usePublicLeaderboard', () => ({ usePublicLeaderboard: useLeaderboard }));

import { LeaderboardPage } from './LeaderboardPage';

function renderPage() {
  return renderToStaticMarkup(<LeaderboardPage />);
}

describe('états publics du classement', () => {
  beforeEach(() => useLeaderboard.mockReset());

  it('distingue le chargement initial d’un cycle vide', () => {
    useLeaderboard.mockReturnValue({ data: null, loading: true, error: '' });
    const markup = renderPage();

    expect(markup).toContain('CLASSEMENT · CHARGEMENT');
    expect(markup).toContain('Lecture des archives serveur…');
    expect(markup).not.toContain('AUCUN CYCLE OUVERT');
  });

  it('signale l’indisponibilité initiale sans inventer de décompte', () => {
    useLeaderboard.mockReturnValue({ data: null, loading: false, error: 'API indisponible' });
    const markup = renderPage();

    expect(markup).toContain('Les résultats ne sont pas disponibles.');
    expect(markup).toContain('API indisponible');
    expect(markup).toContain('Aucun décompte n’est affiché.');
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
    expect(markup).toContain('Aucun cycle finalisé n’est enregistré.');
    expect(markup).toContain('0 cycle');
  });

  it('marque explicitement les rangs synthétiques dans la page classement', () => {
    useLeaderboard.mockReturnValue({
      data: { current: null, rows: [], history: [], syntheticPreview: true },
      loading: false,
      error: '',
    });
    const markup = renderPage();

    expect(markup).toContain('DONNÉES 100 % SYNTHÉTIQUES');
    expect(markup).toContain('aucun événement vidéo réel n’a été reçu ou validé');
  });
});
