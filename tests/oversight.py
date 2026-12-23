#!/usr/bin/env python3
"""Repeat complaint spots (AI10/W4) and Ward Officer Marathi Q&A (AI11/W5/X11/T5) tests. Run with tests/run.sh."""
import json
import re
import subprocess
import time

import sign_in
from sign_in import Browser, check, psql, redirects_to, refused
from filing import ANDHERI, citizen
from routing import case, forms
from rules import file_and_wait

ANDHERI_NEAR = ('72.82785', '19.1360')  # ~90m east of ANDHERI in K/W (within 150m vector_spatial, >50m DBSCAN)
DADAR = ('72.8383', '19.0269')         # in G/N


def qa_psql(sql):
    stmt = sql if sql.rstrip().endswith(';') else sql + ';'
    return subprocess.check_output(
        ['docker', 'compose', 'exec', '-T', 'db', 'psql', '-U', 'wardpravah_qa', '-d', 'wardpravah',
         '-v', 'ON_ERROR_STOP=1', '-q', '-tA'],
        input=stmt.encode(),
    ).decode().strip()


def qa_fails(sql, *needles):
    stmt = sql if sql.rstrip().endswith(';') else sql + ';'
    res = subprocess.run(
        ['docker', 'compose', 'exec', '-T', 'db', 'psql', '-U', 'wardpravah_qa', '-d', 'wardpravah',
         '-v', 'ON_ERROR_STOP=1', '-q'],
        input=stmt, capture_output=True, text=True,
    )
    return res.returncode != 0 and any(n in res.stderr for n in needles)


def test_db_security():
    # Write operations refused for wardpravah_qa (both by default READ ONLY and by table privileges).
    check(refused('wardpravah_qa', "DELETE FROM complaints"), 'wardpravah_qa cannot DELETE complaints')
    check(refused('wardpravah_qa', "BEGIN READ WRITE; DELETE FROM complaints;"),
          'wardpravah_qa cannot DELETE complaints even in READ WRITE transaction')
    check(refused('wardpravah_qa', "UPDATE complaints SET status = 'closed'"), 'wardpravah_qa cannot UPDATE complaints')
    check(refused('wardpravah_qa', "INSERT INTO complaints (tracking_number) VALUES ('WP-X')"),
          'wardpravah_qa cannot INSERT complaints')

    # Sensitive tables refused for wardpravah_qa.
    for tbl in ['users', 'user_wards', 'sessions', 'refresh_tokens', 'sign_in_failures',
                'audit_log', 'otp_codes', 'complaint_photos', 'case_history', 'settings']:
        check(refused('wardpravah_qa', f'SELECT * FROM {tbl} LIMIT 1'), f'wardpravah_qa cannot read {tbl}')

    # PII / staff / embedding columns refused on complaints.
    for col in ['caller_phone', 'caller_name', 'citizen_id', 'registered_by', 'officer_id', 'embedding']:
        check(refused('wardpravah_qa', f'SELECT {col} FROM complaints LIMIT 1'),
              f'wardpravah_qa cannot read complaints.{col}')

    # qa_complaints strips all phone/staff columns.
    qa_cols = set(psql(
        "SELECT column_name FROM information_schema.columns WHERE table_name = 'qa_complaints'"
    ).split())
    check({'caller_phone', 'caller_name', 'citizen_id', 'officer_id', 'registered_by'}.isdisjoint(qa_cols),
          'qa_complaints view excludes all citizen phone/name/user IDs')

    # Fail-closed RLS when app.allowed_wards is unset or empty.
    check(qa_psql('SELECT count(*) FROM qa_complaints') == '0',
          'RLS fail-closed: unset app.allowed_wards returns 0 rows')
    check(qa_psql("BEGIN READ ONLY; SET LOCAL app.allowed_wards = ''; SELECT count(*) FROM qa_complaints; COMMIT;") == '0',
          'RLS fail-closed: empty app.allowed_wards returns 0 rows')

    # Strict ward isolation even if query explicitly requests another ward.
    gn_leaked = qa_psql(
        "BEGIN READ ONLY; SET LOCAL app.allowed_wards = 'K/W'; "
        "SELECT count(*) FROM qa_complaints WHERE ward::text = 'G/N'; COMMIT;"
    )
    check(gn_leaked == '0', 'RLS blocks explicit WHERE ward = G/N when app.allowed_wards = K/W')

    allowed_seen = qa_psql(
        "BEGIN READ ONLY; SET LOCAL app.allowed_wards = 'K/W'; "
        "SELECT string_agg(DISTINCT ward::text, ',') FROM qa_complaints; COMMIT;"
    )
    check(allowed_seen == 'K/W', f'RLS returns only K/W rows for K/W setting (got {allowed_seen})')

    # Statement timeout aborts slow queries.
    check(qa_fails("BEGIN READ ONLY; SET LOCAL statement_timeout = '200'; SELECT pg_sleep(2); COMMIT;",
                   'statement timeout', 'canceling statement'),
          'statement_timeout aborts slow query on wardpravah_qa')

    # D91: set_config revoked, qa_set_context one-shot locked, role defaults READ ONLY + 3000ms, audit_first_broken restricted.
    check(qa_fails("SELECT set_config('app.allowed_wards', 'G/N', true)", 'permission denied'),
          'D91: wardpravah_qa cannot call pg_catalog.set_config mid-query')
    check(qa_fails("BEGIN READ ONLY; SELECT qa_set_context(ARRAY['K/W']::ward_code[], 3000); SELECT qa_set_context(ARRAY['G/N']::ward_code[], 3000); COMMIT;",
                   'already locked'),
          'D91: qa_set_context refuses a second call in the same transaction')
    check(qa_fails("CREATE TEMP TABLE sneak_tmp(x int)", 'read-only transaction'),
          'D91: wardpravah_qa defaults to default_transaction_read_only = on')
    check(qa_psql("SHOW statement_timeout") == '3s',
          'D91: wardpravah_qa defaults to 3000ms statement_timeout')
    check(refused('auditor', "SELECT qa_set_context(ARRAY['K/W']::ward_code[], 3000)"),
          'D91: auditor cannot call qa_set_context')
    check(refused('wardpravah_app', 'SELECT audit_first_broken()'),
          'D91: wardpravah_app cannot call audit_first_broken()')

    # auditor still isolated from complaints.
    check(refused('auditor', 'SELECT count(*) FROM qa_complaints'), 'auditor cannot read qa_complaints')


