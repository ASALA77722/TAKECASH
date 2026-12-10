import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import App from '../App';
import { PRIZE_BUDGET_CENTS, PRIZE_TIERS, REVIEW_WINDOW_MS } from '../domain/leaderboard';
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

describe('page membre des récompenses', () => {
  it('est accessible depuis la navigation et expose le barème configuré sans le présenter comme un gain', () => {
    const markup = renderRoute('/app/recompenses');
    const budget = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(PRIZE_BUDGET_CENTS / 100);

    expect(markup).toContain('Récompenses prévues. Conditions visibles.');
    for (const path of ['/app', '/app/gagner', '/app/classement', '/app/recompenses', '/app/portefeuille', '/app/parrainage', '/app/historique', '/app/profil', '/app/assistance']) {
      expect(markup).toContain(`href="${path}"`);
    }
    expect(markup).toContain('MONTANT PAR PLACE');
    expect(markup).toContain(budget);
    expect(markup).toContain('non financés et non dus');
    expect(markup).toContain('Aucune récompense disponible');
    expect(markup).toContain('Les paiements ne sont pas activés.');
    expect(markup).toContain(`${REVIEW_WINDOW_MS / 3_600_000} h`);
    expect(markup.match(/<tbody>/g)).toHaveLength(1);
    expect(markup.match(/<tr>/g)?.length).toBeGreaterThan(PRIZE_TIERS.length);
    expect(markup).not.toContain('Votre solde');
    expect(markup).not.toContain('Paiement envoyé');
  });
});
