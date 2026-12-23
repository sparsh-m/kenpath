#!/usr/bin/env python3
"""Photo authenticity (AI14/T8), AI9 before/after check, and Ward Officer review (W3) tests.
Run with tests/run.sh, after closure.py and before sign_in.py."""
import json
import struct
import zlib

import sign_in
from sign_in import Browser, check, psql, redirects_to
from filing import JPEG, ANDHERI, citizen, send_complaint, filed_number, wait_for_suggestion
from routing import COLABA, act, case, forms, officer_id
from inspection import photo_hidden, photo_request, post_multipart
from ward import submit_inspection, ward_act

PNG_SIG = b'\x89PNG\r\n\x1a\n'


def file(phone_browser, form, description, place=ANDHERI, photos=(JPEG,)):
    number = filed_number(send_complaint(phone_browser, form, description, place=place, photos=photos))
    wait_for_suggestion(number)
    return number


def make_jpeg_with_app1(exif_tiff=None, xmp_xml=None, extra_tag=b''):
    segments = [b'\xff\xd8']
    if exif_tiff is not None:
        payload = b'Exif\x00\x00' + exif_tiff
        segments.append(b'\xff\xe1' + struct.pack('>H', len(payload) + 2) + payload)
    if xmp_xml is not None:
        payload = b'http://ns.adobe.com/xap/1.0/\x00' + xmp_xml.encode('utf-8')
        segments.append(b'\xff\xe1' + struct.pack('>H', len(payload) + 2) + payload)
    segments.append(b'\xff\xda\x00\x08\x01\x01\x00\x00?\x00' + extra_tag + b'\xff\xd9')
    return b''.join(segments)


def make_tiff_exif(make=None, model=None, software=None, gps=None):
    """Builds a minimal little-endian TIFF header + IFD0 (+ optional GPS IFD) for pure-Node EXIF testing."""
    entries = []
    strings = bytearray()
    ifd0_count = (1 if make else 0) + (1 if model else 0) + (1 if software else 0) + (1 if gps else 0)
    data_start = 8 + 2 + ifd0_count * 12 + 4

    def add_ascii(tag, val):
        raw = val.encode('ascii') + b'\x00'
        if len(raw) <= 4:
            entries.append(struct.pack('<HHII', tag, 2, len(raw), struct.unpack('<I', raw.ljust(4, b'\x00'))[0]))
        else:
            off = data_start + len(strings)
            strings.extend(raw)
            entries.append(struct.pack('<HHII', tag, 2, len(raw), off))

    if make:
        add_ascii(0x010F, make)
    if model:
        add_ascii(0x0110, model)
    if software:
        add_ascii(0x0131, software)

    gps_bytes = bytearray()
    if gps:
        lat, lng = gps
        lat_ref = b'N\x00\x00\x00' if lat >= 0 else b'S\x00\x00\x00'
        lng_ref = b'E\x00\x00\x00' if lng >= 0 else b'W\x00\x00\x00'
        gps_ifd_off = data_start + len(strings)
        entries.append(struct.pack('<HHII', 0x8825, 4, 1, gps_ifd_off))

        gps_data_off = gps_ifd_off + 2 + 4 * 12 + 4
        lat_abs, lng_abs = abs(lat), abs(lng)

        def dms(val):
            d = int(val)
            m_f = (val - d) * 60
            m = int(m_f)
            s = int(round((m_f - m) * 60 * 1000))
            return struct.pack('<IIIIII', d, 1, m, 1, s, 1000)

        gps_ifd = bytearray()
        gps_ifd.extend(struct.pack('<H', 4))
        gps_ifd.extend(struct.pack('<HHII', 0x0001, 2, 2, struct.unpack('<I', lat_ref)[0]))
        gps_ifd.extend(struct.pack('<HHII', 0x0002, 5, 3, gps_data_off))
        gps_ifd.extend(struct.pack('<HHII', 0x0003, 2, 2, struct.unpack('<I', lng_ref)[0]))
        gps_ifd.extend(struct.pack('<HHII', 0x0004, 5, 3, gps_data_off + 24))
        gps_ifd.extend(struct.pack('<I', 0))
        gps_bytes.extend(gps_ifd)
        gps_bytes.extend(dms(lat_abs))
        gps_bytes.extend(dms(lng_abs))

    header = b'II' + struct.pack('<HI', 42, 8)
    ifd0 = struct.pack('<H', ifd0_count) + b''.join(entries) + struct.pack('<I', 0)
    return header + ifd0 + bytes(strings) + bytes(gps_bytes)


