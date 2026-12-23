#!/usr/bin/env python3
"""Comprehensive 5-category SQL database audit suite (D97-D99). Run via tests/run.sh."""
import os
import pathlib
import subprocess
import sys

BASE = os.environ.get('WARDPRAVAH_TEST_URL') or sys.exit('Run tests/run.sh instead.')
ROOT = pathlib.Path(__file__).resolve().parent.parent
AUDIT_SQL = ROOT / 'db' / 'tests' / 'comprehensive_audit.sql'

SCRATCH_DIR = '/tmp/scratch_pgdata'
SCRATCH_LOG = '/tmp/scratch_pg.log'
SCRATCH_PORT = '5439'
SCRATCH_DB = 'wardpravah_scratch'
SCRATCH_URL = f'postgres://postgres@db:{SCRATCH_PORT}/{SCRATCH_DB}?sslmode=disable'

passed = 0


def check(ok, what):
    global passed
    assert ok, what
    passed += 1
    print('ok  ', what)


def db_exec(cmd):
    return subprocess.check_output(
        ['docker', 'compose', 'exec', '-T', 'db', 'sh', '-c', cmd],
        text=True,
    )


def db_psql(port, db, user, sql):
    return subprocess.check_output(
        ['docker', 'compose', 'exec', '-T', 'db', 'psql',
         '-h', '127.0.0.1', '-p', str(port), '-U', user, '-d', db,
         '-v', 'ON_ERROR_STOP=1', '-q', '-tA'],
        input=sql,
        text=True,
    ).strip()


def db_psql_fails(port, db, user, sql, *needles):
    res = subprocess.run(
        ['docker', 'compose', 'exec', '-T', 'db', 'psql',
         '-h', '127.0.0.1', '-p', str(port), '-U', user, '-d', db,
         '-v', 'ON_ERROR_STOP=1', '-q'],
        input=sql,
        capture_output=True,
        text=True,
    )
    return res.returncode != 0 and any(n in res.stderr for n in needles)


def dbmate(*args):
    subprocess.run(
        ['docker', 'compose', 'run', '--rm', '--no-deps', '-T',
         '-e', f'DATABASE_URL={SCRATCH_URL}',
         'migrate', '--no-dump-schema', *args],
        check=True,
        stdout=subprocess.DEVNULL,
    )


CATALOG_SNAPSHOT_QUERIES = {
    'enums': """
        SELECT t.typname || ':' || e.enumsortorder || ':' || e.enumlabel
          FROM pg_type t
          JOIN pg_enum e ON e.enumtypid = t.oid
          JOIN pg_namespace n ON n.oid = t.typnamespace
         WHERE n.nspname = 'public'
         ORDER BY t.typname, e.enumsortorder
    """,
    'columns': """
        SELECT table_name || '.' || ordinal_position || '.' || column_name || ':'
               || data_type || ':' || udt_name || ':' || is_nullable || ':'
               || coalesce(column_default, '')
          FROM information_schema.columns
         WHERE table_schema = 'public'
         ORDER BY table_name, ordinal_position
    """,
    'views': """
        SELECT viewname || ':' || md5(definition)
          FROM pg_views
         WHERE schemaname = 'public'
         ORDER BY viewname
    """,
    'rls_tables': """
        SELECT c.relname || ':' || c.relrowsecurity || ':' || c.relforcerowsecurity
          FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relkind = 'r'
         ORDER BY c.relname
    """,
    'policies': """
        SELECT tablename || '.' || policyname || ':' || permissive || ':'
               || array_to_string(roles, ',') || ':' || cmd || ':'
               || coalesce(qual, '') || ':' || coalesce(with_check, '')
          FROM pg_policies
         WHERE schemaname = 'public'
         ORDER BY tablename, policyname
    """,
    'indexes': """
        SELECT tablename || '.' || indexname || ':' || indexdef
          FROM pg_indexes
         WHERE schemaname = 'public'
         ORDER BY tablename, indexname
    """,
    'constraints': """
        SELECT r.relname || '.' || c.conname || ':' || c.contype::text || ':' || pg_get_constraintdef(c.oid)
          FROM pg_constraint c
          JOIN pg_class r ON r.oid = c.conrelid
          JOIN pg_namespace n ON n.oid = r.relnamespace
         WHERE n.nspname = 'public'
         ORDER BY r.relname, c.conname
    """,
    'triggers': """
        SELECT r.relname || '.' || t.tgname || ':' || pg_get_triggerdef(t.oid)
          FROM pg_trigger t
          JOIN pg_class r ON r.oid = t.tgrelid
          JOIN pg_namespace n ON n.oid = r.relnamespace
         WHERE n.nspname = 'public' AND NOT t.tgisinternal
         ORDER BY r.relname, t.tgname
    """,
    'functions': """
        SELECT p.proname || '(' || pg_get_function_identity_arguments(p.oid) || '):'
               || p.prosecdef::text || ':' || coalesce(array_to_string(p.proconfig, ','), '')
          FROM pg_proc p
          JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public'
           AND NOT EXISTS (
             SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e'
           )
         ORDER BY p.proname, pg_get_function_identity_arguments(p.oid)
    """,
    'table_grants': """
        SELECT grantee || ':' || table_name || ':' || privilege_type
          FROM information_schema.role_table_grants
         WHERE table_schema = 'public'
           AND grantee IN ('wardpravah_app', 'auditor', 'wardpravah_qa')
         ORDER BY grantee, table_name, privilege_type
    """,
    'column_grants': """
        SELECT grantee || ':' || table_name || '.' || column_name || ':' || privilege_type
          FROM information_schema.role_column_grants
         WHERE table_schema = 'public'
           AND grantee IN ('wardpravah_app', 'auditor', 'wardpravah_qa')
         ORDER BY grantee, table_name, column_name, privilege_type
    """,
    'routine_grants': """
        SELECT grantee || ':' || routine_name || ':' || privilege_type
          FROM information_schema.role_routine_grants
         WHERE routine_schema = 'public'
           AND grantee IN ('wardpravah_app', 'auditor', 'wardpravah_qa')
         ORDER BY grantee, routine_name, privilege_type
    """,
    'qa_role_settings': """
        SELECT r.rolname || ':' || coalesce(array_to_string(s.setconfig, ','), '')
          FROM pg_roles r
          LEFT JOIN pg_db_role_setting s ON s.setrole = r.oid AND s.setdatabase = 0
         WHERE r.rolname IN ('wardpravah_app', 'auditor', 'wardpravah_qa')
         ORDER BY r.rolname
    """,
    'set_config_acl': """
        SELECT coalesce(proacl::text, 'NULL')
          FROM pg_proc
         WHERE oid = 'pg_catalog.set_config(text,text,boolean)'::regprocedure
    """,
}


