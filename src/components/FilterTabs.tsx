type Filter = { id: string; label: string };

export function FilterTabs({ filters, active, onChange, label = 'Filtrer les résultats' }: { filters: Filter[]; active: string; onChange: (id: string) => void; label?: string }) {
  return (
    <div className="filter-tabs" role="group" aria-label={label}>
      {filters.map((filter) => <button key={filter.id} type="button" aria-pressed={active === filter.id} className={`filter-tab${active === filter.id ? ' is-active' : ''}`} onClick={() => onChange(filter.id)}>{filter.label}</button>)}
    </div>
  );
}