def make_png_with_chunks(chunks):
    out = [PNG_SIG]
    for ctype, data in chunks:
        crc = zlib.crc32(ctype + data) & 0xFFFFFFFF
        out.append(struct.pack('>I', len(data)) + ctype + data + struct.pack('>I', crc))
    ihdr = struct.pack('>IIBBBBB', 1, 1, 8, 2, 0, 0, 0)
    iend = b''
    return b''.join([
        PNG_SIG,
        struct.pack('>I', len(ihdr)) + b'IHDR' + ihdr + struct.pack('>I', zlib.crc32(b'IHDR' + ihdr) & 0xFFFFFFFF),
        *out[1:],
        struct.pack('>I', 0) + b'IEND' + struct.pack('>I', zlib.crc32(b'IEND') & 0xFFFFFFFF),
    ])


def create_approved_case(c, c_form, co, wo1, fo1_id, tag, desc='MINOR damaged kerb'):
    c_photo = JPEG + f'-citizen-{tag}'.encode()
    number = file(c, c_form, desc, photos=(c_photo,))
    act(co, 'queue', number, 'name="officer"', type='pothole', department='roads_traffic', severity='medium', officer=fo1_id)
    return number, c_photo


def main():
    sign_in.passed = 0
    c = citizen('9820000095')
    c_form = c.form('/report', 'name="photos"')

    co = Browser()
    co.sign_in('CO001', 'Demo@12345')
    fo1 = Browser()
    fo1.sign_in('FO001', 'Demo@12345')
    fo2 = Browser()
    fo2.sign_in('FO002', 'Demo@12345')
    wo1 = Browser()
    wo1.sign_in('WO001', 'Demo@12345')
    wo2 = Browser()
    wo2.sign_in('WO002', 'Demo@12345')
    fo1_id = officer_id('FO001')

    # ------------------------------------------------------------------
    # 1. D83: Inspection upload checks SHA-256 reuse + EXIF markers (advisory only).
    # ------------------------------------------------------------------
    case_insp, citizen_photo_1 = create_approved_case(c, c_form, co, wo1, fo1_id, 'insp-1')
    insp_cid = case(case_insp, 'id')
    insp_page = fo1.get(f'/field-officer/{insp_cid}')[2]
    insp_fields, _ = forms(insp_page, 'name="checklistCount"')
    edited_jpeg_insp = make_jpeg_with_app1(
        exif_tiff=make_tiff_exif(make='Canon', model='EOS', software='Adobe Photoshop 25.0'),
        extra_tag=b'insp-edited',
    )
    res_insp = post_multipart(
        fo1, f'/field-officer/{insp_cid}',
        insp_fields + [('id', insp_cid), ('intent', 'submit'), ('severity', 'medium'), ('estimatedCost', '500'),
                       ('remarks', 'Checked kerb'), ('report', 'Inspection completed with photos.')],
        [('photos', 'reuse.jpg', 'image/jpeg', citizen_photo_1),
         ('photos', 'edited.jpg', 'image/jpeg', edited_jpeg_insp)],
    )
    check(redirects_to(res_insp, '/field-officer') and case(case_insp, 'status') == 'inspected',
          'D83: inspection submit succeeds even when AI14 flags inspection photos')
    insp_flags_count = psql(
        f"SELECT count(*) FROM complaint_photos WHERE complaint_id = {insp_cid} AND kind = 'inspection' AND jsonb_array_length(ai_authenticity_flags) > 0"
    )
    check(insp_flags_count == '2', 'D83: inspection photos store AI14 reuse and software flags')
    wo_insp_detail = wo1.get(f'/ward-officer/{insp_cid}')[2]
    check('Reused photo (duplicate SHA-256)' in wo_insp_detail and 'Editing or AI software marker detected' in wo_insp_detail,
          'D83: Ward Officer sees advisory AI14 warnings on inspection photos')

    # Approve case_insp for completion testing.
    assert redirects_to(ward_act(wo1, insp_cid, 'approve', orderText='Repair kerb.', reason='OK'), '/ward-officer')

    # ------------------------------------------------------------------
    # 2. Completion AI14: SHA-256 reuse -> held in completion_review -> W3 Return -> Re-upload.
    # ------------------------------------------------------------------
    comp_page = fo1.get(f'/field-officer/{insp_cid}')[2]
    comp_fields, _ = forms(comp_page, 'name="note"')
    res_reuse = post_multipart(
        fo1, f'/field-officer/{insp_cid}',
        comp_fields + [('id', insp_cid), ('note', 'Trying reused citizen photo')],
        [('photos', 'reused.jpg', 'image/jpeg', citizen_photo_1)],
    )
    check(redirects_to(res_reuse, '/field-officer') and f'held={case_insp}' in res_reuse[1],
          'reused completion photo redirects with held banner')
    check(case(case_insp, 'status') == 'completion_review', 'reused completion photo holds case in completion_review')
    check(psql(f"SELECT ai_improvement FROM completions WHERE complaint_id = {insp_cid} ORDER BY id DESC LIMIT 1") == 'improved',
          'AI9 ran and stored improved verdict even when AI14 held the photo')
    check(psql(f"SELECT reused_from_photo_id IS NOT NULL FROM complaint_photos WHERE complaint_id = {insp_cid} AND kind = 'completion' LIMIT 1") == 't',
          'reused_from_photo_id links back to original upload')
    check(psql(f"SELECT action FROM audit_log WHERE target = '{case_insp}' ORDER BY id DESC LIMIT 1") == 'completion_flagged',
          'completion_flagged logged in audit_log')

    # FO sees held case in Submitted tab, read-only, and can still view completion photo.
    fo_sub = fo1.get('/field-officer?tab=submitted')[2]
    check(case_insp in fo_sub and 'Completion review' in fo_sub, 'FO Submitted tab shows completion_review badge')
    fo_held_detail = fo1.get(f'/field-officer/{insp_cid}')[2]
    check('awaiting Ward Officer review' in fo_held_detail and 'name="note"' not in fo_held_detail,
          'FO cannot re-submit while case is in completion_review')
    held_photo_id = psql(f"SELECT id FROM complaint_photos WHERE complaint_id = {insp_cid} AND kind = 'completion' ORDER BY id DESC LIMIT 1")
    check(photo_request(fo1, held_photo_id).status == 200 and photo_request(wo1, held_photo_id).status == 200,
          'FO and WO can view photo while in completion_review')
    check(photo_hidden(wo2, held_photo_id) and photo_hidden(fo2, held_photo_id),
          'cross-ward WO and other FO get 404 on completion_review photo')

    # Ward Officer sees case on Completion review tab (D80).
    wo_comp_tab = wo1.get('/ward-officer?tab=completions')[2]
    check(case_insp in wo_comp_tab and 'Photo authenticity flagged' in wo_comp_tab,
          'D80: WO Completion review tab lists held case with AI14 badge')
    check(wo2.get(f'/ward-officer/{insp_cid}')[0] == 404, 'cross-ward WO gets 404 on completion_review detail')

    wo_comp_detail = wo1.get(f'/ward-officer/{insp_cid}')[2]
    check('Before photos' in wo_comp_detail and 'Reused photo (duplicate SHA-256)' in wo_comp_detail
          and case_insp in wo_comp_detail,
          'W3 detail shows before/after photos and AI14 reuse flag')

    # Return requires reason; valid return sends case back to FO approved queue.
    ret_fields, _ = forms(wo_comp_detail, 'value="return_completion"')
    res_ret_empty = wo1.post(f'/ward-officer/{insp_cid}', ret_fields + [('id', insp_cid), ('reason', '')])
    check('Write a reason.' in res_ret_empty[2] and case(case_insp, 'status') == 'completion_review',
          'W3 return requires a reason')

    # Cross-role FO/CO cannot call return/accept completion actions.
    fo1.post(f'/ward-officer/{insp_cid}', ret_fields + [('id', insp_cid), ('reason', 'Sneak')])
    check(case(case_insp, 'status') == 'completion_review', 'FO cannot invoke WO completion return')

    res_ret_ok = wo1.post(f'/ward-officer/{insp_cid}', ret_fields + [('id', insp_cid), ('reason', 'Uploaded original complaint photo; retake on site.')])
    check(redirects_to(res_ret_ok, '/ward-officer') and f'compReturned={case_insp}' in res_ret_ok[1],
          'W3 return redirects with compReturned banner')
    check(case(case_insp, 'status, completion_return_reason') == 'approved|Uploaded original complaint photo; retake on site.',
          'W3 return moves case back to approved with completion_return_reason')
    check(psql(f"SELECT ward_decision::text FROM completions WHERE complaint_id = {insp_cid} ORDER BY id DESC LIMIT 1") == 'returned',
          'completions row records ward_decision=returned')
    check(psql(f"SELECT action FROM audit_log WHERE target = '{case_insp}' ORDER BY id DESC LIMIT 1") == 'completion_returned',
          'completion_returned logged in audit_log')

    # FO sees return reason on To complete tab & detail, plus previous attempt.
    fo_app = fo1.get('/field-officer?tab=approved')[2]
    check('Completion photo returned by Ward Officer' in fo_app and 'retake on site' in fo_app,
          'FO To complete tab surfaces Ward completion return reason')
    fo_reupload_detail = fo1.get(f'/field-officer/{insp_cid}')[2]
    check('Earlier completion uploads' in fo_reupload_detail and 'Uploaded original complaint photo; retake on site.' in fo_reupload_detail,
          'FO detail displays prior returned completion attempt and Ward reason')

    # FO re-uploads a clean photo WITHOUT EXIF/C2PA ("absence proves nothing") -> closes directly!
    clean_reupload = make_jpeg_with_app1(exif_tiff=make_tiff_exif(make='Samsung', model='Galaxy S24'), extra_tag=b'clean-reupload')
    reupload_fields, _ = forms(fo_reupload_detail, 'name="note"')
    res_reupload_ok = post_multipart(
        fo1, f'/field-officer/{insp_cid}',
        reupload_fields + [('id', insp_cid), ('note', 'Genuine site photo taken after repair.')],
        [('photos', 'genuine.jpg', 'image/jpeg', clean_reupload)],
    )
    check(redirects_to(res_reupload_ok, '/field-officer') and f'closed={case_insp}' in res_reupload_ok[1],
          'clean re-upload with plain camera EXIF closes case directly')
    check(case(case_insp, 'status, completion_return_reason IS NULL') == 'closed|t',
          'clean re-upload clears completion_return_reason and closes case')

    # ------------------------------------------------------------------
    # 3. AI14 GPS Location Mismatch (in-app camera + EXIF GPS) & within-range pass.
    # ------------------------------------------------------------------
    case_gps, _ = create_approved_case(c, c_form, co, wo1, fo1_id, 'gps-1')
    gps_cid = case(case_gps, 'id')
    submit_inspection(fo1, case_gps, severity='medium')
    assert redirects_to(ward_act(wo1, gps_cid, 'approve', orderText='Fix kerb.', reason='OK'), '/ward-officer')

    gps_detail = fo1.get(f'/field-officer/{gps_cid}')[2]
    gps_fields, _ = forms(gps_detail, 'name="note"')
    far_meta = json.dumps([{'source': 'in_app_camera', 'capturedAt': '2026-12-23T04:00:00Z',
                            'lng': float(COLABA[0]), 'lat': float(COLABA[1]), 'accuracyM': 15}])
    res_far = post_multipart(
        fo1, f'/field-officer/{gps_cid}',
        gps_fields + [('id', gps_cid), ('note', 'Far GPS test'), ('captureMeta', far_meta)],
        [('photos', 'far.jpg', 'image/jpeg', JPEG + b'-far-gps')],
    )
    check(case(case_gps, 'status') == 'completion_review', 'in-app camera location mismatch holds case')
    check('location_mismatch' in psql(f"SELECT ai_authenticity_flags::text FROM complaint_photos WHERE complaint_id = {gps_cid} AND kind = 'completion' ORDER BY id DESC LIMIT 1"),
          'location_mismatch flag stored on complaint_photos')

    # Return to FO, then test forged near captureMeta + far EXIF GPS -> must still hold!
    wo_gps_detail = wo1.get(f'/ward-officer/{gps_cid}')[2]
    check('Capture location far from complaint' in wo_gps_detail, 'WO sees location_mismatch warning')
    ret_gps_fields, _ = forms(wo_gps_detail, 'value="return_completion"')
    wo1.post(f'/ward-officer/{gps_cid}', ret_gps_fields + [('id', gps_cid), ('reason', 'Photo GPS was in Colaba.')])

    exif_gps_far = make_jpeg_with_app1(
        exif_tiff=make_tiff_exif(make='Pixel', model='8', gps=(float(COLABA[1]), float(COLABA[0]))),
        extra_tag=b'exif-gps-far',
    )
    forged_near_meta = json.dumps([{'source': 'in_app_camera', 'capturedAt': '2026-12-23T04:02:00Z',
                                    'lng': float(ANDHERI[0]), 'lat': float(ANDHERI[1]), 'accuracyM': 10}])
    gps_fields_2, _ = forms(fo1.get(f'/field-officer/{gps_cid}')[2], 'name="note"')
    post_multipart(
        fo1, f'/field-officer/{gps_cid}',
        gps_fields_2 + [('id', gps_cid), ('note', 'EXIF GPS far test'), ('captureMeta', forged_near_meta)],
        [('photos', 'exif-far.jpg', 'image/jpeg', exif_gps_far)],
    )
    check(case(case_gps, 'status') == 'completion_review',
          'D92: forged near captureMeta cannot suppress far EXIF GPS location_mismatch')

    wo_gps_detail_2 = wo1.get(f'/ward-officer/{gps_cid}')[2]
    ret_gps_fields_2, _ = forms(wo_gps_detail_2, 'value="return_completion"')
    wo1.post(f'/ward-officer/{gps_cid}', ret_gps_fields_2 + [('id', gps_cid), ('reason', 'Still wrong GPS.')])

    near_meta = json.dumps([{'source': 'in_app_camera', 'capturedAt': '2026-12-23T04:05:00Z',
                             'lng': float(ANDHERI[0]) + 0.0001, 'lat': float(ANDHERI[1]) + 0.0001, 'accuracyM': 12}])
    gps_fields_3, _ = forms(fo1.get(f'/field-officer/{gps_cid}')[2], 'name="note"')
    post_multipart(
        fo1, f'/field-officer/{gps_cid}',
        gps_fields_3 + [('id', gps_cid), ('note', 'On-site camera capture'), ('captureMeta', near_meta)],
        [('photos', 'onsite.jpg', 'image/jpeg', JPEG + b'-near-gps')],
    )
    check(case(case_gps, 'status') == 'closed', 'in-app camera within complaint radius closes cleanly')
    check(psql(f"SELECT capture_source FROM complaint_photos WHERE complaint_id = {gps_cid} AND kind = 'completion' ORDER BY created_at DESC, id DESC LIMIT 1") == 'in_app_camera',
          'in_app_camera capture_source persisted')

    # ------------------------------------------------------------------
    # 4. PNG AI/C2PA detection + AI9 not_improved/cannot_tell + W3 Accept & close.
    # ------------------------------------------------------------------
    case_ai, _ = create_approved_case(c, c_form, co, wo1, fo1_id, 'ai-1')
    ai_cid = case(case_ai, 'id')
    submit_inspection(fo1, case_ai, severity='medium')
    assert redirects_to(ward_act(wo1, ai_cid, 'approve', orderText='Repair kerb.', reason='OK'), '/ward-officer')

    ai_png = make_png_with_chunks([
        (b'tEXt', b'Software\x00ComfyUI\nparameters\x00Steps: 20, Sampler: Euler'),
        (b'caBX', b'c2pa.manifest urn:c2pa trainedAlgorithmicMedia'),
    ])
    ai_fields, _ = forms(fo1.get(f'/field-officer/{ai_cid}')[2], 'name="note"')
    post_multipart(
        fo1, f'/field-officer/{ai_cid}',
        ai_fields + [('id', ai_cid), ('note', 'NOT_IMPROVED synthetic upload')],
        [('photos', 'ai.png', 'image/png', ai_png)],
    )
    check(case(case_ai, 'status') == 'completion_review', 'PNG AI/C2PA + NOT_IMPROVED holds case')
    ai_photo_row = psql(
        f"SELECT c2pa_present, ai_authenticity_flags::text FROM complaint_photos WHERE complaint_id = {ai_cid} AND kind = 'completion' LIMIT 1"
    )
    check(ai_photo_row.startswith('t|') and 'ai_or_edited_marker' in ai_photo_row and 'c2pa_ai_claim' in ai_photo_row,
          'PNG tEXt/caBX detects c2pa_present, ai_or_edited_marker, and c2pa_ai_claim')

    wo_ai_detail = wo1.get(f'/ward-officer/{ai_cid}')[2]
    check('Not improved' in wo_ai_detail and 'C2PA metadata present' in wo_ai_detail
          and 'Editing or AI software marker detected' in wo_ai_detail and 'C2PA AI-generated claim detected' in wo_ai_detail,
          'WO W3 review renders AI9 not_improved and all AI14 badges')

    accept_fields, _ = forms(wo_ai_detail, 'value="accept_completion"')
    res_accept = wo1.post(f'/ward-officer/{ai_cid}', accept_fields + [('id', ai_cid), ('reason', 'Verified in person on ward round.')])
    check(redirects_to(res_accept, '/ward-officer') and f'accepted={case_ai}' in res_accept[1],
          'W3 Accept & close redirects with accepted banner')
    check(case(case_ai, 'status, closed_at IS NOT NULL') == 'closed|t', 'W3 Accept & close transitions to closed')
    check(psql(f"SELECT ward_decision::text FROM completions WHERE complaint_id = {ai_cid} ORDER BY id DESC LIMIT 1") == 'approved',
          'completions row records ward_decision=approved')
    check(psql(f"SELECT action FROM audit_log WHERE target = '{case_ai}' ORDER BY id DESC LIMIT 1") == 'completion_accepted',
          'completion_accepted logged in audit_log')
    check(psql(f"SELECT count(*) FROM case_history WHERE target = '{case_ai}' AND action IN ('completion_flagged', 'completion_accepted')") == '2',
          'case_history exposes completion_flagged and completion_accepted')

    # Verify CANNOT_TELL also holds.
    case_ct, _ = create_approved_case(c, c_form, co, wo1, fo1_id, 'ct-1')
    ct_cid = case(case_ct, 'id')
    submit_inspection(fo1, case_ct, severity='low')
    assert redirects_to(ward_act(wo1, ct_cid, 'approve', orderText='Fix kerb.', reason='OK'), '/ward-officer')
    ct_fields, _ = forms(fo1.get(f'/field-officer/{ct_cid}')[2], 'name="note"')
    post_multipart(
        fo1, f'/field-officer/{ct_cid}',
        ct_fields + [('id', ct_cid), ('note', 'CANNOT_TELL blurry lighting')],
        [('photos', 'ct.jpg', 'image/jpeg', JPEG + b'-cannot-tell')],
    )
    check(case(case_ct, 'status') == 'completion_review'
          and psql(f"SELECT ai_improvement FROM completions WHERE complaint_id = {ct_cid}") == 'cannot_tell',
          'AI9 cannot_tell holds case in completion_review')

    # ------------------------------------------------------------------
    # 5. T1 resilience when AI9 fails (FAIL_PHOTO_AI): clean closes, reused holds.
    # ------------------------------------------------------------------
    case_t1_ok, _ = create_approved_case(c, c_form, co, wo1, fo1_id, 't1-ok')
    t1_ok_cid = case(case_t1_ok, 'id')
    submit_inspection(fo1, case_t1_ok, severity='low')
    assert redirects_to(ward_act(wo1, t1_ok_cid, 'approve', orderText='Fix kerb.', reason='OK'), '/ward-officer')
    t1_ok_fields, _ = forms(fo1.get(f'/field-officer/{t1_ok_cid}')[2], 'name="note"')
    post_multipart(
        fo1, f'/field-officer/{t1_ok_cid}',
        t1_ok_fields + [('id', t1_ok_cid), ('note', 'FAIL_PHOTO_AI clean fallback')],
        [('photos', 'plain.png', 'image/png', make_png_with_chunks([]))],
    )
    check(case(case_t1_ok, 'status') == 'closed'
          and psql(f"SELECT ai_status::text || '|' || coalesce(ai_improvement, 'none') FROM completions WHERE complaint_id = {t1_ok_cid}") == 'failed|none',
          'T1: clean completion without EXIF/C2PA closes cleanly when AI9 fails')

    case_t1_flag, t1_citizen = create_approved_case(c, c_form, co, wo1, fo1_id, 't1-flag')
    t1_flag_cid = case(case_t1_flag, 'id')
    submit_inspection(fo1, case_t1_flag, severity='low')
    assert redirects_to(ward_act(wo1, t1_flag_cid, 'approve', orderText='Fix kerb.', reason='OK'), '/ward-officer')
    t1_flag_fields, _ = forms(fo1.get(f'/field-officer/{t1_flag_cid}')[2], 'name="note"')
    post_multipart(
        fo1, f'/field-officer/{t1_flag_cid}',
        t1_flag_fields + [('id', t1_flag_cid), ('note', 'FAIL_PHOTO_AI reused photo')],
        [('photos', 'reuse-t1.jpg', 'image/jpeg', t1_citizen)],
    )
    check(case(case_t1_flag, 'status') == 'completion_review',
          'T1/D81: AI14 reuse flag still holds case even when AI9 fails')

    # Missing photo file on disk (ENOENT) must return 404, not 500.
    missing_pid = psql(f"SELECT id FROM complaint_photos WHERE complaint_id = {t1_ok_cid} AND kind = 'completion' LIMIT 1")
    sign_in.subprocess.check_call(['docker', 'compose', 'exec', '-T', 'web', 'rm', '-f', f'/data/uploads/{missing_pid}'])
    check(wo1.get(f'/photos/{missing_pid}')[0] == 404, 'missing photo file on disk returns 404 instead of 500')

    print(f'ALL {sign_in.passed} PHOTO VERIFICATION CHECKS PASSED')


if __name__ == '__main__':
    main()
