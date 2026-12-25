import type { Problem, Schema } from '../../domain/schema/types';
import { plural } from '../../utils/plural';

interface SchemaStatusBarProps {
    schema: Schema;
    problems: readonly Problem[];
    isUnfinished: boolean;
    onShowProblem(problem: Problem): void;
}

/** One line under the SQL: what was read of it, and the first thing that looks wrong. */
export function SchemaStatusBar({ schema, problems, isUnfinished, onShowProblem }: SchemaStatusBarProps) {
    const errors = problems.filter((problem) => problem.severity === 'error');
    const warnings = problems.filter((problem) => problem.severity === 'warning');
    const [first] = [...errors, ...warnings];

    return (
        <div className="flex h-7 shrink-0 items-center gap-3 border-t border-border bg-card px-3 text-[11px] text-muted-foreground">
            <span className="shrink-0">
                {plural(schema.tables.length, 'table')}
                {isUnfinished && ', shown as they were before this quote was opened'}
            </span>
            {first && (
                <button
                    type="button"
                    onClick={() => onShowProblem(first)}
                    className={`min-w-0 truncate text-left hover:underline ${errors.length > 0 ? 'text-destructive' : 'text-(--note-warning)'}`}
                >
                    {problems.length > 1 && `${plural(errors.length + warnings.length, 'problem')}: `}
                    {first.message}
                </button>
            )}
        </div>
    );
}
