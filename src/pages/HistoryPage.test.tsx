import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { HistoryPage, attemptStatus, formatRevenueAmount, matchesHistoryFilter, type VideoAttempt } from './HistoryPage';

afterEach(() => vi.unstubAllEnvs());

function makeAttempt(state: VideoAttempt['state'], corrected = 0): VideoAttempt {
  return {
    id: state,
    cycleNumber: 3,
    state,
    startedAt: '2026-10-20T12:00:00.000Z',
    completedAt: state === 'completed' || state === 'validated' || state === 'rejected' ? '2026-10-20T12:01:00.000Z' : null,
    validatedAt: state === 'validated' ? '2026-10-20T12:02:00.000Z' : null,
    rejectedAt: state === 'rejected' ? '2026-10-20T12:02:00.000Z' : null,
    cancelledAt: state === 'cancelled' ? '2026-10-20T12:00:30.000Z' : null,
    rejectionCode: state === 'rejected' ? 'invalid' : null,
    countedAt: state === 'validated' ? '2026-10-20T12:02:00.000Z' : null,
    corrected,
  };
}

function renderPage() {
  return renderToStaticMarkup(<MemoryRouter><HistoryPage /></MemoryRouter>);
}

describe('page historique vidéo', () => {
  it('explique le chargement sans fabriquer de compteur ou de validation', () => {
    vi.stubEnv('VITE_SYNTHETIC_PREVIEW', 'false');
    const markup = renderPage();
    expect(markup).toContain('Historique');
    expect(markup).toContain('Chargement du journal…');
    expect(markup).toContain('Chargement');
    expect(markup).not.toContain('0 vidéos validées');
    expect(markup).not.toContain('Aucune vidéo validée par le serveur');
  });

  it('classe les événements selon leur véritable statut serveur', () => {
    expect(attemptStatus(makeAttempt('validated')).label).toBe('Validée par le serveur');
    expect(attemptStatus(makeAttempt('validated', 1)).label).toBe('Validée · correction');
    expect(attemptStatus(makeAttempt('completed')).label).toBe('Validation en attente');
    expect(attemptStatus(makeAttempt('started')).label).toBe('Commencée · non comptée');
    expect(attemptStatus(makeAttempt('rejected')).label).toBe('Refusée · non comptée');
    expect(attemptStatus(makeAttempt('cancelled')).label).toBe('Annulée · non comptée');
  });

  it('filtre uniquement sur l’état du serveur, jamais sur un montant ou une estimation', () => {
    expect(matchesHistoryFilter(makeAttempt('validated'), 'validated')).toBe(true);
    expect(matchesHistoryFilter(makeAttempt('completed'), 'validated')).toBe(false);
    expect(matchesHistoryFilter(makeAttempt('started'), 'pending')).toBe(true);
    expect(matchesHistoryFilter(makeAttempt('completed'), 'pending')).toBe(true);
    expect(matchesHistoryFilter(makeAttempt('rejected'), 'rejected')).toBe(true);
    expect(matchesHistoryFilter(makeAttempt('cancelled'), 'rejected')).toBe(true);
    expect(matchesHistoryFilter(makeAttempt('validated'), 'all')).toBe(true);
  });

  it('formate les éventuelles écritures sans présenter un montant comme solde', () => {
    expect(formatRevenueAmount(125, 'EUR')).toBe(new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(1.25));
    expect(formatRevenueAmount(125, 'NOT-A-CURRENCY')).toContain('unités NOT-A-CURRENCY');
  });

  it('identifie le mode synthétique et son journal fictif vide', () => {
    vi.stubEnv('VITE_SYNTHETIC_PREVIEW', 'true');
    const markup = renderPage();
    expect(markup).toContain('JOURNAL · APERÇU SYNTHÉTIQUE');
    expect(markup).toContain('Données fictives');
    expect(markup).toContain('Chargement du journal…');
  });
});
