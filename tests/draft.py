#!/usr/bin/env python3
"""Field Officer AI gap checking (AI5) and Marathi inspection drafting (AI6) tests (D69-D73). Run with tests/run.sh."""
import json
import re

import sign_in
from sign_in import Browser, check, psql, redirects_to
from filing import JPEG, citizen
from routing import act, case, forms, officer_id
from inspection import post_multipart
from rules import file_and_wait


def main():
    sign_in.passed = 0
    c = citizen('9820000077')
    c_form = c.form('/report', 'name="photos"')

    c1 = file_and_wait(c, c_form, 'Large pothole PHOTO_UNCLEAR on main road')
    c2 = file_and_wait(c, c_form, 'Deep pothole COST_MISMATCH on link road')
    c3 = file_and_wait(c, c_form, 'Streetlight dark FAIL_DRAFT near lane')

    co = Browser()
    co.sign_in('CO001', 'Demo@12345')
    fo1_id = officer_id('FO001')
    fo2_id = officer_id('FO002')

    act(co, 'queue', c1, 'name="officer"', type='pothole', department='roads_traffic', severity='medium', officer=fo1_id)
    act(co, 'queue', c2, 'name="officer"', type='pothole', department='roads_traffic', severity='medium', officer=fo1_id)
    act(co, 'queue', c3, 'name="officer"', type='light_not_working', department='ward_maintenance', severity='medium', officer=fo2_id)

    fo1 = Browser()
    fo1.sign_in('FO001', 'Demo@12345')
    fo2 = Browser()
    fo2.sign_in('FO002', 'Demo@12345')

    c1_id = case(c1, 'id')
    c2_id = case(c2, 'id')
    c3_id = case(c3, 'id')

    # 1. Authorization: unassigned FO cannot trigger AI draft on c1.
    _, _, c1_page = fo1.get(f'/field-officer/{c1_id}')
    check('Check gaps &amp; draft Marathi report (AI)' in c1_page or 'Check gaps & draft Marathi report (AI)' in c1_page,
          'AI draft button renders on inspection form')
    c1_fields, _ = forms(c1_page, 'name="checklistCount"')
    fo2.post(f'/field-officer/{c1_id}', c1_fields + [
        ('id', c1_id), ('checklistCount', '3'), ('severity', 'medium'), ('estimatedCost', '100'), ('report', ''), ('intent', 'ai_draft'),
    ])
    check(psql(f"SELECT count(*) FROM inspections WHERE complaint_id = {c1_id}") == '0',
          'another field officer cannot create draft or trigger AI draft')

    # 2. D70/D71: Incomplete draft + intent=ai_draft saves form + photo first, computes deterministic + AI gaps, and saves Marathi draft.
    res1 = post_multipart(fo1, f'/field-officer/{c1_id}', c1_fields + [
        ('id', c1_id), ('checklistCount', '3'), ('check_0', 'on'), ('note_0', 'Measured 1m pothole'),
        ('remarks', ''), ('severity', 'high'), ('estimatedCost', ''), ('report', 'Existing officer notes'), ('intent', 'ai_draft'),
    ], [('photos', 'site1.jpg', 'image/jpeg', JPEG)])
    check(res1[0] == 200 and 'Draft saved and AI check completed.' in res1[2],
          'intent=ai_draft saves draft and returns AI completion status')
    check(case(c1, 'status') == 'assigned', 'intent=ai_draft keeps case assigned')
    check(psql(f"SELECT count(*) FROM complaint_photos WHERE complaint_id = {c1_id} AND kind = 'inspection'") == '1',
          'D70: newly uploaded inspection photo is persisted before AI check runs')
    check(psql(f"SELECT count(*) FROM audit_log WHERE target = '{c1}' AND action NOT IN ('complaint_filed','type_suggested','case_assigned')") == '0',
          'D37/D69: AI draft generation does not write to audit_log')

    row1 = psql(f"SELECT ai_gaps::text, ai_draft, ai_model, report FROM inspections WHERE complaint_id = {c1_id} AND submitted_at IS NULL")
    gaps1_raw, draft1, model1, report1 = row1.split('|', 3)
    gaps1 = json.loads(gaps1_raw)
    check(model1 == 'mock/draft-model', 'ai_model persisted on inspections')
    check(len(gaps1) == 5, f'AI5 detects 2 unchecked checklist items + empty remarks + missing cost + AI photo gap (got {len(gaps1)})')
    check(any('Checklist item unchecked:' in g for g in gaps1)
          and any('Site remarks are empty.' == g for g in gaps1)
          and any('Estimated cost is not filled in.' == g for g in gaps1)
          and any('Inspection photo is unclear' in g for g in gaps1),
          'AI5 deterministic + multimodal photo gaps recorded in English when lang=en')
    check(bool(re.search(r'[\u0900-\u097F]', draft1)) and c1 in draft1 and 'mmc:61' in draft1,
          'AI6 Marathi draft includes Devanagari text, tracking number, and matched rule key')
    check(report1 == 'Existing officer notes', 'D73: running AI draft never overwrites existing officer report text')

    # Check rendered UI shows gaps and draft preview.
    _, _, c1_after = fo1.get(f'/field-officer/{c1_id}')
    check('Inspection photo is unclear' in c1_after and draft1 in c1_after and 'Use AI draft' in c1_after,
          'AI5 gaps and AI6 Marathi draft preview render on inspection page')

    # 3. D72: Switch to Marathi UI, fix all checklist/remarks/cost gaps, re-run ai_draft -> gaps update in Marathi, and AI draft reflects new values.
    fo1.cookies['lang'] = 'mr'
    _, _, c1_mr = fo1.get(f'/field-officer/{c1_id}')
    c1_mr_fields, _ = forms(c1_mr, 'name="checklistCount"')
    res1_mr = post_multipart(fo1, f'/field-officer/{c1_id}', c1_mr_fields + [
        ('id', c1_id), ('checklistCount', '3'),
        ('check_0', 'on'), ('check_1', 'on'), ('check_2', 'on'),
        ('remarks', 'रस्त्याची दुरुस्ती तातडीने आवश्यक आहे'),
        ('severity', 'high'), ('estimatedCost', '4500'), ('report', 'Existing officer notes'), ('intent', 'ai_draft'),
    ])
    check(res1_mr[0] == 200 and 'मसुदा जतन करून AI तपासणी पूर्ण झाली.' in res1_mr[2],
          'Marathi UI shows localized AI draft completion banner')
    gaps1_mr = json.loads(psql(f"SELECT ai_gaps::text FROM inspections WHERE complaint_id = {c1_id} AND submitted_at IS NULL"))
    check(len(gaps1_mr) == 1 and bool(re.search(r'[\u0900-\u097F]', gaps1_mr[0])),
          'D72: after fixing checklist/remarks/cost, only Marathi AI photo gap remains')

    # 4. X5: Submitting the exact AI draft verbatim logs ai_draft_edited = false.
    fo1.cookies['lang'] = 'en'
    latest_draft1 = psql(f"SELECT ai_draft FROM inspections WHERE complaint_id = {c1_id} AND submitted_at IS NULL")
    _, _, c1_ready = fo1.get(f'/field-officer/{c1_id}')
    c1_sub_fields, _ = forms(c1_ready, 'name="checklistCount"')
    sub1 = post_multipart(fo1, f'/field-officer/{c1_id}', c1_sub_fields + [
        ('id', c1_id), ('checklistCount', '3'),
        ('check_0', 'on'), ('check_1', 'on'), ('check_2', 'on'),
        ('remarks', 'Urgent repair needed'), ('severity', 'high'), ('estimatedCost', '4500'),
        ('report', latest_draft1), ('intent', 'submit'),
    ])
    check(redirects_to(sub1, '/field-officer') and c1 in sub1[1], 'submitting verbatim AI draft succeeds')
    check(psql(f"SELECT new_value->>'ai_draft_edited' FROM audit_log WHERE action = 'inspection_submitted' AND target = '{c1}'") == 'false',
          'X5: verbatim AI draft submission records ai_draft_edited=false')
    check('AI draft submitted unchanged' in fo1.get(f'/field-officer/{c1_id}')[2],
          'CaseHistory displays AI draft submitted unchanged')

    # 5. X5: Editing AI draft before submitting logs ai_draft_edited = true (c2).
    _, _, c2_page = fo1.get(f'/field-officer/{c2_id}')
    c2_fields, _ = forms(c2_page, 'name="checklistCount"')
    res2 = post_multipart(fo1, f'/field-officer/{c2_id}', c2_fields + [
        ('id', c2_id), ('checklistCount', '3'),
        ('check_0', 'on'), ('check_1', 'on'), ('check_2', 'on'),
        ('remarks', 'Traffic diversion needed'), ('severity', 'medium'), ('estimatedCost', '3000'),
        ('report', ''), ('intent', 'ai_draft'),
    ], [('photos', 'c2.jpg', 'image/jpeg', JPEG)])
    check(res2[0] == 200 and 'Verify whether estimated cost matches' in res2[2],
          'c2 detects AI cost-mismatch gap when all deterministic checks pass')
    draft2 = psql(f"SELECT ai_draft FROM inspections WHERE complaint_id = {c2_id} AND submitted_at IS NULL")
    _, _, c2_ready = fo1.get(f'/field-officer/{c2_id}')
    c2_sub_fields, _ = forms(c2_ready, 'name="checklistCount"')
    sub2 = post_multipart(fo1, f'/field-officer/{c2_id}', c2_sub_fields + [
        ('id', c2_id), ('checklistCount', '3'),
        ('check_0', 'on'), ('check_1', 'on'), ('check_2', 'on'),
        ('remarks', 'Traffic diversion needed'), ('severity', 'medium'), ('estimatedCost', '3000'),
        ('report', draft2 + '\nअतिरिक्त तपासणी पूर्ण.'), ('intent', 'submit'),
    ])
    check(redirects_to(sub2, '/field-officer') and c2 in sub2[1], 'submitting edited AI draft succeeds')
    check(psql(f"SELECT new_value->>'ai_draft_edited' FROM audit_log WHERE action = 'inspection_submitted' AND target = '{c2}'") == 'true',
          'X5: edited AI draft submission records ai_draft_edited=true')
    check('AI draft edited before submit' in fo1.get(f'/field-officer/{c2_id}')[2],
          'CaseHistory displays AI draft edited before submit')

    # 6. T1 resilience: OpenRouter failure (FAIL_DRAFT) on streetlight case saves draft + deterministic gaps (including missing supplier_ref & photo) and allows manual submit.
    _, _, c3_page = fo2.get(f'/field-officer/{c3_id}')
    c3_fields, _ = forms(c3_page, 'name="checklistCount"')
    res3 = post_multipart(fo2, f'/field-officer/{c3_id}', c3_fields + [
        ('id', c3_id), ('checklistCount', '3'),
        ('check_0', 'on'), ('remarks', 'Pole #14 dark'), ('severity', 'medium'), ('estimatedCost', '800'),
        ('supplierRef', ''), ('report', ''), ('intent', 'ai_draft'),
    ])
    check(res3[0] == 200 and 'AI drafting failed' in res3[2],
          'T1: OpenRouter failure surfaces advisory fallback notice without failing save')
    gaps3 = json.loads(psql(f"SELECT ai_gaps::text FROM inspections WHERE complaint_id = {c3_id} AND submitted_at IS NULL"))
    check(any('No inspection photo uploaded yet' in g for g in gaps3)
          and any('Streetlight supplier reference number' in g for g in gaps3),
          'T1/D71: deterministic photo and streetlight supplierRef gaps still saved when AI fails')
    check(psql(f"SELECT ai_draft IS NULL AND ai_model IS NULL FROM inspections WHERE complaint_id = {c3_id} AND submitted_at IS NULL") == 't',
          'ai_draft and ai_model remain NULL after AI failure')

    _, _, c3_retry = fo2.get(f'/field-officer/{c3_id}')
    c3_sub_fields, _ = forms(c3_retry, 'name="checklistCount"')
    sub3 = post_multipart(fo2, f'/field-officer/{c3_id}', c3_sub_fields + [
        ('id', c3_id), ('checklistCount', '3'),
        ('check_0', 'on'), ('check_1', 'on'), ('check_2', 'on'),
        ('remarks', 'Referred to BEST'), ('severity', 'medium'), ('estimatedCost', '800'),
        ('supplierRef', 'BEST-SR-402'), ('report', 'Manual Marathi/English inspection report after AI failure.'), ('intent', 'submit'),
    ], [('photos', 'c3.jpg', 'image/jpeg', JPEG)])
    check(redirects_to(sub3, '/field-officer') and c3 in sub3[1],
          'T1: manual inspection submission succeeds cleanly after AI failure')
    check(psql(f"SELECT new_value ? 'ai_draft_edited' FROM audit_log WHERE action = 'inspection_submitted' AND target = '{c3}'") == 'f',
          'manual submit without AI draft omits ai_draft_edited')

    print(f'ALL {sign_in.passed} DRAFT CHECKS PASSED')


if __name__ == '__main__':
    main()
