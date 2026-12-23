#!/usr/bin/env python3
"""Citizen sign-in and filing tests. Run with tests/run.sh."""
import re, time, uuid

from sign_in import BASE, Browser, check, psql, redirects_to
import sign_in

JPEG = b'\xff\xd8\xff\xe0' + b'0' * 2000
ANDHERI = ('72.8270', '19.1360')  # in K/W


def fields_in(page, having):
    for body in re.findall(r'<form[^>]*>(.*?)</form>', page, re.S):
        if having in body:
            out = []
            for tag in re.findall(r'<input type="hidden"[^>]*>', body):
                name = re.search(r'name="([^"]*)"', tag).group(1)
                value = re.search(r'value="([^"]*)"', tag)
                out.append((sign_in.html.unescape(name), sign_in.html.unescape(value.group(1)) if value else ''))
            return out
    raise AssertionError(f'no form with {having}')


def ask_for_code(browser, phone):
    fields = browser.form('/report', 'name="phone"')
    page = browser.post('/report', fields + [('phone', phone)])[2]
    found = re.search(r'<strong class="text-lg">(\d{6})</strong>', page)
    return page, found and found.group(1)


def give_code(browser, page, code):
    return browser.post('/report', fields_in(page, 'name="code"') + [('code', code)])


def citizen(phone):
    browser = Browser()
    page, code = ask_for_code(browser, phone)
    give_code(browser, page, code)
    assert 'access' in browser.cookies, phone
    return browser


def send_complaint(browser, fields, description='', place=ANDHERI, photos=(JPEG,)):
    boundary = uuid.uuid4().hex
    body = b''
    values = [f for f in fields if f[0].startswith('$')] + [('description', description), ('lng', place[0]), ('lat', place[1]), ('accuracy', '12')]
    for name, value in values:
        body += f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode()
    for data in photos:
        body += (f'--{boundary}\r\nContent-Disposition: form-data; name="photos"; filename="a.jpg"\r\n'
                 'Content-Type: image/jpeg\r\n\r\n').encode() + data + b'\r\n'
    return browser.request('/report', body + f'--{boundary}--\r\n'.encode(), f'multipart/form-data; boundary={boundary}')


def filed_number(result):
    assert redirects_to(result, result[1].split('?')[0] if result[1] else '/report/done'), result[:2]
    return re.search(r'WP-\d{4}-\d{6}', result[1]).group(0)


def total():
    return int(psql('SELECT count(*) FROM complaints'))


def wait_for_suggestion(number):
    for _ in range(40):
        row = psql(f"SELECT suggestion, suggested_type, type FROM complaints WHERE tracking_number = '{number}'")
        if not row.startswith('pending'):
            return row
        time.sleep(0.25)
    return row


def main():
    b = Browser()
    check('10-digit' in ask_for_code(b, '12345')[0], 'a bad mobile number is refused')
    page, code = ask_for_code(b, '98200 00001')
    check(code is not None, 'demo mode shows the code on screen')
    check(psql(f"SELECT count(*) FROM sign_in_failures WHERE address = 'citizen:{b.address}'") == '0',
          'D92: clean citizen OTP request does not count against sign_in_failures')
    wait_page, _ = ask_for_code(Browser(), '9820000001')
    check('30 seconds' in wait_page and 'value="+919820000001"' in wait_page,
          'a second code cannot be asked for at once and preserves phone on codeWait')
    wrong = '000000' if code != '000000' else '111111'
    for _ in range(5):
        page = give_code(b, page, wrong)[2]
    check('<strong class="text-lg">' not in page, 'D92: dead demo code is cleared from screen after 5 wrong tries')
    check(psql(f"SELECT count(*) FROM sign_in_failures WHERE address = 'citizen:{b.address}'") == '5',
          'D92: wrong OTP attempts are counted in sign_in_failures')
    give_code(b, page, code)
    check('access' not in b.cookies, 'after five wrong tries the code is dead')

    c = citizen('9820000002')
    check(psql(f"SELECT count(*) FROM sign_in_failures WHERE address = 'citizen:{c.address}'") == '0',
          'D92: clean citizen OTP sign-in does not add sign_in_failures rows')
    for path in ['/admin', '/field-officer', '/admin/audit']:
        check(redirects_to(c.get(path), '/sign-in'), f'a citizen cannot open {path}')
    form = c.form('/report', 'name="photos"')

    before = total()
    number = filed_number(send_complaint(c, form, 'Big pothole outside the station'))
    check(total() == before + 1, f'filed as {number}')
    check(psql(f"SELECT ward, accuracy_m FROM complaints WHERE tracking_number='{number}'") == 'K/W|12', 'the database works out the ward')
    check(wait_for_suggestion(number) == 'done|pothole|', 'the model suggests a type and the case type stays unset')
    photo = psql(f"SELECT p.id FROM complaint_photos p JOIN complaints c ON c.id=p.complaint_id WHERE c.tracking_number='{number}'")
    size = sign_in.subprocess.check_output(['docker', 'compose', 'exec', '-T', 'web', 'stat', '-c', '%s', f'/data/uploads/{photo}'])
    check(int(size) == len(JPEG), 'the photo is stored on the app server')
    check(psql(f"SELECT string_agg(action::text, ',' ORDER BY id) FROM audit_log WHERE target='{number}'") == 'complaint_filed,type_suggested',
          'filing and the suggestion are in the audit log')
    check(number in c.get(f'/report/done?n={number}')[2], 'the citizen sees the tracking number')
    check(redirects_to(citizen('9820000003').get(f'/report/done?n={number}'), '/report'), 'another citizen does not')

    number = filed_number(send_complaint(c, form, 'FAIL'))
    check(wait_for_suggestion(number) == 'failed||', 'if the model fails the complaint still stands')
    number = filed_number(send_complaint(c, form, 'UNSURE'))
    check(wait_for_suggestion(number) == 'unclear||', 'the model may say it cannot tell')
    big = JPEG + b'0' * (5 * 1024 * 1024 - len(JPEG) - 10)
    number = filed_number(send_complaint(c, form, '', photos=(big, big, big)))
    check(psql(f"SELECT sum(bytes) FROM complaint_photos p JOIN complaints c ON c.id=p.complaint_id WHERE tracking_number='{number}'")
          == str(3 * len(big)), 'three photos of 5 MB arrive whole, with no description')

    before = total()
    for what, kwargs in [('no photo', {'photos': ()}), ('four photos', {'photos': (JPEG,) * 4}),
                         ('a text file named .jpg', {'photos': (b'not a picture',)}),
                         ('a photo over 5 MB', {'photos': (big + b'0' * 100,)}),
                         ('no location', {'place': ('', '')}), ('a place outside Mumbai', {'place': ('73.8567', '18.5204')}),
                         ('a description over 1000 characters', {'description': 'x' * 1001})]:
        result = send_complaint(c, form, **kwargs)
        check(result[0] == 200 and total() == before, f'refused: {what}')

    send_complaint(Browser(), form)
    check(total() == before, 'a signed-out request cannot file')
    for i in range(10 - 4):
        send_complaint(c, form, f'number {i}')
    check('limit of 10' in send_complaint(c, form)[2], 'an eleventh complaint in a day is refused')

    c.post('/report', c.form('/report', 'Sign out'))
    check('access' not in c.cookies, 'a citizen can sign out')
    print(f'ALL {sign_in.passed} FILING CHECKS PASSED')


if __name__ == '__main__':
    main()
