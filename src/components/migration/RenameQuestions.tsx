import type { RenameAnswer, RenameQuestion } from '../../domain/comparison/renames';
import { Button } from '../ui/Button';

interface RenameQuestionsProps {
    questions: readonly RenameQuestion[];
    onAnswer(questionId: string, answer: RenameAnswer): void;
}

const CHOICES: { answer: RenameAnswer; label: string }[] = [
    { answer: 'renamed', label: 'Renamed, keep its data' },
    { answer: 'replaced', label: 'Two different ones' },
];

/** Asks what SQL does not say: whether a name that is gone was renamed or removed. */
export function RenameQuestions({ questions, onAnswer }: RenameQuestionsProps) {
    if (questions.length === 0) return null;
    return (
        <ul className="shrink-0 divide-y divide-border border-b border-border bg-card">
            {questions.map(({ id, kind, tableName, fromName, toName, answer }) => (
                <li key={id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm">
                    <p className="min-w-0 flex-1 text-foreground">
                        {kind === 'table' ? 'Table ' : `In ${tableName}, `}
                        <code className="font-mono font-semibold">{fromName}</code> is gone and <code className="font-mono font-semibold">{toName}</code> is new. Was it renamed?
                    </p>
                    <div className="flex gap-1.5">
                        {CHOICES.map((choice) => (
                            <Button key={choice.answer} variant={answer === choice.answer ? 'primary' : 'outline'} aria-pressed={answer === choice.answer} onClick={() => onAnswer(id, choice.answer)}>
                                {choice.label}
                            </Button>
                        ))}
                    </div>
                </li>
            ))}
        </ul>
    );
}
