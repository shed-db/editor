import type { MigrationStep, StepNote } from './migrationStep';

const NOTE_TITLES: Record<StepNote['level'], string> = { todo: 'TODO', dataLoss: 'DATA LOSS', check: 'CHECK' };

/** Writes the steps as a script. A note is a comment above its statement, so it stays with the SQL wherever that goes. */
export function composeScript(steps: readonly MigrationStep[]): string {
    const blocks = steps.map(({ sql, notes }) => [...notes.map(composeNote), sql].filter((text) => text !== '').join('\n'));
    return blocks.length === 0 ? '' : `${blocks.join('\n\n')}\n`;
}

const composeNote = ({ level, message }: StepNote): string => `-- ${NOTE_TITLES[level]}: ${message}`.replaceAll('\n', '\n--   ');

/** True while the script still has a part that Shed left to the user. Taking the TODO comment out says it is done. */
export const hasOpenTodo = (sql: string): boolean => /^\s*-- TODO:/m.test(sql);