def test_category_a_migrations():
    start_cmd = (
        f'rm -rf {SCRATCH_DIR} {SCRATCH_LOG} && '
        f'mkdir -p {SCRATCH_DIR} && chown postgres:postgres {SCRATCH_DIR} && '
        f'su -s /bin/sh postgres -c "'
        f'initdb -D {SCRATCH_DIR} -U postgres --auth=trust >/dev/null && '
        f'printf \'\\nhost all all 0.0.0.0/0 trust\\n\' >> {SCRATCH_DIR}/pg_hba.conf && '
        f'pg_ctl -D {SCRATCH_DIR} -l {SCRATCH_LOG} -o \\"-h \'*\' -p {SCRATCH_PORT} -k /tmp\\" start >/dev/null && '
        f'createdb -h 127.0.0.1 -p {SCRATCH_PORT} -U postgres {SCRATCH_DB}"'
    )
    stop_cmd = (
        f'su -s /bin/sh postgres -c "pg_ctl -D {SCRATCH_DIR} -m immediate stop >/dev/null 2>&1 || true" && '
        f'rm -rf {SCRATCH_DIR} {SCRATCH_LOG}'
    )

    try:
        db_exec(start_cmd)
        check(db_psql(SCRATCH_PORT, SCRATCH_DB, 'postgres', 'SELECT 1') == '1',
              'Category A: ephemeral scratch PostgreSQL cluster started')

        migration_files = sorted((ROOT / 'db' / 'migrations').glob('*.sql'))
        total_migs = len(migration_files)
        latest_ver = migration_files[-1].name.split('_', 1)[0]
        migs_through_010 = sum(1 for p in migration_files if p.name.split('_', 1)[0] <= '010')
        steps_to_010 = total_migs - migs_through_010

        # 1. Fresh 001 -> latest up
        dbmate('up')
        count_up = db_psql(SCRATCH_PORT, SCRATCH_DB, 'postgres', 'SELECT count(*) FROM schema_migrations')
        check(count_up == str(total_migs),
              f'Category A: fresh 001->{latest_ver} applied all {total_migs} migrations (got {count_up})')

        # 2. Partial rollback latest -> 010 -> latest
        for _ in range(steps_to_010):
            dbmate('down')
        mid_count = db_psql(SCRATCH_PORT, SCRATCH_DB, 'postgres', 'SELECT count(*) FROM schema_migrations')
        mid_max = db_psql(SCRATCH_PORT, SCRATCH_DB, 'postgres', 'SELECT max(version) FROM schema_migrations')
        qa_role_exists = db_psql(SCRATCH_PORT, SCRATCH_DB, 'postgres',
                                 "SELECT count(*) FROM pg_roles WHERE rolname = 'wardpravah_qa'")
        check(mid_count == str(migs_through_010) and mid_max == '010' and qa_role_exists == '0',
              f'Category A: partial rollback {latest_ver}->010 cleanly reverted 011..{latest_ver} (count={mid_count}, max={mid_max})')

        dbmate('up')
        reup_count = db_psql(SCRATCH_PORT, SCRATCH_DB, 'postgres', 'SELECT count(*) FROM schema_migrations')
        check(reup_count == str(total_migs),
              f'Category A: partial re-apply 010->{latest_ver} restored {total_migs} migrations (got {reup_count})')

        # 3. Full rollback latest -> 001 -> latest
        for _ in range(total_migs):
            dbmate('down')
        zero_count = db_psql(SCRATCH_PORT, SCRATCH_DB, 'postgres', 'SELECT count(*) FROM schema_migrations')
        rem_tables = db_psql(
            SCRATCH_PORT, SCRATCH_DB, 'postgres',
            "SELECT count(*) FROM pg_tables WHERE schemaname = 'public' "
            "AND tablename NOT IN ('spatial_ref_sys', 'schema_migrations')",
        )
        rem_roles = db_psql(
            SCRATCH_PORT, SCRATCH_DB, 'postgres',
            "SELECT count(*) FROM pg_roles WHERE rolname IN ('wardpravah_app', 'auditor', 'wardpravah_qa')",
        )
        check(zero_count == '0' and rem_tables == '0' and rem_roles == '0',
              f'Category A: full rollback {latest_ver}->001 removed all app tables, migrations, and roles')

        dbmate('up')
        final_count = db_psql(SCRATCH_PORT, SCRATCH_DB, 'postgres', 'SELECT count(*) FROM schema_migrations')
        check(final_count == str(total_migs),
              f'Category A: full re-apply 001->{latest_ver} restored {total_migs} migrations (got {final_count})')

        # 4. Exact schema contract & catalog parity against main wardpravah DB
        for section, query in CATALOG_SNAPSHOT_QUERIES.items():
            expected = db_psql(5432, 'wardpravah', 'postgres', query)
            actual = db_psql(SCRATCH_PORT, SCRATCH_DB, 'postgres', query)
            if expected != actual:
                exp_lines = set(expected.splitlines())
                act_lines = set(actual.splitlines())
                raise AssertionError(
                    f'Catalog parity mismatch in {section}:\n'
                    f'  only in wardpravah: {sorted(exp_lines - act_lines)[:5]}\n'
                    f'  only in scratch:    {sorted(act_lines - exp_lines)[:5]}'
                )
            check(True, f'Category A: schema parity verified ({section})')
    finally:
        db_exec(stop_cmd)


