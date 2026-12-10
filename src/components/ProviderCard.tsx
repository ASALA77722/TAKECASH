import { ClipboardCheck, Puzzle } from 'lucide-react';
import type { Provider } from '../data/providers';
import { StatusPill } from './UI';

export function ProviderCard({ provider, featured = false }: { provider: Provider; featured?: boolean }) {
  return (
    <article className={`provider-card${featured ? ' provider-card--featured' : ''}`}>
      <div className="provider-card__top">
        <span className={`provider-card__mark provider-card__mark--${provider.id}`} aria-hidden="true">{provider.initials}</span>
        <StatusPill tone={provider.status === 'priority-review' ? 'amber' : 'muted'} dot>{provider.label}</StatusPill>
      </div>
      <div className="provider-card__body">
        <h3>{provider.name}</h3>
        <p>{provider.description}</p>
      </div>
      <div className="provider-card__bottom"><span><Puzzle size={14} /> {provider.focus}</span><span className="provider-card__unplugged"><ClipboardCheck size={14} /> Non connecté</span></div>
    </article>
  );
}
