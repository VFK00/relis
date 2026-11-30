import { IconSparkle, IconWand } from './Icons.tsx';

export type PanelTab = 'correct' | 'rephrase';

/** Onglets du panneau de droite : corriger / reformuler. */
export function PanelTabs({ tab, onTab, alerts }: { tab: PanelTab; onTab: (tab: PanelTab) => void; alerts: number }) {
  const item = (id: PanelTab, label: string, icon: React.ReactNode, badge?: React.ReactNode) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === id}
      onClick={() => onTab(id)}
      className={`relative flex flex-1 items-center justify-center gap-2 px-3 py-3.5 text-[14px] font-semibold transition-colors ${
        tab === id ? 'text-ink' : 'text-muted hover:text-ink-soft'
      }`}
    >
      {icon}
      {label}
      {badge}
      <span className={`absolute inset-x-4 bottom-0 h-[2.5px] rounded-full transition-opacity ${tab === id ? 'tab-underline opacity-100' : 'opacity-0'}`} aria-hidden="true" />
    </button>
  );
  return (
    <div className="flex border-b border-line" role="tablist" aria-label="Panneau">
      {item(
        'correct',
        'Corriger',
        <IconWand size={17} />,
        <span
          className={`inline-flex min-w-6 items-center justify-center rounded-full px-1.5 py-px text-[11.5px] font-bold tabular-nums ${
            alerts ? 'bg-gradient-to-br from-spelling to-[#c2306e] text-white' : 'bg-ok-soft text-ok'
          }`}
          aria-label={`${alerts} alertes`}
        >
          {alerts}
        </span>,
      )}
      {item('rephrase', 'Reformuler', <IconSparkle size={17} />, <span className="rounded-md bg-brand-soft px-1.5 py-px text-[10.5px] font-bold tracking-wide text-brand uppercase">IA</span>)}
    </div>
  );
}
