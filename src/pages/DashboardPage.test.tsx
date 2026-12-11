import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';

const useLeaderboard = vi.hoisted(() => vi.fn());
vi.mock('../hooks/usePublicLeaderboard', () => ({ usePublicLeaderboard: useLeaderboard }));

import { LocalAssistantProvider } from '../components/LocalAssistant';
import { DashboardPage } from './DashboardPage';

function renderPage() {
  return renderToStaticMarkup(
    <MemoryRouter>
      <LocalAssistantProvider>
        <DashboardPage />
      </LocalAssistantProvider>
    </MemoryRouter>,
  );
}

afterEach(() => vi.unstubAllEnvs());

beforeEach(() => useLeaderboard.mockReset());

describe('accueil membre guidé', () => {
  it('distingue le chargement du cycle et ne fabrique aucun compteur', () => {
    useLeaderboard.mockReturnValue({ data: null, loading: true, error: '' });
    const markup = renderPage();

    expect(markup).toContain('Bienvenue sur TAKECASH !');
    expect(markup).toContain('Lecture…');
    expect(markup).toContain('Suivi du cycle et du compte');
    expect(markup).toContain('/assets/takecash-hero-orbit-cutout.webp');
    expect(markup).toContain('Lecture des données du cycle…');
    expect(markup).toContain('Aucune publicité, progression ni récompense n’est simulée.');
    expect(markup).not.toContain('247');
    expect(markup).not.toContain('#128');
    expect(markup).not.toContain('3,45 €');
    expect(markup).toContain('Aucun rang n’est affiché avant la réponse du serveur.');
    expect(markup).not.toContain('0 vidéos');
    expect(markup).not.toContain('Membre de démonstration');
  });

  it('affiche les données publiques du serveur et un choix de rubrique réellement actionnable', () => {
    useLeaderboard.mockReturnValue({
      data: {
        current: {
          id: 'cycle-7', cycleNumber: 7, goalAds: 1_500_000, validatedAds: 15_420,
          phase: 'active', startedAt: '2026-01-01T00:00:00.000Z', targetReachedAt: null,
          reviewEndsAt: null, finalizedAt: null,
        },
        rows: [{ position: 1, pseudonym: 'Camille', validatedAds: 140, rewardCents: 105_000 }],
        history: [],
      },
      loading: false,
      error: '',
    });
    const markup = renderPage();

    expect(markup).toContain('Cycle #0007');
    expect(markup).toContain('Atteindre la cible collective');
    expect(markup).toContain('vidéos confirmées restantes');
    expect(markup).toContain('Camille');
    expect(markup).toContain('RÉSULTATS SERVEUR');
    expect(markup).toContain('aria-pressed="true" aria-controls="home-journey-detail"');
    expect(markup).toContain('aria-pressed="false" aria-controls="home-journey-detail"');
    expect(markup).toContain('CHOIX <span>02</span> / 03');
    expect(markup).toContain('Rang 1 · montant théorique');
    expect(markup).toContain('Non financé');
    expect(markup).toContain('href="/app/gagner"');
    expect(markup).toContain('href="/app/classement"');
    expect(markup).toContain('href="/app/recompenses"');
    expect(markup).not.toContain('Paiement envoyé');
    expect(markup).not.toContain('Retirer maintenant');
  });

  it('annonce un cycle vide seulement après une réponse serveur', () => {
    useLeaderboard.mockReturnValue({
      data: { current: null, rows: [], history: [] },
      loading: false,
      error: '',
    });
    const markup = renderPage();

    expect(markup).toContain('Aucun cycle ouvert');
    expect(markup).toContain('Aucun objectif');
    expect(markup).toContain('Aucune cible fournie.');
    expect(markup).toContain('Aucun cycle ouvert ni rang reçu dans les données.');
    expect(markup).not.toContain('0 cycle');
    expect(markup).not.toContain('0 participant');
  });
});
