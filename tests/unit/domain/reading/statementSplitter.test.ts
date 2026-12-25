import { describe, expect, it } from 'vitest';
import { getDialect, type DialectId } from '../../../../src/domain/dialects';
import { splitStatements } from '../../../../src/domain/reading/statementSplitter';

const split = (sql: string, dialect: DialectId = 'postgresql') => splitStatements(sql, getDialect(dialect).lexicalRules);
const texts = (sql: string, dialect?: DialectId) => split(sql, dialect).statements.map((statement) => statement.sql);

describe('splitStatements', () => {
    it('ends a statement at a semicolon, not at one in a string, a comment or a quoted name', () => {
        expect(texts(`SELECT ';' AS "a;b" /* ; */ -- ;\n; SELECT 2`)).toEqual([`SELECT ';' AS "a;b"`, 'SELECT 2']);
    });

    it('reads dollar quotes in PostgreSQL', () => {
        const body = 'CREATE FUNCTION f() RETURNS int LANGUAGE sql AS $body$ SELECT 1; SELECT $$x;$$; $body$';
        expect(texts(`${body}; SELECT 2;`)).toEqual([body, 'SELECT 2']);
    });

    it('takes a backslash as an escape in E strings only', () => {
        expect(texts(`SELECT 'a\\'; SELECT E'b\\'; c'; SELECT 3`)).toEqual([`SELECT 'a\\'`, `SELECT E'b\\'; c'`, 'SELECT 3']);
    });

    it('keeps the BEGIN ... END body of a routine together', () => {
        const trigger = 'CREATE TRIGGER t BEFORE INSERT ON a FOR EACH ROW BEGIN IF NEW.x THEN SET NEW.y = CASE WHEN 1 THEN 2 END; END IF; SET NEW.z = 1; END';
        expect(texts(`${trigger}; SELECT 2;`, 'mysql')).toEqual([trigger, 'SELECT 2']);
    });

    it('follows DELIMITER in MySQL', () => {
        const sql = 'DELIMITER //\nCREATE PROCEDURE p() BEGIN SELECT 1; SELECT 2; END//\nDELIMITER ;\nSELECT 3;';
        expect(texts(sql, 'mysql')).toEqual(['CREATE PROCEDURE p() BEGIN SELECT 1; SELECT 2; END', 'SELECT 3']);
    });

    it('reads what each database quotes and comments in its own way', () => {
        expect(texts("# a; b\nSELECT 1; SELECT 'it\\'s; fine'; SELECT `a;b`", 'mysql')).toEqual(['SELECT 1', "SELECT 'it\\'s; fine'", 'SELECT `a;b`']);
        expect(texts('/* a /* ; */ ; */ SELECT $1; SELECT a$b; SELECT $a$ x $$ ; $$ y $a$')).toEqual(['SELECT $1', 'SELECT a$b', 'SELECT $a$ x $$ ; $$ y $a$']);
        expect(texts('SELECT [a]]b;c]; SELECT 2', 'mssql')).toEqual(['SELECT [a]]b;c]', 'SELECT 2']);
        expect(texts('CREATE TEMP TRIGGER IF NOT EXISTS t AFTER INSERT ON a BEGIN SELECT 1; SELECT 2; END; BEGIN TRANSACTION; COMMIT; -- done', 'sqlite')).toEqual([
            'CREATE TEMP TRIGGER IF NOT EXISTS t AFTER INSERT ON a BEGIN SELECT 1; SELECT 2; END',
            'BEGIN TRANSACTION',
            'COMMIT',
        ]);
    });

    it('does not let a statement that is still being typed swallow the ones below it', () => {
        const { statements } = split('CREATE TABLE a (\n  id int\n\nCREATE TABLE b (id int);');
        expect(statements.map(({ sql, missingTerminator }) => [sql, missingTerminator])).toEqual([
            ['CREATE TABLE a (\n  id int', ';'],
            ['CREATE TABLE b (id int)', undefined],
        ]);
    });

    it('tells one more change of an ALTER TABLE from a new statement', () => {
        const alter = 'ALTER TABLE a\nALTER COLUMN b TYPE text,\nALTER c SET NOT NULL';
        expect(texts(`${alter};\nALTER TABLE a DROP d`)).toEqual([alter, 'ALTER TABLE a DROP d']);
        expect(texts('ALTER TABLE a DROP b\nALTER TABLE a DROP c;')).toEqual(['ALTER TABLE a DROP b', 'ALTER TABLE a DROP c']);
    });

    it('ends a batch at GO in SQL Server, with or without semicolons', () => {
        const sql = 'CREATE TABLE [a;b] (go int)\nGO\nCREATE TRIGGER t ON x AFTER INSERT AS\nBEGIN TRY BEGIN TRAN; SELECT 1; END TRY BEGIN CATCH THROW; END CATCH\ngo\nSELECT 2;';
        expect(texts(sql, 'mssql')).toEqual(['CREATE TABLE [a;b] (go int)', 'CREATE TRIGGER t ON x AFTER INSERT AS\nBEGIN TRY BEGIN TRAN; SELECT 1; END TRY BEGIN CATCH THROW; END CATCH', 'SELECT 2']);
    });

    it('keeps a PL/SQL routine whole up to the slash', () => {
        const routine = "CREATE OR REPLACE PROCEDURE p IS\n  n NUMBER := 4 / 2;\nBEGIN\n  t := q'[it's; fine]';\nEND;";
        expect(texts(`${routine}\n/\nCREATE TABLE a (event DATE);\nCREATE TYPE BODY b AS MEMBER PROCEDURE p IS BEGIN NULL; END; END;\n/`, 'oracle')).toEqual([
            routine,
            'CREATE TABLE a (event DATE)',
            'CREATE TYPE BODY b AS MEMBER PROCEDURE p IS BEGIN NULL; END; END;',
        ]);
        const { statements } = split(`${routine}\nCREATE TABLE a (id NUMBER);`, 'oracle');
        expect(statements.map(({ sql, missingTerminator }) => [sql, missingTerminator])).toEqual([[routine, '/'], ['CREATE TABLE a (id NUMBER)', undefined]]);
    });

    it('says what is left open', () => {
        expect(split("SELECT 'abc").unclosed).toEqual({ start: 7, what: 'quote' });
        expect(split('SELECT 1 /* abc').unclosed).toEqual({ start: 9, what: 'comment' });
        // The quote after `a` is missing. The text ends in the last quote, but that is not the one to point at.
        expect(split("SELECT 'a;\nSELECT 'b';").unclosed).toEqual({ start: 7, what: 'quote' });
    });
});
