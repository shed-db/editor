import { useCallback, useState } from 'react';
import { listDialects, SchemaEditor, type DialectId, type SchemaEditorChange } from '../src';
import { createSampleProject, loadProject, saveProject, type Project } from './services/projectStorage';

const BUTTON = 'h-7 rounded-md border border-border px-2.5 text-xs font-medium hover:bg-muted disabled:opacity-50 disabled:hover:bg-transparent';

/** A page to use the editor on its own. It does what an app around the editor does: it loads, saves, and keeps the migrations. */
export function Playground() {
    const [dialect, setDialect] = useState<DialectId>('postgresql');
    const [project, setProject] = useState<Project>(() => loadProject('postgresql'));
    const [change, setChange] = useState<SchemaEditorChange>();
    /** Counts the times a schema was opened: a new number makes a new editor. */
    const [openCount, setOpenCount] = useState(0);

    const open = (nextDialect: DialectId, next: Project) => {
        setDialect(nextDialect);
        setProject(next);
        setChange(undefined);
        setOpenCount((count) => count + 1);
    };

    const keepChange = useCallback(
        (next: SchemaEditorChange) => {
            setChange(next);
            setProject((current) => {
                const changed = { ...current, document: next.document };
                saveProject(dialect, changed);
                return changed;
            });
        },
        [dialect]
    );

    const saveMigration = ({ document, migration: { upSql, downSql } }: SchemaEditorChange) => {
        const saved: Project = { document, baselineSql: document.schemaSql, migrations: [...project.migrations, { upSql, downSql }] };
        saveProject(dialect, saved);
        setProject(saved);
    };

    const canSave = change !== undefined && change.migration.isReady && change.migration.upSql !== '';
    return (
        <div className="flex h-screen flex-col bg-background text-foreground">
            <header className="flex h-11 shrink-0 items-center gap-2 border-b border-border bg-card px-3">
                <h1 className="mr-2 text-sm font-semibold">Shed editor</h1>
                <select
                    aria-label="Database"
                    value={dialect}
                    onChange={(event) => open(event.target.value as DialectId, loadProject(event.target.value as DialectId))}
                    className="h-7 rounded-md border border-border bg-card px-2 text-xs"
                >
                    {listDialects().map(({ id, label }) => (
                        <option key={id} value={id}>
                            {label}
                        </option>
                    ))}
                </select>
                <button type="button" className={BUTTON} onClick={() => open(dialect, createSampleProject(dialect))}>
                    Start over
                </button>
                <button type="button" className={BUTTON} onClick={() => document.documentElement.classList.toggle('dark')}>
                    Light or dark
                </button>
                <span className="ml-auto text-xs text-muted-foreground">Saved migrations: {project.migrations.length}</span>
                <button type="button" className={BUTTON} disabled={!canSave} onClick={() => change && saveMigration(change)}>
                    Save migration
                </button>
            </header>
            <main className="min-h-0 flex-1">
                <SchemaEditor key={openCount} dialect={dialect} name="shop" initialDocument={project.document} baselineSql={project.baselineSql} onChange={keepChange} />
            </main>
        </div>
    );
}
