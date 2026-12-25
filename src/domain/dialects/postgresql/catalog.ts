import type { DatabaseCatalog, RunQuery } from '../dialect';
import type { SqlWords } from '../../schema/types';
import { writeTables, type CatalogTable } from '../tableScript';

const OBJECT_KINDS = new Set(['view', 'materialized view', 'type', 'domain', 'function', 'procedure', 'trigger', 'policy', 'sequence', 'schema', 'extension', 'comment']);
const ROW_SECURITY = 'enable row level security';

/** PostgreSQL has a function that writes out almost each kind of thing. Only a table has to be put together. */
export const catalog: DatabaseCatalog = {
    readScript: async (query, otherSchemas) => {
        const read = readerOf(query, otherSchemas);
        const [functionsOfDefaults, functions] = split(await read.functions(), ({ isUsedByDefault }) => isUsedByDefault);
        const statements = [
            ...(await read.schemas()),
            ...(await read.extensions()),
            ...(await read.types()),
            ...(await read.sequences()),
            ...functionsOfDefaults.map(({ sql }) => sql),
            ...writeTables(await read.tables()),
            ...(await read.partitions()),
            ...(await read.indexes()),
            ...functions.map(({ sql }) => sql),
            ...(await read.views()),
            ...(await read.triggers()),
            ...(await read.policies()),
            ...(await read.comments()),
        ];
        return statements.map((sql) => `${sql.trim().replace(/;$/, '')};\n`).join('\n');
    },
    readsObject: ({ kind, words }) => OBJECT_KINDS.has(kind) || words.join(' ').endsWith(ROW_SECURITY),
    plainExpression: (words) => withLists(withoutCasts(words)).map((word, index, all) => (word === 'procedure' && all[index - 1] === 'execute' ? 'function' : word)),
    isImpliedIndex: () => false,
    writesAllOptions: false,
    hasTransactionalDdl: true,
    lockSql: "SELECT pg_advisory_xact_lock(hashtext('shed.schema-sync'));",
    rowRules: {
        lengthOf: (column) => `char_length(${column}::text)`,
        // From PostgreSQL 16 on. Before that the question fails, and is left open.
        doesNotConvert: (column, type) => `NOT pg_input_is_valid(${column}::text, '${type.join(' ')}')`,
        uniqueCountsNulls: false,
        fillsRequiredColumns: false,
    },
};

const text = (value: string) => `'${value.replaceAll("'", "''")}'`;

