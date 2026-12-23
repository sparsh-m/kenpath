#!/usr/bin/env python3
"""Rule catalogue embeddings and policy/rule matching tests (X12, AI17, AI18, D64-D68). Run with tests/run.sh."""
import re, time

import sign_in
from sign_in import Browser, check, psql, refused
from filing import ANDHERI, citizen, filed_number, send_complaint
from routing import COLABA, act, card as co_card, case, forms, officer_id
from ward import submit_inspection


def wait_for_rules(number):
    row = ''
    for _ in range(60):
        row = psql(
            f"SELECT suggestion, ai_flag_status, rule_match_status FROM complaints WHERE tracking_number = '{number}'"
        )
        sugg, flag, rules_st = row.split('|')
        if sugg != 'pending' and flag != 'pending' and rules_st != 'pending':
            return row
        time.sleep(0.2)
    return row


def file_and_wait(browser, form, description, place=ANDHERI):
    number = filed_number(send_complaint(browser, form, description, place=place))
    wait_for_rules(number)
    return number


def main():
    sign_in.passed = 0
    c = citizen('9820000041')
    form = c.form('/report', 'name="photos"')

    # 1. D65 & X12: Lazy backfill populates all 41 rule embeddings; HNSW index exists; wardpravah_app cannot alter text.
    pothole_case = file_and_wait(c, form, 'Large deep pothole on main road')
    check(psql("SELECT count(*) FROM rules WHERE embedding IS NOT NULL AND embedding_model = 'mock/embedding'") == '41',
          'D65: lazy backfill embeds all 41 catalogue rules with model metadata')
    check(psql("SELECT count(*) FROM pg_indexes WHERE tablename = 'rules' AND indexname = 'rules_embedding_hnsw_idx'") == '1',
          'D55: rules_embedding_hnsw_idx exists')
    check(refused('wardpravah_app', "UPDATE rules SET text = 'invented rule' WHERE key = 'mmc:61'"),
          'X12/D65: wardpravah_app cannot mutate verbatim rule text')

    # Pothole case matches mmc:61 via both type_map and pgvector; rule_match_status marks done without noisy intake audit row (D56).
    pothole_rule_row = psql(
        f"SELECT cr.source, cr.status, cr.candidate_method, cr.confidence >= 0.5 "
        f"FROM complaint_rules cr JOIN complaints c ON c.id = cr.complaint_id "
        f"WHERE c.tracking_number = '{pothole_case}' AND cr.rule_key = 'mmc:61'"
    )
    check(pothole_rule_row == 'ai|suggested|both|t',
          'D12/D64: pothole complaint retrieves mmc:61 via type_map + vector and Jev selects it')
    check(case(pothole_case, "rule_match_status, rule_match_model") == 'done|mock/jev',
          'complaints stores rule_match_status and rule_match_model')

    # 2. Vector-only retrieval when suggested_type is NULL ('UNSURE') + no invented rules.
    banner_case = file_and_wait(c, form, 'UNSURE Illegal advertisement banner defacing wall')
    check(case(banner_case, 'suggested_type IS NULL, rule_match_status') == 't|done',
          'banner test case has NULL suggested_type so vector retrieval drives candidates')
    banner_rules = psql(
        f"SELECT string_agg(cr.rule_key || ':' || cr.candidate_method, ',' ORDER BY cr.rule_key) "
        f"FROM complaint_rules cr JOIN complaints c ON c.id = cr.complaint_id "
        f"WHERE c.tracking_number = '{banner_case}'"
    )
    check('defacement:3:vector' in banner_rules and 'mmc:328A:vector' in banner_rules,
          'pgvector semantic search retrieves defacement:3 and mmc:328A without type mapping')

    # 3. D66 / D13: Marathi complaint translates to description_en, embeds English text, and matches hawker rules.
    mr_hawker = file_and_wait(c, form, 'रस्त्यावर फेरीवाल्यांनी पदपथ अडवला आहे')
    check(case(mr_hawker, 'description_en') == 'Illegal hawker stall blocking footpath',
          'D13: Marathi hawker complaint translated to description_en')
    mr_rules = psql(
        f"SELECT string_agg(cr.rule_key, ',' ORDER BY cr.rule_key) "
        f"FROM complaint_rules cr JOIN complaints c ON c.id = cr.complaint_id "
        f"WHERE c.tracking_number = '{mr_hawker}'"
    )
    check('mmc:313A' in mr_rules and 'vendors:3' in mr_rules,
          'D66: translated English text drives pgvector + Jev rule matching for Marathi complaint')

    # 4. CO UI rendering (verbatim text, source, section, kind, unchecked warning, not-a-finding-of-guilt) + CO accept/remove/attach.
    co = Browser()
    co.sign_in('CO001', 'Demo@12345')
    co_page = co.get('/complaint-officer?tab=queue')[2]
    mr_card = co_card(co_page, mr_hawker)
    check('Rules: 3' in mr_card or 'Rules: 2' in mr_card, 'CO card badge shows matched rule count')
    check('hawk or expose for sale' in mr_card
          and 'Mumbai Municipal Corporation Act, 1888' in mr_card
          and 'Section 313A' in mr_card
          and 'Prohibition' in mr_card
          and 'Unchecked provision:' in mr_card
          and 'not a finding of guilt' in mr_card,
          'X12/AI18: CO card shows verbatim rule text, source, section, kind, unchecked warning, and guilt disclaimer')

    # CO accepts mmc:313A, removes vendors:3, and manually attaches cleanliness:4.1.
    mr_id = case(mr_hawker, 'id')
    acc_fields, _ = forms(mr_card, 'value="accept"', 'value="mmc:313A"')
    res_acc = co.post('/complaint-officer?tab=queue', acc_fields + [('id', mr_id), ('ruleKey', 'mmc:313A'), ('intent', 'accept')])
    check(res_acc[0] == 200 and 'Rule accepted.' in res_acc[2], 'CO accepts AI-suggested rule mmc:313A')
    check(psql(f"SELECT status, source FROM complaint_rules WHERE complaint_id = {mr_id} AND rule_key = 'mmc:313A'") == 'accepted|ai',
          'complaint_rules marks mmc:313A accepted while preserving AI source')

    rem_fields, _ = forms(co_card(co.get('/complaint-officer?tab=queue')[2], mr_hawker), 'value="remove"', 'value="vendors:3"')
    res_rem = co.post('/complaint-officer?tab=queue', rem_fields + [('id', mr_id), ('ruleKey', 'vendors:3'), ('intent', 'remove')])
    check(res_rem[0] == 200 and 'Rule removed.' in res_rem[2], 'CO removes AI-suggested rule vendors:3')
    check(psql(f"SELECT status FROM complaint_rules WHERE complaint_id = {mr_id} AND rule_key = 'vendors:3'") == 'removed',
          'removed rule kept with status=removed so re-matching does not re-suggest it')

    att_fields, _ = forms(co_card(co.get('/complaint-officer?tab=queue')[2], mr_hawker), 'value="attach"')
    res_att = co.post('/complaint-officer?tab=queue', att_fields + [('id', mr_id), ('intent', 'attach'), ('ruleKey', 'cleanliness:4.1')])
    check(res_att[0] == 200 and 'Rule attached from catalogue.' in res_att[2], 'CO manually attaches catalogue rule cleanliness:4.1')
    check(psql(f"SELECT status, source FROM complaint_rules WHERE complaint_id = {mr_id} AND rule_key = 'cleanliness:4.1'") == 'accepted|manual',
          'manual attach stores status=accepted and source=manual')

    mr_card_after = co_card(co.get('/complaint-officer?tab=queue')[2], mr_hawker)
    check('Rule accepted' in mr_card_after and 'Rule removed' in mr_card_after and 'Rule attached manually' in mr_card_after,
          'X5: CaseHistory shows rule_accepted, rule_removed, and rule_attached on CO card')

    # Invalid/invented rule key cannot be attached (X12).
    bad_att = co.post('/complaint-officer?tab=queue', att_fields + [('id', mr_id), ('intent', 'attach'), ('ruleKey', 'fake:999')])
    check('Select a valid rule' in bad_att[2], 'X12: invented rule key is rejected on manual attach')

    # 5. D67: Assigning mr_hawker with type='hawkers' (changed from suggested_type='pothole') triggers re-match
    #    without overwriting accepted (mmc:313A, cleanliness:4.1) or removed (vendors:3) rows, and clears stale suggested rules!
    stale_check = psql(
        f"INSERT INTO complaint_rules (complaint_id, rule_key, source, status) "
        f"VALUES ({mr_id}, 'mmc:61', 'ai', 'suggested') ON CONFLICT DO NOTHING"
    )
    fo_enc_id = psql("SELECT id FROM users WHERE department = 'encroachment_removal' AND role = 'field_officer' ORDER BY staff_id LIMIT 1")
    act(co, 'queue', mr_hawker, 'name="officer"', type='hawkers', department='encroachment_removal', severity='medium', officer=fo_enc_id)
    time.sleep(0.8)
    wait_for_rules(mr_hawker)
    check(psql(f"SELECT status, source FROM complaint_rules WHERE complaint_id = {mr_id} AND rule_key = 'mmc:313A'") == 'accepted|ai'
          and psql(f"SELECT status FROM complaint_rules WHERE complaint_id = {mr_id} AND rule_key = 'vendors:3'") == 'removed'
          and psql(f"SELECT status, source FROM complaint_rules WHERE complaint_id = {mr_id} AND rule_key = 'cleanliness:4.1'") == 'accepted|manual'
          and psql(f"SELECT count(*) FROM complaint_rules WHERE complaint_id = {mr_id} AND rule_key = 'mmc:61' AND status = 'suggested'") == '0',
          'D67: re-matching after CO type change clears stale AI suggestions and preserves accepted/removed decisions')

    # 6. D68: Authorization checks — CO cannot edit once assigned; Administrator cannot edit; FO/WO edit within scope.
    co_assigned_card = co_card(co.get('/complaint-officer?tab=assigned')[2], mr_hawker)
    check('value="attach"' not in co_assigned_card and 'value="remove"' not in co_assigned_card,
          'D68: CO sees rules read-only once case is assigned')
    co_tamper = co.post('/complaint-officer?tab=assigned', att_fields + [('id', mr_id), ('intent', 'attach'), ('ruleKey', 'mmc:314')])
    check(psql(f"SELECT count(*) FROM complaint_rules WHERE complaint_id = {mr_id} AND rule_key = 'mmc:314'") == '0',
          'D68: server rejects CO rule mutation on assigned case')

    # Assign pothole_case to FO001 and test FO detail, authorization, and WO review.
    fo1_id = officer_id('FO001')
    act(co, 'queue', pothole_case, 'name="officer"', type='pothole', department='roads_traffic', severity='medium', officer=fo1_id)
    pothole_id = case(pothole_case, 'id')

    fo1 = Browser()
    fo1.sign_in('FO001', 'Demo@12345')
    fo2 = Browser()
    fo2.sign_in('FO002', 'Demo@12345')
    adm = Browser()
    adm.sign_in('ADM001', 'Demo@12345')

    fo_detail = fo1.get(f'/field-officer/{pothole_id}')[2]
    check('Applicable civic rules' in fo_detail
          and 'construction, maintenance and cleansing' in fo_detail
          and 'Unchecked provision:' in fo_detail
          and 'not a finding of guilt' in fo_detail,
          'FO detail renders verbatim rule text, unchecked warning, and guilt disclaimer')

    fo_att_fields, _ = forms(fo_detail, 'value="attach"')
    # FO002 cannot mutate FO001's case, and ADM001 cannot mutate any case (A3).
    fo2.post(f'/field-officer/{pothole_id}', fo_att_fields + [('id', pothole_id), ('intent', 'attach'), ('ruleKey', 'mmc:322')])
    adm.post(f'/field-officer/{pothole_id}', fo_att_fields + [('id', pothole_id), ('intent', 'attach'), ('ruleKey', 'mmc:322')])
    check(psql(f"SELECT count(*) FROM complaint_rules WHERE complaint_id = {pothole_id} AND rule_key = 'mmc:322'") == '0',
          'D68/A3: unassigned FO and Administrator cannot mutate case rules')

    # FO001 accepts mmc:61 and attaches mmc:322.
    fo_acc_fields, _ = forms(fo_detail, 'value="accept"', 'value="mmc:61"')
    res_fo_acc = fo1.post(f'/field-officer/{pothole_id}', fo_acc_fields + [('id', pothole_id), ('ruleKey', 'mmc:61'), ('intent', 'accept')])
    check(res_fo_acc[0] == 200 and 'Rule accepted.' in res_fo_acc[2], 'D68: FO accepts suggested rule on assigned case')
    res_fo_att = fo1.post(f'/field-officer/{pothole_id}', fo_att_fields + [('id', pothole_id), ('intent', 'attach'), ('ruleKey', 'mmc:322')])
    check(res_fo_att[0] == 200 and 'Rule attached from catalogue.' in res_fo_att[2], 'D68: FO manually attaches rule on assigned case')

    # Submit inspection so WO001 can review and curate rules; WO002 (G/N) must be blocked from K/W case.
    submit_inspection(fo1, pothole_case, severity='medium')
    wo1 = Browser()
    wo1.sign_in('WO001', 'Demo@12345')
    wo2 = Browser()
    wo2.sign_in('WO002', 'Demo@12345')

    wo_detail = wo1.get(f'/ward-officer/{pothole_id}')[2]
    check('mmc:61' in wo_detail and 'mmc:322' in wo_detail and 'not a finding of guilt' in wo_detail,
          'WO detail displays case rules with guilt disclaimer')
    wo_rem_fields, _ = forms(wo_detail, 'value="remove"', 'value="mmc:322"')
    wo2.post(f'/ward-officer/{pothole_id}', wo_rem_fields + [('id', pothole_id), ('ruleKey', 'mmc:322'), ('intent', 'remove')])
    check(psql(f"SELECT status FROM complaint_rules WHERE complaint_id = {pothole_id} AND rule_key = 'mmc:322'") == 'accepted',
          'X6/D68: cross-ward WO002 cannot remove rule from K/W case')

    res_wo_rem = wo1.post(f'/ward-officer/{pothole_id}', wo_rem_fields + [('id', pothole_id), ('ruleKey', 'mmc:322'), ('intent', 'remove')])
    check(res_wo_rem[0] == 200 and 'Rule removed.' in res_wo_rem[2], 'D68: WO removes rule during ward review')

    # Reject case and verify rules panel becomes read-only on rejected case.
    rej_fields, _ = forms(wo1.get(f'/ward-officer/{pothole_id}')[2], 'value="reject"')
    wo1.post(f'/ward-officer/{pothole_id}', rej_fields + [('id', pothole_id), ('reason', 'Duplicate work already done'), ('orderText', 'Case closed as rejected')])
    wo_closed_detail = wo1.get(f'/ward-officer/{pothole_id}')[2]
    check('value="attach"' not in wo_closed_detail and 'value="remove"' not in wo_closed_detail,
          'D68: rules become read-only after case is rejected/closed')

    # 7. T1: Rule matching failure does not break complaint filing, and manual attach works without AI.
    fail_case = file_and_wait(c, form, 'FAIL_RULES broken footpath near market')
    check(case(fail_case, 'status, rule_match_status') == 'filed|failed',
          'T1: Jev rule-matching failure marks rule_match_status=failed without blocking filing')
    fail_id = case(fail_case, 'id')
    fail_card = co_card(co.get('/complaint-officer?tab=queue')[2], fail_case)
    check('AI rule matching could not run' in fail_card, 'T1: CO sees failed notice with manual attach fallback')
    fail_att_fields, _ = forms(fail_card, 'value="attach"')
    res_fail_att = co.post('/complaint-officer?tab=queue', fail_att_fields + [('id', fail_id), ('intent', 'attach'), ('ruleKey', 'mmc:61')])
    check(res_fail_att[0] == 200 and 'Rule attached from catalogue.' in res_fail_att[2],
          'T1: CO manually attaches rule from catalogue when AI rule matching failed')

    # 8. Marathi i18n check.
    co.cookies['lang'] = 'mr'
    co_mr = co.get('/complaint-officer?tab=queue')[2]
    check('लागू नागरी नियम आणि धोरणे' in co_mr
          and 'दोषी ठरवणे नव्हे' in co_mr
          and 'न तपासलेली तरतूद' in co_mr
          and 'यादीतून नियम स्वहस्ते जोडा' in co_mr,
          'Marathi i18n renders rules heading, guilt disclaimer, unchecked warning, and manual attach form')
    co.cookies['lang'] = 'en'

    print(f'ALL {sign_in.passed} RULES CHECKS PASSED')


if __name__ == '__main__':
    main()
