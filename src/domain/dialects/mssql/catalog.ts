import type { SqlWords } from '../../schema/types';
import type { DatabaseCatalog, RunQuery } from '../dialect';
import { writeTables, type CatalogTable } from '../tableScript';
import { endStatement } from './endStatement';
import { naming } from './naming';

const OBJECT_KINDS = new Set(['view', 'trigger', 'function', 'procedure', 'type', 'sequence', 'synonym', 'schema']);
const TEXT_TYPES = new Set(['char', 'varchar', 'nchar', 'nvarchar', 'text', 'ntext']);

/** SQL Server keeps views and routines as they were written. Tables are put together from its catalog. */
export const catalog: DatabaseCatalog = {
    readScript: async (query, otherSchemas) => {
        const read = readerOf(query, otherSchemas);
        const statements = [
            ...(await read.schemas()),
            ...(await read.types()),
            ...(await read.sequences()),
            ...writeTables(await read.tables()),
            ...(await read.indexes()),
            ...(await read.synonyms()),
            ...(await read.modules()),
        ];
        return statements.map((sql) => `${endStatement(sql.trim().replace(/;$/, ''))}\n`).join('\n');
    },
    readsObject: ({ kind }) => OBJECT_KINDS.has(kind),
    // N'text' is text all the same.
    plainExpression: (words) => withLists(words.filter((word, index) => !(word === 'n' && words[index + 1]?.startsWith("'")))),
    isImpliedIndex: () => false,
    writesAllOptions: false,
    hasTransactionalDdl: true,
    rowRules: {
        // LEN leaves out the spaces at the end.
        lengthOf: (column) => `(LEN(${column} + N'x') - 1)`,
        doesNotConvert: (column, type) => (TEXT_TYPES.has(type[0]) ? undefined : `TRY_CONVERT(${type.join(' ')}, ${column}) IS NULL`),
        uniqueCountsNulls: true,
        fillsRequiredColumns: false,
    },
};

const text = (value: string) => `N'${value.replaceAll("'", "''")}'`;
const name = (value: unknown) => naming.write(String(value));

