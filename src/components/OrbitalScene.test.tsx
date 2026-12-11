import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { OrbitalScene } from './OrbitalScene';

describe('décor orbital CSS', () => {
  it('rend des anneaux, un noyau et un nombre borné de particules sans données métier', () => {
    const markup = renderToStaticMarkup(<OrbitalScene variant="dashboard" />);

    expect(markup).toContain('orbital-scene--dashboard');
    expect(markup).toContain('aria-hidden="true"');
    expect(markup.match(/orbital-scene__ring /g)).toHaveLength(3);
    expect(markup.match(/<i><\/i>/g)).toHaveLength(12);
    expect(markup).toContain('orbital-scene__core');
    expect(markup).not.toContain('€');
  });
});
