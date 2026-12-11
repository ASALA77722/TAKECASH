import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';

const useLeaderboard = vi.hoisted(() => vi.fn());
vi.mock('../hooks/usePublicLeaderboard', () => ({ usePublicLeaderboard: useLeaderboard }));

import { LocalAssistantProvider } from '../components/LocalAssistant';
import { ThemeProvider } from '../components/ThemeProvider';
import { LandingPage } from './LandingPage';

function renderPage() {
  return renderToStaticMarkup(
    <ThemeProvider>
      <MemoryRouter>
        <LocalAssistantProvider>
          <LandingPage />
        </LocalAssistantProvider>
      </MemoryRouter>
    </ThemeProvider>,
  );
}

beforeEach(() => useLeaderboard.mockReturnValue({ data: null, loading: true, error: '' }));

describe('accueil public TAKECASH', () => {
  it('met les publicités au premier plan et expose les limites réelles du catalogue et du solde', () => {
    const markup = renderPage();

    expect(markup).toContain('REGARDE');
    expect(markup).toContain('GAGNE');
    expect(markup).toContain('RECOMMENCE');
    expect(markup).toContain('REGARDER LES PUBLICITÉS');
    expect(markup).toContain('Disponibilité non communiquée');
    expect(markup).toContain('href="/app/gagner"');
    expect(markup).toContain('href="#fonctionnement"');
    expect(markup).toContain('Aucun fournisseur public connecté.');
    expect(markup).not.toContain('0 publicités disponibles');
    expect(markup).not.toContain('Zéro publicité disponible');
    expect(markup).toContain('Aucun portefeuille relié');
    expect(markup).toContain('RANG PERSONNEL RÉEL');
    expect(markup).toContain('Dernières vidéos validées');
    expect(markup).toContain('Non connecté');
    expect(markup).toContain('Lecture…');
    expect(markup).toContain('Aucun chiffre avant la réponse du serveur.');
    expect(markup).toContain('href="/app/profil"');
    expect(markup).toContain('aria-label="Navigation rapide"');
    expect(markup).toContain('data-scene-state="loading"');
    expect(markup).toContain('data-scene-engine="pending"');
    expect(markup).toContain('class="orbital-scene__canvas"');
    expect(markup).toContain('orbital-scene__fallback');
    expect(markup).toContain('INITIALISATION 3D');
    expect(markup).not.toContain('3,45 €');
    expect(markup).not.toContain('Membre de démonstration');
    expect(markup).not.toContain('Paiement envoyé');
  });

  it('affiche le cycle et les rangs renvoyés par le serveur sans présenter le barème comme un paiement', () => {
    useLeaderboard.mockReturnValue({
      data: {
        current: {
          id: 'cycle-12', cycleNumber: 12, goalAds: 1_500_000, validatedAds: 30_000,
          phase: 'active', startedAt: '2026-01-01T00:00:00.000Z', targetReachedAt: null,
          reviewEndsAt: null, finalizedAt: null,
        },
        rows: [
          { position: 1, pseudonym: 'Aurore', validatedAds: 88, rewardCents: 105_000 },
          { position: 2, pseudonym: 'Rivage', validatedAds: 73, rewardCents: 52_500 },
        ],
        history: [],
      },
      loading: false,
      error: '',
    });
    const markup = renderPage();

    expect(markup).toContain('Cycle #0012');
    expect(markup).toContain('30 000');
    expect(markup).toContain('Aurore');
    expect(markup).toContain('Rivage');
    expect(markup).toContain('données publiques du serveur');
    expect(markup).toContain('Aucune attribution');
    expect(markup).toContain('aucune attribution individuelle n’est communiquée ici.');
    expect(markup).not.toContain('1050,00');
    expect(markup).not.toContain('Paiement activé');
  });

  it('masque les noms et chiffres issus d’un classement synthétique', () => {
    useLeaderboard.mockReturnValue({
      data: {
        current: {
          id: 'preview-cycle', cycleNumber: 99, goalAds: 1_500_000, validatedAds: 125,
          phase: 'active', startedAt: '2026-01-01T00:00:00.000Z', targetReachedAt: null,
          reviewEndsAt: null, finalizedAt: null,
        },
        rows: [{ position: 1, pseudonym: 'SYNTHÉTIQUE · Camille', validatedAds: 1_234, rewardCents: 105_000 }],
        history: [],
        syntheticPreview: true,
      },
      loading: false,
      error: '',
    });
    const markup = renderPage();

    expect(markup).toContain('Les rangs synthétiques sont masqués ici');
    expect(markup).not.toContain('SYNTHÉTIQUE · Camille');
    expect(markup).not.toContain('Cycle #0099');
  });
});
