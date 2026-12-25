import type { ChangeKind, ChangeOf } from '../comparison/changes';
import type { MigrationStep } from './migrationStep';

/** How one database makes each kind of change. A change with no function here does not compile. */
export type MigrationWriter = { [Kind in ChangeKind]: (change: ChangeOf<Kind>) => MigrationStep[] };