def test_categories_b_to_e_sql():
    res = subprocess.run(
        ['docker', 'compose', 'exec', '-T', 'db', 'psql',
         '-U', 'postgres', '-d', 'wardpravah', '-v', 'ON_ERROR_STOP=1'],
        input=AUDIT_SQL.read_text(encoding='utf-8'),
        capture_output=True,
        text=True,
    )
    if res.returncode != 0:
        print(res.stdout)
        print(res.stderr, file=sys.stderr)
        raise AssertionError(f'comprehensive_audit.sql failed with exit code {res.returncode}')
    for cat in ['CATEGORY B PASSED', 'CATEGORY C PASSED', 'CATEGORY D PASSED', 'CATEGORY E PASSED',
                'ALL COMPREHENSIVE DB AUDIT TESTS PASSED']:
        check(cat in res.stdout, f'SQL audit output confirmed: {cat}')


def test_category_d_qa_session_defaults():
    # Direct login connection as wardpravah_qa verifies role-level ALTER ROLE ... SET defaults.
    check(db_psql(5432, 'wardpravah', 'wardpravah_qa', 'SHOW default_transaction_read_only;') == 'on',
          'Category D (session): wardpravah_qa default_transaction_read_only = on')
    check(db_psql(5432, 'wardpravah', 'wardpravah_qa', 'SHOW transaction_read_only;') == 'on',
          'Category D (session): wardpravah_qa starts transactions READ ONLY')
    check(db_psql(5432, 'wardpravah', 'wardpravah_qa', 'SHOW statement_timeout;') == '3s',
          'Category D (session): wardpravah_qa statement_timeout = 3s')
    check(db_psql_fails(5432, 'wardpravah', 'wardpravah_qa',
                        'CREATE TEMP TABLE qa_sneak(x int);', 'read-only transaction'),
          'Category D (session): wardpravah_qa cannot CREATE TEMP TABLE')
    check(db_psql_fails(
        5432, 'wardpravah', 'wardpravah_qa',
        "BEGIN READ ONLY; SELECT qa_set_context(ARRAY['K/W']::ward_code[], 500); SELECT pg_sleep(1.5); COMMIT;",
        'statement timeout', 'canceling statement',
    ), 'Category D (session): qa_set_context timeout aborts slow query')
    check(db_psql_fails(
        5432, 'wardpravah', 'wardpravah_qa',
        "SELECT pg_catalog.set_config('app.allowed_wards', 'G/N', true);",
        'permission denied',
    ), 'Category D (session): wardpravah_qa denied pg_catalog.set_config')


def main():
    test_category_a_migrations()
    test_categories_b_to_e_sql()
    test_category_d_qa_session_defaults()
    print(f'ALL {passed} DB AUDIT CHECKS PASSED')


if __name__ == '__main__':
    main()
