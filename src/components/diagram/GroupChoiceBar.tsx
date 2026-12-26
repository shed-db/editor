import { useEffect } from 'react';
import { Button } from '../ui/Button';

interface GroupChoiceBarProps {
    /** Whether a group is being made, or the tables of one that is there are changed. */
    isNew: boolean;
    /** How many tables are chosen. */
    count: number;
    onDone(): void;
    onCancel(): void;
}

/** Stands in the place of the buttons of the diagram while the tables of a group are being chosen. */
export function GroupChoiceBar({ isNew, count, onDone, onCancel }: GroupChoiceBarProps) {
    useEffect(() => {
        const cancelOnEscape = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.defaultPrevented) return;
            event.preventDefault();
            onCancel();
        };
        window.addEventListener('keydown', cancelOnEscape);
        return () => window.removeEventListener('keydown', cancelOnEscape);
    }, [onCancel]);

    const tables = count === 1 ? '1 table' : `${count} tables`;
    return (
        <div role="group" aria-label="Choose the tables of the group" className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2 border-2 border-primary bg-card p-2 pl-4 text-card-foreground">
            <p className="text-sm font-semibold">{isNew ? 'Click the tables that belong together, or drag over them.' : 'Click a table to put it in the group or take it out.'}</p>
            <div className="flex gap-2">
                <Button onClick={onCancel}>Cancel</Button>
                <Button variant="primary" disabled={count === 0} onClick={onDone}>
                    {count === 0 ? 'No tables yet' : isNew ? `Group ${tables}` : `Keep ${tables}`}
                </Button>
            </div>
        </div>
    );
}
