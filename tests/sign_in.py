#!/usr/bin/env python3
"""Sign-in, role and audit log tests. Run with tests/run.sh, which gives them a throwaway copy of
the app: what they write to the audit log cannot be removed."""
import base64, html, os, re, subprocess, sys, time, urllib.error, urllib.request, uuid
from concurrent.futures import ThreadPoolExecutor

BASE = os.environ.get('WARDPRAVAH_TEST_URL') or sys.exit('Run tests/run.sh instead.')


def psql(sql):
    return subprocess.check_output(['docker', 'compose', 'exec', '-T', 'db', 'psql', '-U', 'postgres', '-d', 'wardpravah',
                                    '-v', 'ON_ERROR_STOP=1', '-tAc', sql]).decode().strip()


def refused(user, sql):
    """True if the database refuses `sql` for this database user."""
    result = subprocess.run(['docker', 'compose', 'exec', '-T', 'db', 'psql', '-U', user, '-d', 'wardpravah',
                             '-v', 'ON_ERROR_STOP=1', '-c', sql], capture_output=True, text=True)
    return result.returncode != 0 and any(
        why in result.stderr for why in ['permission denied', 'cannot be changed', 'must be owner', 'read-only transaction'])


def audit_checks(admin):
    actions = set(psql('SELECT DISTINCT action FROM audit_log').split())
    expected = set(psql('SELECT unnest(enum_range(NULL::audit_action))').split())
    check(actions == expected, f'every kind of action was logged (missing: {expected - actions})')
    check(psql("SELECT new_value->>'role' FROM audit_log WHERE action='account_created' AND target='TESTFO'") == 'field_officer',
          'account creation records who was created, with what role')
    check(psql("SELECT count(*) FROM audit_log WHERE actor='server' AND target='TESTADM'") == '1', 'the setup command is logged')
    everything = psql('SELECT string_agg(audit_log::text, chr(10)) FROM audit_log')
    check('officer-password' not in everything and 'TESTNOBODY' not in everything, 'no passwords or unknown typed IDs in the log')

    for user in ['wardpravah_app', 'auditor', 'postgres']:
        check(refused(user, "UPDATE audit_log SET actor = 'x'") and refused(user, 'DELETE FROM audit_log')
              and refused(user, 'TRUNCATE audit_log'), f'{user} cannot change or delete the log')
    check(refused('wardpravah_app', 'SELECT * FROM audit_log'), 'the app user cannot read the log')
    check(refused('auditor', "INSERT INTO audit_log (actor, action) VALUES ('x', 'signed_in')"), 'the auditor cannot add to the log')
    check(refused('auditor', 'SELECT * FROM users'), 'the auditor cannot read anything else')
    check(refused('wardpravah_app', 'DROP TABLE audit_log')
          and refused('wardpravah_app', 'ALTER TABLE audit_log DISABLE TRIGGER USER'),
          'the app user cannot drop the log or switch its protection off')

    with ThreadPoolExecutor(10) as pool:
        list(pool.map(lambda _: Browser().sign_in('TESTNOBODY', 'wrong'), range(10)))
    check(psql('SELECT audit_first_broken() IS NULL') == 't', 'the chain holds when entries arrive together')
    check('All checksums match' in admin.get('/admin/audit')[2], 'administrator sees the log and that it is intact')

    # Someone with full database access switches the protection off and tampers.
    target = psql('SELECT id FROM audit_log ORDER BY id OFFSET 3 LIMIT 1')
    original = psql(f'SELECT actor FROM audit_log WHERE id = {target}')
    psql(f"ALTER TABLE audit_log DISABLE TRIGGER USER; UPDATE audit_log SET actor = 'x' WHERE id = {target}; ALTER TABLE audit_log ENABLE TRIGGER USER")
    check(psql('SELECT audit_first_broken()') == target, 'an edited entry is found')
    check(f'from entry {target}' in admin.get('/admin/audit')[2], 'and the screen reports it')
    psql(f"ALTER TABLE audit_log DISABLE TRIGGER USER; UPDATE audit_log SET actor = '{original}' WHERE id = {target}; ALTER TABLE audit_log ENABLE TRIGGER USER")
    check(psql('SELECT audit_first_broken() IS NULL') == 't', 'restored')
    psql(f'ALTER TABLE audit_log DISABLE TRIGGER USER; DELETE FROM audit_log WHERE id = {target}; ALTER TABLE audit_log ENABLE TRIGGER USER')
    check(psql('SELECT audit_first_broken()') == str(int(target) + 1), 'a removed entry is found')


def cleanup():
    psql("DELETE FROM users WHERE staff_id LIKE 'TEST%'; DELETE FROM sign_in_failures WHERE address LIKE 'test-%' OR address LIKE '2001:db8:%'")


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