function readerOf(query: RunQuery, otherSchemas: readonly string[]) {
    const isRead = (schemaId: string) => `(${schemaId} = SCHEMA_ID()${otherSchemas.length > 0 ? ` OR SCHEMA_NAME(${schemaId}) IN (${otherSchemas.map(text).join(', ')})` : ''})`;
    /** Two columns: the schema, empty for the one everything is in, and the name. */
    const named = (schemaId: string, value: string) => `NULLIF(SCHEMA_NAME(${schemaId}), SCHEMA_NAME()), ${value}`;
    const join = (schema: unknown, value: unknown) => (schema === null ? name(value) : `${name(schema)}.${name(value)}`);
    const typeOf = (column: string) =>
        `CASE WHEN ${column}.user_type_id > 256 THEN QUOTENAME(TYPE_NAME(${column}.user_type_id)) ELSE TYPE_NAME(${column}.user_type_id) END + CASE
            WHEN TYPE_NAME(${column}.user_type_id) IN ('nchar', 'nvarchar') THEN '(' + IIF(${column}.max_length = -1, 'max', CAST(${column}.max_length / 2 AS varchar(10))) + ')'
            WHEN TYPE_NAME(${column}.user_type_id) IN ('char', 'varchar', 'binary', 'varbinary') THEN '(' + IIF(${column}.max_length = -1, 'max', CAST(${column}.max_length AS varchar(10))) + ')'
            WHEN TYPE_NAME(${column}.user_type_id) IN ('decimal', 'numeric') THEN CONCAT('(', ${column}.precision, ', ', ${column}.scale, ')')
            WHEN TYPE_NAME(${column}.user_type_id) IN ('datetime2', 'time', 'datetimeoffset') AND ${column}.scale <> 7 THEN CONCAT('(', ${column}.scale, ')') ELSE '' END`;
    const isTable = `t.is_ms_shipped = 0 AND ${isRead('t.schema_id')}`;

    return {
        schemas: async () => (otherSchemas.length === 0 ? [] : (await query(`SELECT s.name FROM sys.schemas s WHERE s.name IN (${otherSchemas.map(text).join(', ')}) ORDER BY s.schema_id`)).map(([schema]) => `CREATE SCHEMA ${name(schema)}`)),

        types: async () =>
            (await query(`SELECT ${named('t.schema_id', 't.name')}, TYPE_NAME(t.system_type_id), t.max_length, t.precision, t.scale, t.is_nullable FROM sys.types t WHERE t.is_user_defined = 1 AND t.is_table_type = 0 AND ${isRead('t.schema_id')} ORDER BY t.user_type_id`)).map(
                ([schema, type, base, length, precision, scale, isNullable]) => `CREATE TYPE ${join(schema, type)} FROM ${baseType(String(base), Number(length), Number(precision), Number(scale))}${isTrue(isNullable) ? '' : ' NOT NULL'}`
            ),

        sequences: async () =>
            (await query(`SELECT ${named('s.schema_id', 's.name')}, TYPE_NAME(s.user_type_id), CAST(s.start_value AS varchar(40)), CAST(s.increment AS varchar(40)) FROM sys.sequences s WHERE ${isRead('s.schema_id')} ORDER BY s.object_id`)).map(
                ([schema, sequence, type, start, increment]) => `CREATE SEQUENCE ${join(schema, sequence)}${type === 'bigint' ? '' : ` AS ${String(type)}`} START WITH ${String(start)}${increment === '1' ? '' : ` INCREMENT BY ${String(increment)}`}`
            ),

        tables: async (): Promise<CatalogTable[]> => {
            const tables = new Map<unknown, CatalogTable>();
            for (const [id, schema, table] of await query(`SELECT t.object_id, ${named('t.schema_id', 't.name')} FROM sys.tables t WHERE ${isTable} ORDER BY t.object_id`)) {
                tables.set(id, { name: join(schema, table), items: [], foreignKeys: [] });
            }
            const columns = await query(`
                SELECT c.object_id, c.name, k.definition, k.is_persisted, ${typeOf('c')}, NULLIF(c.collation_name, CAST(DATABASEPROPERTYEX(DB_NAME(), 'Collation') AS nvarchar(128)) COLLATE DATABASE_DEFAULT),
                    CAST(i.seed_value AS varchar(40)), CAST(i.increment_value AS varchar(40)), c.is_nullable, IIF(d.is_system_named = 1, NULL, d.name), d.definition,
                    (SELECT STRING_AGG(' CHECK ' + n.definition, '') WITHIN GROUP (ORDER BY n.object_id) FROM sys.check_constraints n WHERE n.parent_object_id = c.object_id AND n.parent_column_id = c.column_id AND n.is_system_named = 1)
                FROM sys.columns c JOIN sys.tables t ON t.object_id = c.object_id LEFT JOIN sys.computed_columns k ON k.object_id = c.object_id AND k.column_id = c.column_id
                LEFT JOIN sys.identity_columns i ON i.object_id = c.object_id AND i.column_id = c.column_id LEFT JOIN sys.default_constraints d ON d.object_id = c.default_object_id
                WHERE ${isTable} ORDER BY c.object_id, c.column_id`);
            for (const [id, column, computed, isPersisted, type, collation, seed, increment, isNullable, defaultName, value, checks] of columns) {
                const definition =
                    computed === null
                        ? [
                              type,
                              collation === null ? '' : `COLLATE ${String(collation)}`,
                              seed === null ? '' : `IDENTITY(${String(seed)},${String(increment)})`,
                              isTrue(isNullable) ? '' : 'NOT NULL',
                              value === null ? '' : `${defaultName === null ? '' : `CONSTRAINT ${name(defaultName)} `}DEFAULT ${String(value)}`,
                              checks === null ? '' : String(checks).trim(),
                          ]
                        : [`AS ${String(computed)}`, isTrue(isPersisted) ? 'PERSISTED' : ''];
                tables.get(id)?.items.push([name(column), ...definition].filter((part) => part !== '').join(' '));
            }

            const constraintName = (isUnnamed: unknown, value: unknown) => (isTrue(isUnnamed) ? '' : `CONSTRAINT ${name(value)} `);
            const keys = await query(`
                SELECT k.parent_object_id, k.is_system_named, k.name, IIF(k.type = 'PK', 'PRIMARY KEY', 'UNIQUE'), i.type_desc COLLATE DATABASE_DEFAULT, ${columnList('i', 0)}
                FROM sys.key_constraints k JOIN sys.tables t ON t.object_id = k.parent_object_id JOIN sys.indexes i ON i.object_id = k.parent_object_id AND i.index_id = k.unique_index_id WHERE ${isTable} ORDER BY k.type, k.object_id`);
            for (const [id, isUnnamed, key, kind, type, list] of keys) {
                const usual = kind === 'PRIMARY KEY' ? 'CLUSTERED' : 'NONCLUSTERED';
                tables.get(id)?.items.push(`${constraintName(isUnnamed, key)}${String(kind)}${type === usual ? '' : ` ${String(type)}`} (${writeList(list)})`);
            }
            for (const [id, isUnnamed, check, definition] of await query(
                `SELECT k.parent_object_id, k.is_system_named, k.name, k.definition FROM sys.check_constraints k JOIN sys.tables t ON t.object_id = k.parent_object_id WHERE ${isTable} AND (k.is_system_named = 0 OR k.parent_column_id = 0) ORDER BY k.object_id`
            )) {
                tables.get(id)?.items.push(`${constraintName(isUnnamed, check)}CHECK ${String(definition)}`);
            }

            const side = (id: string, column: string) =>
                `(SELECT STRING_AGG(CAST(QUOTENAME(COL_NAME(x.${id}, x.${column})) AS nvarchar(max)), ', ') WITHIN GROUP (ORDER BY x.constraint_column_id) FROM sys.foreign_key_columns x WHERE x.constraint_object_id = f.object_id)`;
            const foreignKeys = await query(`
                SELECT f.parent_object_id, f.is_system_named, f.name, ${side('parent_object_id', 'parent_column_id')}, ${named('o.schema_id', 'o.name')}, ${side('referenced_object_id', 'referenced_column_id')},
                    REPLACE(f.delete_referential_action_desc, '_', ' ') COLLATE DATABASE_DEFAULT, REPLACE(f.update_referential_action_desc, '_', ' ') COLLATE DATABASE_DEFAULT
                FROM sys.foreign_keys f JOIN sys.tables t ON t.object_id = f.parent_object_id JOIN sys.objects o ON o.object_id = f.referenced_object_id WHERE ${isTable} ORDER BY f.object_id`);
            for (const [id, isUnnamed, key, from, targetSchema, target, to, onDelete, onUpdate] of foreignKeys) {
                const action = (event: string, value: unknown) => (value === 'NO ACTION' ? '' : ` ON ${event} ${String(value)}`);
                tables.get(id)?.foreignKeys.push({
                    target: join(targetSchema, target),
                    definition: `${constraintName(isUnnamed, key)}FOREIGN KEY (${writeList(from)}) REFERENCES ${join(targetSchema, target)} (${writeList(to)})${action('DELETE', onDelete)}${action('UPDATE', onUpdate)}`,
                });
            }
            return [...tables.values()];
        },

        indexes: async () =>
            (
                await query(`
                    SELECT i.is_unique, i.type_desc COLLATE DATABASE_DEFAULT, i.name, ${named('t.schema_id', 't.name')}, ${columnList('i', 0)}, ${columnList('i', 1)}, i.filter_definition
                    FROM sys.indexes i JOIN sys.tables t ON t.object_id = i.object_id WHERE ${isTable} AND i.type IN (1, 2) AND i.is_primary_key = 0 AND i.is_unique_constraint = 0 ORDER BY i.object_id, i.index_id`)
            ).map(
                ([isUnique, type, index, schema, table, list, included, filter]) =>
                    `CREATE ${isTrue(isUnique) ? 'UNIQUE ' : ''}${type === 'CLUSTERED' ? 'CLUSTERED ' : ''}INDEX ${name(index)} ON ${join(schema, table)} (${writeList(list)})` +
                    `${included === null ? '' : ` INCLUDE (${writeList(included)})`}${filter === null ? '' : ` WHERE ${String(filter)}`}`
            ),

        synonyms: async () => (await query(`SELECT ${named('s.schema_id', 's.name')}, s.base_object_name FROM sys.synonyms s WHERE ${isRead('s.schema_id')} ORDER BY s.object_id`)).map(([schema, synonym, target]) => `CREATE SYNONYM ${join(schema, synonym)} FOR ${String(target)}`),

        modules: async () =>
            (
                await query(`
                    SELECT m.definition FROM sys.sql_modules m JOIN sys.objects o ON o.object_id = m.object_id
                    WHERE o.is_ms_shipped = 0 AND o.type IN ('V', 'FN', 'IF', 'TF', 'P', 'TR') AND m.definition IS NOT NULL AND ${isRead('o.schema_id')} ORDER BY IIF(o.type = 'TR', 1, 0), o.object_id`)
            ).map(([definition]) => String(definition)),
    };
}

