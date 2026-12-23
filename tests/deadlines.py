#!/usr/bin/env python3
"""Deadlines, background overdue sweeper, and clock-stopping tests (X4, D48-D53). Run with tests/run.sh."""
import time

import sign_in
from sign_in import Browser, check, psql, redirects_to
from filing import ANDHERI, citizen, send_complaint, filed_number, wait_for_suggestion
from routing import act, card as co_card, case, forms, officer_id
from inspection import post_multipart
from ward import submit_inspection, ward_act

PNG = b'\x89PNG\r\n\x1a\n' + b'0' * 100


def file(phone_browser, form, description, place=ANDHERI):
    number = filed_number(send_complaint(phone_browser, form, description, place=place))
    wait_for_suggestion(number)
    return number


def wait_for_overdue(number, timeout=10.0):
    deadline = time.time() + timeout
    while time.time() < deadline:
        if psql(f"SELECT overdue_at IS NOT NULL FROM complaints WHERE tracking_number = '{number}'") == 't':
            return True
        time.sleep(0.4)
    return False


def main():
    sign_in.passed = 0
    c = citizen('9820000044')
    c_form = c.form('/report', 'name="photos"')

    overdue_returned = file(c, c_form, 'MINOR loose kerb stone')
    high_filed = file(c, c_form, 'DANGER collapsed slab')
    overdue_assigned = file(c, c_form, 'MINOR faded road marking')
    due_assigned = file(c, c_form, 'DANGER open pit near school')
    already_closed = file(c, c_form, 'MINOR broken sign board')
    already_rejected = file(c, c_form, 'MINOR faded lane paint')
    past_created_case = file(c, c_form, 'MINOR old delayed complaint')

    co = Browser()
    co.sign_in('CO001', 'Demo@12345')
    fo1_id = officer_id('FO001')
    fo1 = Browser()
    fo1.sign_in('FO001', 'Demo@12345')
    wo1 = Browser()
    wo1.sign_in('WO001', 'Demo@12345')

    # Assign active cases with default (non-urgent) SLA and verify D5 + D53 snapshot + case_time_left_seconds.
    for number, sev in [
        (overdue_returned, 'low'),
        (overdue_assigned, 'low'),
        (due_assigned, 'high'),
        (already_closed, 'low'),
        (already_rejected, 'low'),
    ]:
        act(co, 'queue', number, 'name="officer"', type='pothole', department='roads_traffic', severity=sev, officer=fo1_id)

    check(
        case(due_assigned, 'deadline_hours, deadline_urgent, suggested_deadline_urgent, case_time_left_seconds(status, deadline_at) > 0')
        == '48|f|t|t',
        'assignCase snapshots deadline_hours, defaults deadline_urgent=false when CO does not tick urgent despite AI suggestion, and computes positive time_left',
    )
    check(
        case(high_filed, 'deadline_hours IS NULL, case_time_left_seconds(status, deadline_at) IS NULL') == 't|t',
        'unassigned filed case has no deadline_hours and NULL time_left',
    )

    # Return overdue_returned to Complaint Officer.
    ret_id = case(overdue_returned, 'id')
    ret_fields, _ = forms(fo1.get(f'/field-officer/{ret_id}')[2], 'name="reason"')
    res_ret = fo1.post(f'/field-officer/{ret_id}', ret_fields + [('id', ret_id), ('reason', 'Needs re-routing')])
    assert redirects_to(res_ret, '/field-officer'), res_ret[:2]

    # Close one case and reject another before their deadlines expire.
    for num in (already_closed, already_rejected):
        submit_inspection(fo1, num, severity='low')

    closed_id = case(already_closed, 'id')
    rejected_id = case(already_rejected, 'id')
    assert redirects_to(
        ward_act(wo1, closed_id, 'approve', orderText='Fix sign board.', reason='Verified'),
        '/ward-officer',
    )
    assert redirects_to(
        ward_act(wo1, rejected_id, 'reject', reason='No municipal defect found.', orderText='Reject complaint.'),
        '/ward-officer',
    )
    close_detail = fo1.get(f'/field-officer/{closed_id}')[2]
    close_fields, _ = forms(close_detail, 'name="note"')
    assert redirects_to(
        post_multipart(fo1, f'/field-officer/{closed_id}', close_fields + [('id', closed_id), ('note', 'Fixed')], [('photos', 'done.png', 'image/png', PNG)]),
        '/field-officer',
    )

    # Backdate deadlines on active (returned + assigned) and terminal (closed + rejected) cases.
    psql(f"UPDATE complaints SET deadline_at = now() - interval '3 hours' WHERE tracking_number = '{overdue_returned}'")
    psql(f"UPDATE complaints SET deadline_at = now() - interval '2 hours' WHERE tracking_number = '{overdue_assigned}'")
    psql(f"UPDATE complaints SET deadline_at = now() - interval '5 hours' WHERE tracking_number IN ('{already_closed}', '{already_rejected}')")

    check(
        case(already_closed, 'case_time_left_seconds(status, deadline_at) IS NULL') == 't'
        and case(already_rejected, 'case_time_left_seconds(status, deadline_at) IS NULL') == 't',
        'D50: case_time_left_seconds returns NULL on closed and rejected cases even with past deadline_at',
    )

    # D48 + D52: Wait for the real Next.js instrumentation.ts sweeper to mark overdue_at and log case_overdue.
    check(wait_for_overdue(overdue_returned) and wait_for_overdue(overdue_assigned),
          'D48: background sweeper sets overdue_at on active returned and assigned cases')

    check(
        psql(f"SELECT actor_id IS NULL, actor, action FROM audit_log WHERE target = '{overdue_assigned}' AND action = 'case_overdue'")
        == 't|server|case_overdue',
        'D52: sweeper writes case_overdue to audit_log with actor=server and NULL actor_id',
    )

    # Wait past another sweep interval and confirm no duplicate case_overdue rows are logged.
    time.sleep(1.5)
    check(
        psql(f"SELECT count(*) FROM audit_log WHERE target = '{overdue_assigned}' AND action = 'case_overdue'") == '1'
        and psql(f"SELECT count(*) FROM audit_log WHERE target = '{overdue_returned}' AND action = 'case_overdue'") == '1',
        'D48: sweeper is idempotent and does not double-mark overdue cases',
    )
    check(
        psql(f"SELECT count(*) FROM complaints WHERE tracking_number IN ('{already_closed}', '{already_rejected}') AND overdue_at IS NOT NULL") == '0'
        and psql(f"SELECT count(*) FROM audit_log WHERE target IN ('{already_closed}', '{already_rejected}') AND action = 'case_overdue'") == '0',
        'D50: closed and rejected cases are never marked overdue by sweeper',
    )

    # Complaint Officer: To route shows overdue returned case before high-urgency filed case + indicators + history.
    co_queue = co.get('/complaint-officer?tab=queue')[2]
    check(co_queue.index(f'id="{overdue_returned}"') < co_queue.index(f'id="{high_filed}"'),
          'Complaint Officer To route sorts overdue returned case before high-urgency filed case')
    ret_card = co_card(co_queue, overdue_returned)
    check('Overdue' in ret_card and 'Overdue by 3h' in ret_card and 'Deadline missed' in ret_card,
          'Complaint Officer returned card shows Overdue badge, Overdue by indicator, and CaseHistory breach')

    # Complaint Officer: Assigned tab shows overdue_assigned before due_assigned with Due in / Overdue by.
    co_assigned = co.get('/complaint-officer?tab=assigned')[2]
    check(co_assigned.index(f'id="{overdue_assigned}"') < co_assigned.index(f'id="{due_assigned}"'),
          'Complaint Officer Assigned tab sorts overdue case first')
    check('Overdue by 2h' in co_card(co_assigned, overdue_assigned) and 'Due in ' in co_card(co_assigned, due_assigned),
          'Complaint Officer Assigned cards show Overdue by and Due in indicators')

    # Marathi i18n check on Complaint Officer queue & assigned tabs.
    co.cookies['lang'] = 'mr'
    co_mr = co.get('/complaint-officer?tab=queue')[2]
    check('मुदत उलटली' in co_card(co_mr, overdue_returned) and 'तास उलटली' in co_card(co_mr, overdue_returned),
          'Marathi overdue badge and overdue-by indicator render on Complaint Officer card')
    co_mr_assigned = co.get('/complaint-officer?tab=assigned')[2]
    check('शिल्लक' in co_card(co_mr_assigned, due_assigned),
          'Marathi time-remaining indicator renders on due Complaint Officer card')
    co.cookies['lang'] = 'en'

    # Field Officer list and detail pages show time-remaining & overdue-by indicators.
    fo_list = fo1.get('/field-officer')[2]
    check(fo_list.index(f'id="{overdue_assigned}"') < fo_list.index(f'id="{due_assigned}"'),
          'Field Officer To inspect sorts overdue first')
    check('Overdue by 2h' in fo_list.split(f'id="{overdue_assigned}"')[1].split('</article>')[0],
          'Field Officer list shows Overdue by indicator')
    check('Due in ' in fo_list.split(f'id="{due_assigned}"')[1].split('</article>')[0],
          'Field Officer list shows Due in indicator')

    overdue_assigned_id = case(overdue_assigned, 'id')
    fo_detail = fo1.get(f'/field-officer/{overdue_assigned_id}')[2]
    check('Overdue by 2h' in fo_detail and 'Deadline missed' in fo_detail,
          'Field Officer detail page shows Overdue by indicator and CaseHistory Deadline missed entry')

    # Ward Officer: Decided tab hides Overdue/countdown on closed and rejected cases (D47, D50).
    wo_decided = wo1.get('/ward-officer?tab=decided')[2]
    for terminal_num, tid in [(already_closed, closed_id), (already_rejected, rejected_id)]:
        card_html = wo_decided.split(f'id="{terminal_num}"')[1].split('</article>')[0]
        check('Overdue' not in card_html and 'Due in ' not in card_html and 'Deadline:' not in card_html,
              f'D50: Ward Officer Decided card hides Overdue and deadline clock for {terminal_num}')
        detail_html = wo1.get(f'/ward-officer/{tid}')[2]
        detail_header = detail_html.split('<section')[1].split('</section>')[0]
        check('Overdue' not in detail_html and 'Overdue by ' not in detail_header and 'Due in ' not in detail_header and 'Deadline:' not in detail_header,
              f'D50: Ward Officer detail hides Overdue badge and active deadline for {terminal_num}')

    # D51: Re-assigning overdue_returned to a longer SLA type (168h > elapsed) clears overdue_at.
    act(co, 'queue', overdue_returned, 'name="officer"', type='road_footpath_repair', department='roads_traffic', severity='low', officer=fo1_id)
    check(
        case(overdue_returned, 'deadline_hours, overdue_at IS NULL, case_time_left_seconds(status, deadline_at) > 0') == '168|t|t',
        'D51: re-assignment to longer SLA in the future clears overdue_at and updates deadline_hours',
    )

    # D51: Assigning a case filed 60 hours ago with 48h SLA keeps deadline in the past and gets swept overdue.
    psql(f"UPDATE complaints SET created_at = now() - interval '60 hours' WHERE tracking_number = '{past_created_case}'")
    act(co, 'queue', past_created_case, 'name="officer"', type='pothole', department='roads_traffic', severity='low', officer=fo1_id)
    check(wait_for_overdue(past_created_case),
          'D51: case already past type SLA from created_at is marked overdue by sweeper after assignment')

    print(f'ok ({sign_in.passed} checks)')


if __name__ == '__main__':
    main()
