#!/usr/bin/env python3
"""Complaint Officer routing tests. Run with tests/run.sh, after the seed command."""
import re, uuid

import sign_in
from sign_in import Browser, check, psql, redirects_to
from filing import JPEG, ANDHERI, citizen, send_complaint, filed_number, wait_for_suggestion

COLABA = ('72.8147', '18.9067')  # A ward, which the demo Complaint Officer does not cover


def forms(page, *having):
    """Hidden fields of the first form containing all of `having`."""
    for body in re.findall(r'<form[^>]*>(.*?)</form>', page, re.S):
        # A leading "!" means the form must not contain the rest.
        if all((h[1:] not in body) if h.startswith('!') else (h in body) for h in having):
            out = []
            for tag in re.findall(r'<input type="hidden"[^>]*>', body):
                name = re.search(r'name="([^"]*)"', tag).group(1)
                value = re.search(r'value="([^"]*)"', tag)
                if name.startswith('$'):
                    out.append((name, sign_in.html.unescape(value.group(1)) if value else ''))
            return out, body
    raise AssertionError(f'no form with {having}')


def case(number, columns):
    return psql(f"SELECT {columns} FROM complaints WHERE tracking_number = '{number}'")


def card(page, number):
    return page.split(f'<article id="{number}"')[1].split('</article>')[0]


HOLD = ('name="reason"', '!<select')  # the flag form's reason is a list, the hold form's is a text box


def act(browser, tab, number, marker, **values):
    """Submits the form on a case's card that has a field called `marker`."""
    case_id = case(number, 'id')
    page = browser.get(f'/complaint-officer?tab={tab}')[2]
    markers = marker if isinstance(marker, tuple) else (marker,)
    fields, _ = forms(card(page, number), f'value="{case_id}"', *markers)
    return browser.post(f'/complaint-officer?tab={tab}', fields + [('id', values.pop('id', case_id))] + list(values.items()))


def officer_id(staff_id):
    return psql(f"SELECT id FROM users WHERE staff_id = '{staff_id}'")


def file(phone_browser, form, description, place=ANDHERI):
    number = filed_number(send_complaint(phone_browser, form, description, place=place))
    wait_for_suggestion(number)
    return number