/** The columns of an index as one text of names in brackets: the ones it is ordered by, or the ones it only brings along. */
const columnList = (index: string, isIncluded: 0 | 1) =>
    `(SELECT STRING_AGG(CAST(QUOTENAME(COL_NAME(x.object_id, x.column_id)) + IIF(x.is_descending_key = 1, ' DESC', '') AS nvarchar(max)), ', ') WITHIN GROUP (ORDER BY x.key_ordinal, x.index_column_id)
        FROM sys.index_columns x WHERE x.object_id = ${index}.object_id AND x.index_id = ${index}.index_id AND x.is_included_column = ${isIncluded})`;

/** `[id], [Group]` as `id, [Group]`: brackets only where they are needed. */
const writeList = (list: unknown): string => String(list).replace(/\[((?:[^\]]|\]\])*)\]/g, (_, value: string) => name(value.replaceAll(']]', ']')));

/** A bit comes as a boolean from one driver and as a number from another. */
const isTrue = (value: unknown): boolean => value === true || Number(value) === 1;

function baseType(type: string, length: number, precision: number, scale: number): string {
    if (type.endsWith('char') || type.endsWith('binary')) return `${type}(${length === -1 ? 'max' : length / (type.startsWith('n') ? 2 : 1)})`;
    return type === 'decimal' || type === 'numeric' ? `${type}(${precision}, ${scale})` : type;
}

/** `role = 'b' OR role = 'a'` as `role in ('b', 'a')`: SQL Server writes a list out, last value first. */
function withLists(words: SqlWords): SqlWords {
    const isValue = (word: string | undefined) => word !== undefined && /^['\d]/.test(word);
    const bare = words.flatMap((word, index) => (word === '(' && isValue(words[index + 1]) && words[index + 2] === ')' ? [] : word === ')' && isValue(words[index - 1]) && words[index - 2] === '(' ? [] : [word]));
    for (let at = 0; at < bare.length; at++) {
        const column = bare[at];
        const values: string[] = [];
        let end = at;
        while (bare[end] === column && bare[end + 1] === '=' && isValue(bare[end + 2])) {
            values.push(bare[end + 2]);
            end += 3;
            if (bare[end] !== 'or') break;
            end++;
        }
        if (values.length < 2) continue;
        const after = bare[end - 1] === 'or' ? end - 1 : end;
        return withLists([...bare.slice(0, at), column, 'in', '(', ...values.flatMap((value, index) => (index === 0 ? [value] : [',', value])), ')', ...bare.slice(after)]);
    }
    return bare;
}

