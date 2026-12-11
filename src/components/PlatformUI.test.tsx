import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ProgressRing } from './PlatformUI';

function renderRing(value: number | null, max = 100, valueLabel = '42 %', emptyLabel = 'En attente') {
  return renderToStaticMarkup(
    <ProgressRing
      value={value}
      max={max}
      label="Progression de l’objectif collectif"
      valueLabel={valueLabel}
      emptyLabel={emptyLabel}
    />,
  );
}

describe('ProgressRing', () => {
  it('annonce une vraie valeur accessible et borne l’affichage au maximum', () => {
    const markup = renderRing(125, 100, '100 %');

    expect(markup).toContain('role="progressbar"');
    expect(markup).toContain('aria-valuemin="0"');
    expect(markup).toContain('aria-valuemax="100"');
    expect(markup).toContain('aria-valuenow="100"');
    expect(markup).toContain('aria-valuetext="100 % de l’objectif"');
    expect(markup).toContain('--ring-value:100%');
  });

  it('annonce explicitement une progression inconnue sans la convertir en zéro', () => {
    const markup = renderRing(null, 100, '0 %', 'Lecture…');

    expect(markup).toContain('role="img"');
    expect(markup).toContain('aria-label="Progression de l’objectif collectif : Lecture…"');
    expect(markup).not.toContain('aria-valuenow');
    expect(markup).toContain('is-idle');
  });

  it('refuse une progression dont le maximum est invalide', () => {
    const markup = renderRing(42, 0, '0 %', 'Indisponible');

    expect(markup).toContain('role="img"');
    expect(markup).not.toContain('aria-valuenow');
    expect(markup).toContain('is-idle');
  });
});
