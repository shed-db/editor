import { classNames } from '../../utils/classNames';

export interface Tab<Id extends string> {
    id: Id;
    label: string;
    /** Set when the tab has something that waits for the user. */
    attention?: string;
}

interface TabsProps<Id extends string> {
    tabs: readonly Tab<Id>[];
    active: Id;
    onChange(id: Id): void;
}

export function Tabs<Id extends string>({ tabs, active, onChange }: TabsProps<Id>) {
    return (
        <div role="tablist" className="flex shrink-0 gap-1 border-b border-border bg-card px-2 py-1.5">
            {tabs.map(({ id, label, attention }) => (
                <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={id === active}
                    title={attention}
                    onClick={() => onChange(id)}
                    className={classNames(
                        'flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary',
                        id === active ? 'bg-primary/10 text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                    )}
                >
                    {label}
                    {attention && <span aria-label={attention} className="size-1.5 rounded-full bg-(--note-warning)" />}
                </button>
            ))}
        </div>
    );
}