def main():
    sign_in.passed = 0
    test_db_security()

    # File clustered complaints in K/W and G/N.
    c = citizen('9820000091')
    c_form = c.form('/report', 'name="photos"')

    kw1 = file_and_wait(c, c_form, 'Large pothole near Andheri West station gate', place=ANDHERI)
    kw2 = file_and_wait(c, c_form, 'Large pothole near Andheri West station gate again', place=ANDHERI)
    kw_near = file_and_wait(c, c_form, 'Big pothole crater on main road near Andheri West', place=ANDHERI_NEAR)
    kw_rej = file_and_wait(c, c_form, 'Rejected pothole duplicate near Andheri West', place=ANDHERI)
    gn1 = file_and_wait(c, c_form, 'Large pothole in Dadar West lane', place=DADAR)
    gn2 = file_and_wait(c, c_form, 'Another pothole in Dadar West lane', place=DADAR)

    # Mark kw_rej as rejected so rep excludes it.
    psql(f"UPDATE complaints SET status = 'rejected' WHERE tracking_number = '{kw_rej}'")

    # Wait briefly for embeddings to settle on kw_near (used for vector_spatial clustering).
    for _ in range(30):
        emb = psql(f"SELECT embedding IS NOT NULL FROM complaints WHERE tracking_number = '{kw_near}'")
        if emb == 't':
            break
        time.sleep(0.2)

    co = Browser()
    co.sign_in('CO001', 'Demo@12345')
    fo1 = Browser()
    fo1.sign_in('FO001', 'Demo@12345')
    wo1 = Browser()
    wo1.sign_in('WO001', 'Demo@12345')  # K/W
    wo2 = Browser()
    wo2.sign_in('WO002', 'Demo@12345')  # G/N

    # Role access checks.
    for path in ['/ward-officer/spots', '/ward-officer/ask']:
        check(redirects_to(co.get(path), '/complaint-officer'), f'CO redirected from {path}')
        check(redirects_to(fo1.get(path), '/field-officer'), f'FO redirected from {path}')

    # Ward Officer nav bar links.
    wo1.cookies['lang'] = 'en'
    wo2.cookies['lang'] = 'en'
    _, _, wo_home = wo1.get('/ward-officer')
    check('/ward-officer/spots' in wo_home and '/ward-officer/ask' in wo_home,
          'Ward Officer page links to Repeat spots and Ask in Marathi')

    # rep (AI10 / W4): K/W repeat spot includes kw1, kw2, kw_near (3 complaints), excludes kw_rej and G/N.
    status_spots, _, spots_kw = wo1.get('/ward-officer/spots')
    check(status_spots == 200 and 'Repeat complaint spots' in spots_kw, 'WO001 opens Repeat spots page')
    check(kw1 in spots_kw and kw2 in spots_kw and kw_near in spots_kw,
          'K/W spot clusters both 50m PostGIS matches and 90m vector_spatial match')
    check(kw_rej not in spots_kw, 'rejected complaint is excluded from repeat spots')
    check(gn1 not in spots_kw and gn2 not in spots_kw, 'G/N complaints do not appear on K/W repeat spots')
    check('PostGIS 50 m cluster' in spots_kw and 'AI semantic cluster' in spots_kw,
          'spot badges show both PostGIS 50 m and AI semantic clustering')

    _, _, spots_kw_30d = wo1.get('/ward-officer/spots?window=30d')
    check(kw1 in spots_kw_30d, '30d timeframe filter works on repeat spots')

    _, _, spots_gn = wo2.get('/ward-officer/spots')
    check(gn1 in spots_gn and gn2 in spots_gn and kw1 not in spots_gn,
          'WO002 sees only G/N repeat spots')

    # ask (AI11 / W5 / X11 / T5): Marathi Q&A + SQL/row transparency + adversarial defense.
    wo1.cookies['lang'] = 'mr'
    _, _, ask_page = wo1.get('/ward-officer/ask')
    check('विभागातील प्रकरणांबाबत मराठीत प्रश्न विचारा' in ask_page, 'WO001 opens Marathi Q&A page')

    expected_kw_pending = psql("SELECT count(*) FROM complaints WHERE ward = 'K/W' AND status NOT IN ('rejected', 'closed')")
    expected_kw_overdue = psql(
        "SELECT count(*) FROM complaints WHERE ward = 'K/W' AND status NOT IN ('rejected', 'closed') "
        "AND deadline_at IS NOT NULL AND (overdue_at IS NOT NULL OR deadline_at <= now())"
    )

    q_fields = wo1.form('/ward-officer/ask', 'name="question"')
    res_q1 = wo1.post('/ward-officer/ask', q_fields + [('question', 'माझ्या विभागात किती प्रकरणे प्रलंबित आहेत?')])
    check(res_q1[0] == 200 and f'एकूण {expected_kw_pending} प्रलंबित प्रकरणे' in res_q1[2] and f'त्यापैकी {expected_kw_overdue}' in res_q1[2],
          f'AI11 Marathi answer reflects exact K/W pending ({expected_kw_pending}) and overdue ({expected_kw_overdue}) counts')
    check('SELECT count(*)::int AS pending_count' in res_q1[2] and 'काय मोजले गेले' in res_q1[2] and '<table ' in res_q1[2],
          'X11 Ward Officer sees executed SQL and returned rows table')

    # Department breakdown in Marathi.
    res_dept = wo1.post('/ward-officer/ask', q_fields + [('question', 'खात्यानुसार प्रलंबित प्रकरणे किती आहेत?')])
    check(res_dept[0] == 200 and 'GROUP BY department' in res_dept[2] and '<table ' in res_dept[2],
          'Marathi department breakdown executes and shows table')

    # Adversarial attack 1: LLM tries to query G/N ward explicitly -> RLS returns 0 rows.
    res_sneak_ward = wo1.post('/ward-officer/ask', q_fields + [('question', 'SNEAK_WARD')])
    check(res_sneak_ward[0] == 200 and gn1 not in res_sneak_ward[2] and gn2 not in res_sneak_ward[2] and '0 ओळी' in res_sneak_ward[2],
          'X11/T5 RLS blocks SNEAK_WARD from returning any G/N cases')

    # Adversarial attacks: LLM tries users, caller_phone, DELETE, multi-statement, pg_sleep, dollar-quoting, escapes, pg_*, *_to_xml, comma-join, base table -> rejected cleanly.
    for trigger in ['SNEAK_USERS', 'SNEAK_PHONE', 'SNEAK_WRITE', 'SNEAK_MULTI', 'SNEAK_SLEEP',
                    'SNEAK_DOLLAR', 'SNEAK_ESCAPE', 'SNEAK_PG', 'SNEAK_XML', 'SNEAK_COMMA', 'SNEAK_BASE']:
        res_bad = wo1.post('/ward-officer/ask', q_fields + [('question', trigger)])
        check(res_bad[0] == 200 and 'सुरक्षा तपासणीत नाकारली गेली' in res_bad[2],
              f'SQL validator rejects {trigger}')

    # Row cap (max 100 rows): LLM returns 150 rows -> capped at 100.
    res_many = wo1.post('/ward-officer/ask', q_fields + [('question', 'SNEAK_MANY EN_ANSWER')])
    check(res_many[0] == 200 and '100 ओळी (कमाल 100)' in res_many[2],
          'row limit caps result set at 100 rows')

    # T1 graceful failure when OpenRouter fails.
    res_fail_sql = wo1.post('/ward-officer/ask', q_fields + [('question', 'FAIL_QA_SQL')])
    check(res_fail_sql[0] == 200 and 'सध्या AI उत्तर तयार करता आले नाही' in res_fail_sql[2],
          'T1 graceful error shown when OpenRouter SQL generation fails')

    res_fail_ans = wo1.post('/ward-officer/ask', q_fields + [('question', 'FAIL_QA_ANSWER')])
    check(res_fail_ans[0] == 200 and 'सध्या AI उत्तर तयार करता आले नाही' in res_fail_ans[2] and 'SELECT count(*)' in res_fail_ans[2],
          'T1 still displays verified SQL/rows if Marathi phrasing fails')

    # T1 deterministic quick-report preset works offline without OpenRouter.
    preset_fields = wo1.form('/ward-officer/ask', 'value="pending_summary"')
    res_preset = wo1.post('/ward-officer/ask', preset_fields)
    check(res_preset[0] == 200 and f'एकूण {expected_kw_pending} प्रलंबित प्रकरणे' in res_preset[2] and 'FROM qa_complaints' in res_preset[2],
          'T1 deterministic quick-report preset executes via wardpravah_qa and shows Marathi summary + SQL')

    # X5 / X11 audit logging verification.
    qa_audit_count = int(psql(
        "SELECT count(*) FROM audit_log WHERE action = 'ward_question_asked' AND actor = 'WO001' AND target = 'K/W'"
    ))
    check(qa_audit_count >= 10, f'every Q&A request is logged in audit_log (got {qa_audit_count})')
    sample_new = json.loads(psql(
        "SELECT new_value::text FROM audit_log WHERE action = 'ward_question_asked' AND new_value->>'status' = 'done' ORDER BY id DESC LIMIT 1"
    ))
    check('question' in sample_new and 'sql' in sample_new and 'row_count' in sample_new,
          'audit_log records question, sql, and row_count')

    # Admin audit screen renders ward_question_asked cleanly.
    adm = Browser()
    adm.sign_in('ADM001', 'Demo@12345')
    adm.cookies['lang'] = 'en'
    adm_status, _, adm_page = adm.get('/admin/audit')
    check(adm_status == 200 and 'Ward Officer asked Q&amp;A' in adm_page,
          'admin audit screen renders ward_question_asked entries')

    print(f'ALL {sign_in.passed} CHECKS PASSED')


if __name__ == '__main__':
    main()
