import { useState } from 'react';
import { CircleHelp, FileClock, ListFilter, Video } from 'lucide-react';
import { FilterTabs } from '../components/FilterTabs';
import { EmptyState, PageTitle, PreviewNotice, SectionHeading, StatusPill } from '../components/UI';

const filters = [
  { id: 'all', label: 'Tout' },
  { id: 'started', label: 'Commencées' },
  { id: 'validated', label: 'Validées' },
  { id: 'rejected', label: 'Refusées' },
  { id: 'cancelled', label: 'Annulées' },
];

export function HistoryPage() {
  const [active, setActive] = useState('all');
  return (
    <div className="page-stack">
      <PageTitle eyebrow="JOURNAL VIDÉO" title="Chaque tentative, avec son état." description="Le journal de compte est servi par l’API authentifiée ; il n’est pas fabriqué dans le navigateur." action={<StatusPill tone="muted" dot>Aucun compte relié</StatusPill>} />
      <PreviewNotice />
      <section className="panel history-panel">
        <div className="history-panel__top"><SectionHeading kicker="CYCLE DE VIE VIDÉO" title="Tentatives et validations" description="États prévus : commencée, terminée, validée, refusée ou annulée. Seule une validation peut compter."/><FilterTabs filters={filters} active={active} onChange={setActive} label="Filtrer les tentatives vidéo"/></div>
        <div className="history-table-wrap"><table className="ledger-table history-table"><thead><tr><th>DATE</th><th>TENTATIVE VIDÉO</th><th>CYCLE</th><th>ÉTAT</th><th>AJUSTEMENT</th></tr></thead><tbody><tr><td colSpan={5}><EmptyState icon={<ListFilter size={21}/>} title={active === 'all' ? 'Aucun historique de membre à afficher.' : 'Aucune tentative dans ce filtre.'}>Aucune session de membre n’est connectée à cet aperçu. Les événements fournisseur ne seront pas injectés ni simulés côté navigateur.</EmptyState></td></tr></tbody></table></div>
      </section>
      <section className="history-explainer"><span className="history-explainer__icon"><Video size={19}/></span><div><h3>Une correction ne réécrit pas le passé.</h3><p>Les événements sont append-only. Une annulation ou une correction est ajoutée séparément et peut nécessiter une revue humaine.</p></div><span className="history-explainer__pill">Aucun fournisseur connecté</span></section>
      <div className="dashboard-footnote"><CircleHelp size={15}/><span>Les événements bruts, signatures et secrets du fournisseur ne sont pas affichés dans le journal membre.</span><span className="dashboard-footnote__link"><FileClock size={14}/> Aucun événement réel</span></div>
    </div>
  );
}
