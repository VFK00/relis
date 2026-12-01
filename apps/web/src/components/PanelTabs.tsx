export type PanelTab = 'correct' | 'rephrase';

/** Onglets du panneau de droite : corriger / reformuler. */
export function PanelTabs({ tab, onTab, alerts }: { tab: PanelTab; onTab: (tab: PanelTab) => void; alerts: number }) {
  const item = (id: PanelTab, label: string, badge?: React.ReactNode) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === id}
      onClick={() => onTab(id)}
      className={`relative flex flex-1 items-baseline justify-center gap-1.5 px-3 py-3 text-[14px] font-semibold transition-colors ${
        tab === id ? 'text-ink' : 'text-muted hover:text-ink-soft'
      }`}
    >
      {label}
      {badge}
      <span className={`absolute inset-x-4 -bottom-px h-[2px] bg-ink ${tab === id ? 'opacity-100' : 'opacity-0'}`} aria-hidden="true" />
    </button>
  );
  return (
    <div className="flex border-b border-line" role="tablist" aria-label="Panneau">
      {item(
        'correct',
        'Corriger',
        <span className={`text-[13px] font-medium tabular-nums ${alerts ? 'text-muted' : 'text-ok'}`} aria-label={`${alerts} alertes`}>
          {alerts}
        </span>,
      )}
      {item('rephrase', 'Reformuler')}
    </div>
  );
}
