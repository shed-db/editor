import type { DialectId } from '../../domain/dialects';
import type { MigrationStep, StepNote } from '../../domain/migration/migrationStep';
import type { Direction, MigrationDraftState } from '../../hooks/useMigrationDraft';
import { plural } from '../../utils/plural';
import { SqlTextEditor } from '../sql/SqlTextEditor';
import { Button } from '../ui/Button';
import { RenameQuestions } from './RenameQuestions';

interface MigrationPanelProps {
    direction: Direction;
    migration: MigrationDraftState;
    dialectId: DialectId;
}

/** One script of the migration. It starts as Shed's draft, and all of it can be edited. */
export function MigrationPanel({ direction, migration, dialectId }: MigrationPanelProps) {
    const script = migration.scripts[direction];
    return (
        <div className="flex h-full min-h-0 flex-col">
            <RenameQuestions questions={migration.questions} onAnswer={migration.answer} />
            {script.isEdited && (
                <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-muted px-4 py-2.5 text-sm text-foreground">
                    <p className="min-w-0 flex-1">
                        {script.isOutdated ? 'The schema changed after this script was written, so it may miss something.' : 'This is your own version of the script. Shed will not change it.'}
                    </p>
                    {script.isOutdated && <Button onClick={() => migration.keepEdited(direction)}>Keep mine</Button>}
                    <Button onClick={() => migration.useDraft(direction)}>{script.isOutdated ? 'Use the new draft' : 'Back to the draft'}</Button>
                </div>
            )}
            <div className="min-h-0 flex-1">
                <SqlTextEditor
                    label={direction === 'up' ? 'Migration up' : 'Migration down'}
                    dialectId={dialectId}
                    value={script.sql}
                    onChange={(sql) => migration.edit(direction, sql)}
                    wrapsLines
                />
            </div>
            <div className="flex h-8.5 shrink-0 items-center border-t border-border bg-card px-4 text-[13px] font-semibold text-muted-foreground">
                {script.isEdited ? 'Your own version' : describeDraft(script.draftSteps)}
            </div>
        </div>
    );
}

function describeDraft(steps: readonly MigrationStep[]): string {
    if (steps.length === 0) return 'Nothing has changed since the last saved schema';
    const count = (level: StepNote['level']) => steps.filter((step) => step.notes.some((note) => note.level === level)).length;
    return [
        plural(steps.filter((step) => step.sql !== '').length, 'statement'),
        count('todo') > 0 && `${count('todo')} left for you`,
        count('dataLoss') > 0 && `${count('dataLoss')} deleting data`,
        count('check') > 0 && `${count('check')} to check`,
    ]
        .filter(Boolean)
        .join(', ');
}