/** The queries. `n` is always the schema of what is read, and an extension keeps what it made for itself. */
function readerOf(query: RunQuery, otherSchemas: readonly string[]) {
    const isRead = `(n.nspname = current_schema()${otherSchemas.length > 0 ? ` OR n.nspname IN (${otherSchemas.map(text).join(', ')})` : ''})`;
    const isOwn = (oid: string) => `NOT EXISTS (SELECT 1 FROM pg_depend e WHERE e.objid = ${oid} AND e.deptype = 'e')`;
    const named = (name: string) => `CASE WHEN n.nspname = current_schema() THEN '' ELSE quote_ident(n.nspname) || '.' END || quote_ident(${name})`;
    const statements = async (sql: string) => (await query(sql)).map(([statement]) => String(statement));

    return {
        schemas: async () => (otherSchemas.length === 0 ? [] : statements(`SELECT 'CREATE SCHEMA ' || quote_ident(n.nspname) FROM pg_namespace n WHERE n.nspname <> current_schema() AND ${isRead} ORDER BY n.oid`)),

        extensions: () => statements(`SELECT 'CREATE EXTENSION ' || quote_ident(extname) FROM pg_extension WHERE extname <> 'plpgsql' ORDER BY oid`),

        types: () =>
            statements(`
                SELECT CASE t.typtype
                    WHEN 'e' THEN 'CREATE TYPE ' || ${named('t.typname')} || ' AS ENUM (' || (SELECT string_agg(quote_literal(v.enumlabel), ', ' ORDER BY v.enumsortorder) FROM pg_enum v WHERE v.enumtypid = t.oid) || ')'
                    WHEN 'c' THEN 'CREATE TYPE ' || ${named('t.typname')} || ' AS (' || (SELECT string_agg(quote_ident(a.attname) || ' ' || format_type(a.atttypid, a.atttypmod), ', ' ORDER BY a.attnum) FROM pg_attribute a WHERE a.attrelid = t.typrelid AND NOT a.attisdropped) || ')'
                    ELSE 'CREATE DOMAIN ' || ${named('t.typname')} || ' AS ' || format_type(t.typbasetype, t.typtypmod) || coalesce(' DEFAULT ' || t.typdefault, '') || CASE WHEN t.typnotnull THEN ' NOT NULL' ELSE '' END
                        || coalesce((SELECT string_agg(CASE k.conname WHEN t.typname || '_check' THEN ' ' ELSE ' CONSTRAINT ' || quote_ident(k.conname) || ' ' END || pg_get_constraintdef(k.oid, true), '' ORDER BY k.oid) FROM pg_constraint k WHERE k.contypid = t.oid AND k.contype = 'c'), '')
                END
                FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace LEFT JOIN pg_class c ON c.oid = t.typrelid
                WHERE ${isRead} AND (t.typtype IN ('e', 'd') OR (t.typtype = 'c' AND c.relkind = 'c')) AND ${isOwn('t.oid')} ORDER BY t.oid`),

        sequences: () =>
            statements(`
                SELECT 'CREATE SEQUENCE ' || ${named('c.relname')} || CASE WHEN s.seqtypid <> 'bigint'::regtype THEN ' AS ' || format_type(s.seqtypid, NULL) ELSE '' END
                    || CASE WHEN s.seqincrement <> 1 THEN ' INCREMENT BY ' || s.seqincrement ELSE '' END || CASE WHEN s.seqstart <> 1 THEN ' START WITH ' || s.seqstart ELSE '' END || CASE WHEN s.seqcycle THEN ' CYCLE' ELSE '' END
                FROM pg_sequence s JOIN pg_class c ON c.oid = s.seqrelid JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE ${isRead} AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype IN ('a', 'i', 'e')) ORDER BY c.oid`),

        tables: async (): Promise<CatalogTable[]> => {
            const isTable = `c.relkind IN ('r', 'p') AND NOT c.relispartition AND ${isRead} AND ${isOwn('c.oid')}`;
            const tables = new Map<unknown, CatalogTable>();
            for (const [id, name, options] of await query(
                `SELECT c.oid::text, ${named('c.relname')}, concat_ws(' ', 'PARTITION BY ' || pg_get_partkeydef(c.oid), 'WITH (' || array_to_string(c.reloptions, ', ') || ')') FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE ${isTable} ORDER BY c.oid`
            )) {
                tables.set(id, { name: String(name), items: [], options: String(options), foreignKeys: [] });
            }
            const columns = await query(`
                SELECT c.oid::text, quote_ident(a.attname) || ' ' || CASE
                        WHEN s.kind = 'a' THEN CASE a.atttypid WHEN 'integer'::regtype THEN 'serial' WHEN 'bigint'::regtype THEN 'bigserial' ELSE 'smallserial' END
                        ELSE format_type(a.atttypid, a.atttypmod) END
                    || CASE WHEN a.attcollation <> 0 AND a.attcollation <> t.typcollation THEN ' COLLATE ' || quote_ident(o.collname) ELSE '' END
                    || CASE a.attidentity WHEN 'a' THEN ' GENERATED ALWAYS AS IDENTITY' WHEN 'd' THEN ' GENERATED BY DEFAULT AS IDENTITY' ELSE '' END
                    || CASE WHEN a.attgenerated <> '' THEN ' GENERATED ALWAYS AS (' || pg_get_expr(d.adbin, d.adrelid, true) || CASE a.attgenerated WHEN 's' THEN ') STORED' ELSE ') VIRTUAL' END ELSE '' END
                    || CASE WHEN a.attnotnull AND a.attidentity = '' AND s.kind IS NULL THEN ' NOT NULL' ELSE '' END
                    || CASE WHEN d.adbin IS NOT NULL AND a.attgenerated = '' AND s.kind IS NULL THEN ' DEFAULT ' || pg_get_expr(d.adbin, d.adrelid, true) ELSE '' END
                FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
                JOIN pg_type t ON t.oid = a.atttypid LEFT JOIN pg_collation o ON o.oid = a.attcollation LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
                LEFT JOIN LATERAL (SELECT q.deptype AS kind FROM pg_depend q JOIN pg_class seq ON seq.oid = q.objid AND seq.relkind = 'S'
                    WHERE q.refobjid = c.oid AND q.refobjsubid = a.attnum AND q.deptype = 'a' AND pg_get_expr(d.adbin, d.adrelid) LIKE 'nextval(%' LIMIT 1) s ON true
                WHERE ${isTable} ORDER BY c.oid, a.attnum`);
            for (const [id, definition] of columns) tables.get(id)?.items.push(String(definition));

            const constraints = await query(`
                SELECT c.oid::text, 'CONSTRAINT ' || quote_ident(k.conname) || ' ' || pg_get_constraintdef(k.oid, true),
                    CASE WHEN k.contype = 'f' THEN (SELECT ${named('f.relname').replaceAll('n.nspname', 'm.nspname')} FROM pg_class f JOIN pg_namespace m ON m.oid = f.relnamespace WHERE f.oid = k.confrelid) END
                FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE ${isTable} AND k.contype IN ('p', 'u', 'f', 'c', 'x') ORDER BY c.oid, position(k.contype::text IN 'puxcf'), k.oid`);
            for (const [id, definition, target] of constraints) {
                if (target === null) tables.get(id)?.items.push(String(definition));
                else tables.get(id)?.foreignKeys.push({ target: String(target), definition: String(definition) });
            }
            return [...tables.values()];
        },

        partitions: () =>
            statements(`
                SELECT 'CREATE TABLE ' || ${named('c.relname')} || ' PARTITION OF ' || i.inhparent::regclass::text || ' ' || pg_get_expr(c.relpartbound, c.oid)
                FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_inherits i ON i.inhrelid = c.oid WHERE c.relispartition AND c.relkind IN ('r', 'p') AND ${isRead} ORDER BY c.oid`),

        indexes: () =>
            statements(`
                SELECT pg_get_indexdef(i.indexrelid, 0, true) FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE ${isRead} AND NOT c.relispartition AND c.relkind IN ('r', 'p') AND ${isOwn('c.oid')} AND NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conindid = i.indexrelid AND k.contype IN ('p', 'u', 'x')) ORDER BY i.indexrelid`),

        views: () =>
            statements(`
                SELECT CASE c.relkind WHEN 'm' THEN 'CREATE MATERIALIZED VIEW ' ELSE 'CREATE VIEW ' END || ${named('c.relname')} || ' AS\n' || pg_get_viewdef(c.oid, true)
                FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind IN ('v', 'm') AND ${isRead} AND ${isOwn('c.oid')} ORDER BY c.oid`),

        functions: async () =>
            (await query(`
                SELECT pg_get_functiondef(p.oid), EXISTS (SELECT 1 FROM pg_depend d WHERE d.refobjid = p.oid AND d.classid = 'pg_attrdef'::regclass)
                FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE p.prokind IN ('f', 'p') AND ${isRead} AND ${isOwn('p.oid')} ORDER BY p.oid`)).map(([sql, isUsedByDefault]) => ({ sql: withoutSchema(String(sql)), isUsedByDefault: isUsedByDefault === true })),

        triggers: () =>
            statements(`
                SELECT pg_get_triggerdef(t.oid, true) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE NOT t.tgisinternal AND t.tgparentid = 0 AND ${isRead} ORDER BY t.oid`),

        policies: async () => [
            ...(await statements(`SELECT 'ALTER TABLE ' || ${named('c.relname')} || ' ENABLE ROW LEVEL SECURITY' FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relrowsecurity AND ${isRead} ORDER BY c.oid`)),
            ...(await statements(`
                SELECT 'CREATE POLICY ' || quote_ident(p.policyname) || ' ON ' || ${named('p.tablename')} || CASE p.permissive WHEN 'RESTRICTIVE' THEN ' AS RESTRICTIVE' ELSE '' END || CASE p.cmd WHEN 'ALL' THEN '' ELSE ' FOR ' || p.cmd END
                    || CASE WHEN p.roles = '{public}' THEN '' ELSE ' TO ' || array_to_string(p.roles, ', ') END || coalesce(' USING (' || p.qual || ')', '') || coalesce(' WITH CHECK (' || p.with_check || ')', '')
                FROM pg_policies p JOIN pg_namespace n ON n.nspname = p.schemaname WHERE ${isRead} ORDER BY p.tablename, p.policyname`)),
        ],

        comments: () =>
            statements(`
                SELECT 'COMMENT ON ' || CASE WHEN d.objsubid > 0 THEN 'COLUMN ' WHEN c.relkind = 'v' THEN 'VIEW ' WHEN c.relkind = 'm' THEN 'MATERIALIZED VIEW ' ELSE 'TABLE ' END || ${named('c.relname')} || coalesce('.' || quote_ident(a.attname), '') || ' IS ' || quote_literal(d.description)
                FROM pg_description d JOIN pg_class c ON c.oid = d.objoid AND d.classoid = 'pg_class'::regclass JOIN pg_namespace n ON n.oid = c.relnamespace LEFT JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = d.objsubid AND d.objsubid > 0
                WHERE c.relkind IN ('r', 'p', 'v', 'm') AND ${isRead} AND ${isOwn('c.oid')} ORDER BY c.oid, d.objsubid`),
    };
}