class Browser:
    """Posts forms the way a browser without JavaScript does."""

    def __init__(self, address=None):
        self.cookies = {'lang': 'en'}
        h = uuid.uuid4().hex
        self.address = address or f'2001:db8::{h[:4]}:{h[4:8]}'
        self.set_cookie_headers = []
        self.opener = urllib.request.build_opener(NoRedirect)

    def request(self, path, data=None, content_type=None):
        headers = {'Cookie': '; '.join(f'{k}={v}' for k, v in self.cookies.items()),
                   'X-Forwarded-For': self.address, 'Origin': BASE}
        if content_type:
            headers['Content-Type'] = content_type
        try:
            response = self.opener.open(urllib.request.Request(BASE + path, data=data, headers=headers))
        except urllib.error.HTTPError as error:
            response = error
        for header in response.headers.get_all('Set-Cookie') or []:
            self.set_cookie_headers.append(header)
            name, value = header.split(';')[0].split('=', 1)
            if value:
                self.cookies[name] = value
            else:
                self.cookies.pop(name, None)
        return response.status, response.headers.get('Location'), response.read().decode()

    def get(self, path):
        return self.request(path)

    def form(self, path, having):
        """Hidden fields of the first form on the page that contains `having`."""
        status, _, page = self.get(path)
        assert status == 200, (path, status)
        for body in re.findall(r'<form[^>]*>(.*?)</form>', page, re.S):
            if having in body:
                fields = []
                for tag in re.findall(r'<input type="hidden"[^>]*>', body):
                    name = re.search(r'name="([^"]*)"', tag).group(1)
                    value = re.search(r'value="([^"]*)"', tag)
                    fields.append((html.unescape(name), html.unescape(value.group(1)) if value else ''))
                return fields
        raise AssertionError(f'no form with {having} on {path}')

    def post(self, path, fields):
        boundary = uuid.uuid4().hex
        body = ''.join(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n' for k, v in fields)
        return self.request(path, (body + f'--{boundary}--\r\n').encode(), f'multipart/form-data; boundary={boundary}')

    def sign_in(self, staff_id, password):
        fields = self.form('/sign-in', 'name="staffId"')
        return self.post('/sign-in', fields + [('staffId', staff_id), ('password', password)])

    def change_password(self, current, new):
        fields = self.form('/change-password', 'name="current"')
        return self.post('/change-password', fields + [('current', current), ('next', new), ('again', new)])


def redirects_to(result, path):
    status, location, _ = result
    return status in (303, 307) and location is not None and location.split('?')[0].split(';')[0].endswith(path)


def signed_in(browser):
    return 'access' in browser.cookies and 'refresh' in browser.cookies


def temp_password(page):
    return re.search(r'<code>([^<]+)</code>', page).group(1)


passed = 0


def check(ok, what):
    global passed
    assert ok, what
    passed += 1
    print('ok  ', what)


def main():
    cleanup()
    anonymous = Browser()
    for path in ['/admin', '/admin/audit', '/field-officer', '/ward-officer', '/complaint-officer', '/change-password']:
        check(redirects_to(anonymous.get(path), '/sign-in'), f'signed out: {path} sends to sign-in')

    out = subprocess.check_output(['docker', 'compose', 'exec', '-T', 'web', 'node', 'scripts/admin.mjs', 'TESTADM', 'Test Admin']).decode()
    first = re.search(r'for TESTADM: (\S+)', out).group(1)
    admin = Browser()
    result = admin.sign_in('testadm', first)
    check(signed_in(admin) and redirects_to(result, '/change-password'), 'setup command makes an administrator who must change the password')
    cookie_lines = [h.lower() for h in admin.set_cookie_headers if h.startswith(('access=', 'refresh='))]
    check(cookie_lines and all('httponly' in h and 'samesite=lax' in h for h in cookie_lines), 'token cookies are HttpOnly and SameSite')
    check(redirects_to(admin.get('/admin'), '/change-password'), 'nothing else opens before the password is changed')
    check('at least 10' in admin.change_password(first, 'short')[2], 'short password refused')
    check(redirects_to(admin.change_password(first, 'test-admin-password'), '/admin'), 'password changed')
    check(admin.get('/admin')[0] == 200, 'administrator opens the panel')

    create = admin.form('/admin', 'name="wards"')
    new = create + [('staffId', 'TESTFO'), ('name', 'Test Officer'), ('role', 'field_officer'), ('department', 'water_supply'), ('wards', 'K/W')]
    page = admin.post('/admin', new)[2]
    temporary = temp_password(page)
    check(psql("SELECT designation, must_change_password FROM users WHERE staff_id='TESTFO'") == 'junior_engineer|t', 'administrator adds a field officer')
    check('already in use' in admin.post('/admin', new)[2], 'duplicate staff ID refused')

    officer = Browser()
    officer.sign_in('TESTFO', temporary)
    officer.change_password(temporary, 'officer-password-1')
    status, _, page = officer.get('/field-officer')
    check(status == 200 and 'K/West Ward' in page, 'field officer sees own home and ward')
    for path in ['/admin', '/admin/audit', '/ward-officer', '/complaint-officer']:
        check(redirects_to(officer.get(path), '/field-officer'), f'field officer: {path} is refused')
    officer.post('/admin', [(k, v) for k, v in new if k != 'staffId'] + [('staffId', 'TESTSNEAK')])
    check(psql("SELECT count(*) FROM users WHERE staff_id='TESTSNEAK'") == '0', 'field officer cannot call the admin action')

    b = Browser()
    for _ in range(3):
        b.sign_in('TESTFO', 'wrong')
    check(psql("SELECT failed_attempts FROM users WHERE staff_id='TESTFO'") == '3', 'three wrong tries counted')
    b.sign_in('TESTFO', 'officer-password-1')
    check(signed_in(b) and psql("SELECT failed_attempts FROM users WHERE staff_id='TESTFO'") == '0', 'a right password resets the count')

    c = Browser()
    for _ in range(5):
        c.sign_in('TESTFO', 'wrong')
    check(redirects_to(b.get('/field-officer'), '/sign-in'), 'D90: 5th wrong password lockout revokes active sessions immediately')
    page = c.sign_in('TESTFO', 'officer-password-1')[2]
    check(not signed_in(c) and 'ask the administrator' in page, 'after five wrong tries the right password is refused')
    check('Password reset needed' in admin.get('/admin')[2], 'administrator sees that a reset is needed')

    spoofed = Browser(address='not-an-ip-spoof')
    spoofed.sign_in('TESTNOBODY', 'wrong')
    check(psql("SELECT address FROM audit_log WHERE action = 'wrong_password' ORDER BY id DESC LIMIT 1") == 'unknown',
          'D90: invalid X-Forwarded-For value is sanitized to unknown')

    officer_id = psql("SELECT id FROM users WHERE staff_id='TESTFO'")
    update = admin.form('/admin', f'value="{officer_id}"')
    temporary = temp_password(admin.post('/admin', update + [('id', officer_id), ('task', 'reset')])[2])
    check(redirects_to(officer.get('/field-officer'), '/sign-in'), 'a reset ends existing sign-ins')
    officer = Browser()
    officer.sign_in('TESTFO', temporary)
    officer.change_password(temporary, 'officer-password-2')
    check(officer.get('/field-officer')[0] == 200, 'sign-in works again after the reset')

    old = dict(officer.cookies)
    del officer.cookies['access']
    check(officer.get('/field-officer')[0] == 200 and officer.cookies['refresh'] != old['refresh'], 'expired access token is renewed and the refresh token rotates')
    header, body, _ = old['access'].split('.')
    for forged in [f'{header}.{body}.{"A" * 43}',
                   base64.urlsafe_b64encode(b'{"alg":"none"}').decode().rstrip('=') + f'.{body}.']:
        f = Browser()
        f.cookies['access'] = forged
        check(redirects_to(f.get('/field-officer'), '/sign-in'), 'forged token refused')
    time.sleep(11)
    thief = Browser()
    thief.cookies['refresh'] = old['refresh']
    check(redirects_to(thief.get('/field-officer'), '/sign-in'), 'a used refresh token is refused')
    check(redirects_to(officer.get('/field-officer'), '/sign-in'), 'and its whole sign-in is ended')

    officer = Browser()
    officer.sign_in('TESTFO', 'officer-password-2')
    kept = dict(officer.cookies)
    officer.post('/field-officer', officer.form('/field-officer', 'Sign out'))
    check(not signed_in(officer), 'sign-out clears the cookies')
    officer.cookies = kept
    check(redirects_to(officer.get('/field-officer'), '/sign-in'), 'copied cookies are dead after sign-out')

    officer = Browser()
    officer.sign_in('TESTFO', 'officer-password-2')
    psql(f"UPDATE sessions SET expires_at = now() - interval '1 second' WHERE user_id = {officer_id}")
    del officer.cookies['access']
    check(redirects_to(officer.get('/field-officer'), '/sign-in'), 'no renewal after the sign-in has ended')
    officer = Browser()
    officer.sign_in('TESTFO', 'officer-password-2')
    check(psql(f"SELECT round(extract(epoch FROM max(expires_at - created_at))/3600) FROM sessions WHERE user_id = {officer_id} AND expires_at > now()") == '4', 'a sign-in lasts 4 hours')

    admin.post('/admin', update + [('id', officer_id), ('task', 'deactivate')])
    check(redirects_to(officer.get('/field-officer'), '/sign-in'), 'deactivation takes effect at once')
    d = Browser()
    d.sign_in('TESTFO', 'officer-password-2')
    check(not signed_in(d), 'deactivated account cannot sign in')

    admin.post('/admin', update + [('id', officer_id), ('task', 'activate')])
    guesser = Browser()
    for _ in range(30):
        guesser.sign_in('TESTNOBODY', 'wrong')
    check('Too many wrong tries' in guesser.sign_in('TESTADM', 'test-admin-password')[2], 'one address is limited after 30 failures')

    audit_checks(admin)

    print(f'ALL {passed} CHECKS PASSED')


if __name__ == '__main__':
    try:
        main()
    finally:
        cleanup()
