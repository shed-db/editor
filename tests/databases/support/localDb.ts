import { spawn } from 'node:child_process';
import path from 'node:path';
import { createInterface } from 'node:readline';

export interface LocalDb {
    /** Runs the statements one by one and gives the rows of all of them. */
    execute(statements: string[]): Promise<Record<string, unknown>[]>;
    /** Runs one query and gives its rows as lists of values. */
    queryValues(sql: string): Promise<unknown[][]>;
    close(): void;
}

/** A connection to SQL Server LocalDB. It only talks over a Windows pipe, which no driver for Node does, so PowerShell carries it over. */
export function connectLocalDb(instance: string): LocalDb {
    const script = path.join(import.meta.dirname, 'localDb.ps1');
    const child = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, instance], { stdio: ['pipe', 'pipe', 'inherit'] });
    const answers = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
    async function ask<Row>(request: { statements: string[]; asValues?: boolean }): Promise<Row[]> {
        child.stdin.write(`${JSON.stringify(request)}\n`);
        const { value, done } = await answers.next();
        if (done) throw new Error('The connection to LocalDB is closed.');
        const answer = JSON.parse(value) as { rows?: Row[]; error?: string };
        if (answer.error) throw new Error(answer.error);
        return answer.rows ?? [];
    }
    return {
        execute: (statements) => ask({ statements }),
        queryValues: (sql) => ask({ statements: [sql], asValues: true }),
        close: () => child.stdin.end(),
    };
}
