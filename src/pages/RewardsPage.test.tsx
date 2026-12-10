import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import App from '../App';
import { PRIZE_BUDGET_CENTS, PRIZE_TIERS, REVIEW_WINDOW_MS, REWARD_WINNER_COUNT } from '../domain/leaderboard';
import { ThemeProvider } from '../components/ThemeProvider';

function renderRoute(path: string) {
  return renderToStaticMarkup(
    <ThemeProvider>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </ThemeProvider>,
  );
}

afterEach(() => vi.unstubAllEnvs());

describe('page membre des récompenses', () => {
  it('présente un aperçu court du barème sans le transformer en solde ou paiement', () => {
    vi.stubEnv('VITE_SYNTHETIC_PREVIEW', 'false');
    const markup = renderRoute('/app/recompenses');
    const budget = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(PRIZE_BUDGET_CENTS / 100);

    expect(markup).toContain('Récompenses');
    expect(markup).toContain('Aucune récompense disponible.');
    for (const path of ['/app', '/app/gagner', '/app/classement', '/app/recompenses', '/app/portefeuille', '/app/parrainage', '/app/historique', '/app/profil', '/app/assistance']) {
      expect(markup).toContain(`href="${path}"`);
    }
    expect(markup).toContain('BARÈME TOTAL');
    expect(markup).toContain(budget);
    expect(markup).toContain('Non financé');
    expect(markup).toContain(`${REVIEW_WINDOW_MS / 3_600_000} h`);
    expect(markup).toContain(String(REWARD_WINNER_COUNT));
    expect(markup.match(/<tbody>/g)).toHaveLength(1);
    expect(markup.match(/<tr>/g)?.length).toBeGreaterThan(PRIZE_TIERS.length);
    expect(markup).not.toContain('Votre solde');
    expect(markup).not.toContain('Paiement envoyé');
    expect(markup).not.toContain('Retirer maintenant');
  });
});