/** `CREATE OR REPLACE FUNCTION public.touch()` without the schema, which is always written. A schema further on is part of what the user wrote. */
const withoutSchema = (sql: string): string => sql.replace(/^(CREATE OR REPLACE (?:FUNCTION|PROCEDURE) )public\./, '$1');

const split = <Item>(items: readonly Item[], isFirst: (item: Item) => boolean): [Item[], Item[]] => [items.filter(isFirst), items.filter((item) => !isFirst(item))];

/** Types of more than one word, in what follows `::`. */
const TYPE_REST = new Set(['varying', 'precision', 'with', 'without', 'time', 'zone']);

/** `(0)::numeric` as `(0)`. PostgreSQL writes down every conversion it does. */
function withoutCasts(words: SqlWords): SqlWords {
    const plain: string[] = [];
    for (let at = 0; at < words.length; at++) {
        const isCast = words[at] === '::' || (words[at] === ':' && words[at + 1] === ':');
        if (!isCast) {
            plain.push(words[at]);
            continue;
        }
        at += words[at] === '::' ? 1 : 2;
        while (words[at + 1] === '.') at += 2;
        while (TYPE_REST.has(words[at + 1])) at++;
        if (words[at + 1] === '(' && /^\d+$/.test(words[at + 2])) at = words.indexOf(')', at);
        while (TYPE_REST.has(words[at + 1])) at++;
        while (words[at + 1] === '[') at = words.indexOf(']', at);
    }
    return plain;
}

/** `role = ANY (ARRAY['a', 'b'])` as `role in ('a', 'b')`, which is what was typed. */
function withLists(words: SqlWords): SqlWords {
    const at = words.findIndex((word, index) => word === '=' && words[index + 1] === 'any' && words[index + 2] === '(' && words.slice(index + 3).find((next) => next !== '(') === 'array');
    if (at === -1) return words;
    const open = words.indexOf('[', at);
    const close = words.indexOf(']', open);
    let end = close;
    for (let depth = words.slice(at, open).filter((word) => word === '(').length; depth > 0 && end < words.length; ) if (words[++end] === ')') depth--;
    return withLists([...words.slice(0, at), 'in', '(', ...words.slice(open + 1, close), ')', ...words.slice(end + 1)]);
}