def main():
    sign_in.passed = 0
    c = citizen('9820000055')
    form = c.form('/report', 'name="photos"')
    low = file(c, form, 'MINOR bump')
    high = file(c, form, 'DANGER open pit')
    medium = file(c, form, 'broken road')
    unrated = file(c, form, 'FAIL')
    elsewhere = file(c, form, 'DANGER in another ward', place=COLABA)

    co = Browser()
    co.sign_in('CO001', 'Demo@12345')
    page = co.get('/complaint-officer')[2]
    order = [page.index(f'<article id="{n}"') for n in (high, medium, low, unrated)]
    check(order == sorted(order), 'the queue is ordered by urgency, with unrated cases last')
    check(elsewhere not in page, 'cases outside the officer’s wards are not listed')

    photo = lambda n: psql(f"SELECT p.id FROM complaint_photos p JOIN complaints c ON c.id = p.complaint_id WHERE tracking_number = '{n}'")
    status = lambda browser, n: browser.opener.open(sign_in.urllib.request.Request(
        f'{sign_in.BASE}/photos/{photo(n)}', headers={'Cookie': '; '.join(f'{k}={v}' for k, v in browser.cookies.items())}))
    check(status(co, high).headers['Content-Type'] == 'image/jpeg', 'the officer sees the citizen’s photo')

    def hidden(browser, n):
        try:
            status(browser, n)
        except sign_in.urllib.error.HTTPError as error:
            return error.code == 404
        return False

    fo = Browser()
    fo.sign_in('FO001', 'Demo@12345')
    check(hidden(Browser(), high) and hidden(c, high) and hidden(fo, high), 'no photo for the signed out, citizens or field officers')
    check(hidden(co, elsewhere), 'no photo from a ward the officer does not cover')

    roads = officer_id('FO001')
    good = {'type': 'pothole', 'department': 'roads_traffic', 'severity': 'high', 'officer': roads}
    act(co, 'queue', high, 'name="officer"', **{**good, 'officer': officer_id('FO002')})
    check(case(high, 'status') == 'filed', 'an officer of another department is refused')
    act(co, 'queue', high, 'name="officer"', **{**good, 'id': case(elsewhere, 'id')})
    check(case(elsewhere, 'status') == 'filed', 'a case in another ward cannot be acted on by changing the id')
    fields, _ = forms(card(co.get('/complaint-officer')[2], high), 'name="officer"')
    fo.post('/complaint-officer', fields + [('id', case(high, 'id'))] + list(good.items()))
    check(case(high, 'status') == 'filed', 'a field officer cannot call the assign action')

    act(co, 'queue', high, 'name="officer"', **good)
    row = case(high, f"status, type, department, severity, officer_id = {roads}, extract(epoch FROM deadline_at - created_at)/3600 = "
                     "(SELECT deadline_hours FROM complaint_types WHERE code = 'pothole'), cardinality(checklist) > 0")
    check(row == 'assigned|pothole|roads_traffic|high|t|t|t', 'assigned, with its own deadline counted from filing and its own checklist')
    check('officer' in psql(f"SELECT new_value FROM audit_log WHERE action = 'case_assigned' AND target = '{high}'"), 'the assignment is logged')

    psql("INSERT INTO users (role, name, staff_id, password_hash, designation, department) VALUES "
         "('field_officer', 'Second Roads', 'TESTRD', 'x', 'sub_engineer', 'roads_traffic'); "
         "INSERT INTO user_wards SELECT id, 'K/W' FROM users WHERE staff_id = 'TESTRD'")
    _, body = forms(card(co.get('/complaint-officer')[2], medium), 'name="officer"')
    chosen = re.search(r'<select name="officer".*?</select>', body, re.S).group(0)
    check(re.search(rf'<option value="{officer_id("TESTRD")}" selected', chosen), 'the officer with fewest open cases is preselected')

    act(co, 'queue', medium, HOLD, reason='')
    check(case(medium, 'status') == 'filed', 'holding needs a reason')
    act(co, 'queue', medium, HOLD, reason='Which lane?')
    check(case(medium, 'status, hold_reason') == 'on_hold|Which lane?', 'a case can be put on hold')
    check(medium in co.get('/complaint-officer?tab=held')[2], 'it moves to the on-hold list')
    act(co, 'held', medium, 'type="hidden" name="id"')
    check(case(medium, 'status') == 'filed', 'and can return to the queue')

    act(co, 'queue', low, 'name="note"', reason='spam', note='')
    check(case(low, 'status') == 'filed', 'flagging needs an explanation')
    stale, _ = forms(card(co.get('/complaint-officer')[2], low), 'name="officer"')
    act(co, 'queue', low, 'name="note"', reason='other_agency', note='Railway land')
    check(case(low, 'status, flag_reason') == 'flagged|other_agency', 'a case can be flagged for the Ward Officer')
    co.post('/complaint-officer', stale + [('id', case(low, 'id'))] + list(good.items()))
    check(case(low, 'status') == 'flagged', 'a flagged case can no longer be assigned by the Complaint Officer')
    flagged_card = card(co.get('/complaint-officer?tab=flagged')[2], low)
    check('<form' not in flagged_card, 'Complaint Officer has no close action on flagged cases')

    psql(f"UPDATE complaints SET status = 'returned' WHERE tracking_number = '{high}'")  # field inspection will do this
    act(co, 'queue', high, 'name="officer"', **good)
    check(case(high, 'status') == 'assigned', 'a returned case can be sent again')

    def register(description, place, phone='', source='phone'):
        fields, _ = forms(co.get('/complaint-officer/new')[2], 'name="source"')
        values = fields + [('source', source), ('name', 'Caller'), ('phone', phone), ('description', description),
                           ('lng', place[0]), ('lat', place[1])]
        return co.post('/complaint-officer/new', values)

    before = psql('SELECT count(*) FROM complaints')
    register('', ANDHERI)
    register('x', COLABA)
    register('x', ANDHERI, phone='123')
    check(psql('SELECT count(*) FROM complaints') == before, 'refused: no description, another ward, bad number')
    result = register('DANGER fallen wire', ANDHERI, phone='9820000077')
    number = re.search(r'WP-\d{4}-\d{6}', result[1]).group(0)
    wait_for_suggestion(number)
    check(case(number, "source, caller_phone, citizen_id IS NULL, urgency, (SELECT count(*) FROM complaint_photos p WHERE p.complaint_id = complaints.id)")
          == 'phone|+919820000077|t|1|0', 'a caller is registered without a photo and rated from the description')
    check(psql(f"SELECT action FROM audit_log WHERE target = '{number}' ORDER BY id LIMIT 1") == 'complaint_registered', 'and logged')

    psql("DELETE FROM users WHERE staff_id = 'TESTRD'")
    print(f'ALL {sign_in.passed} ROUTING CHECKS PASSED')


if __name__ == '__main__':
    main()
