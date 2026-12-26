import { classNames } from '../../utils/classNames';
import { CUT_TOP_RIGHT } from './cutCorners';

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
        <div role="tablist" className="flex h-11 shrink-0 bg-band pl-3 text-band-foreground">
            {tabs.map(({ id, label, attention }) => (
                <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={id === active}
                    title={attention}
                    onClick={() => onChange(id)}
                    className={classNames(
                        'flex items-center gap-2 whitespace-nowrap px-4 text-[15px] focus-visible:-outline-offset-4 focus-visible:outline-2 focus-visible:outline-primary',
                        id === active ? `bg-card pr-6 font-bold text-card-foreground ${CUT_TOP_RIGHT}` : 'font-semibold hover:bg-foreground/5'
                    )}
                >
                    {label}
                    {attention && <span aria-label={attention} className="size-2 rotate-45 bg-warning" />}
                </button>
            ))}
        </div>
    );
}
