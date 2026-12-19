# Парсер учителя для Logika Offline: окремий застосунок не потрібен,
# кнопка "Спарсити" в локальній програмі запускає цей файл вбудованим Python.
# Обліковки працівника: env LOGIKA_TEACHER_LOGIN / LOGIKA_TEACHER_PASSWORD.
# Тільки читання платформи (GET + один POST result/content при --with-code).
import argparse, base64, hashlib, html as htmlmod, json, os, re, sys, time, urllib.error, urllib.parse, urllib.request, uuid, zipfile
from datetime import datetime, timezone
from pathlib import Path

API = 'https://api.logikaschool.com.ua'
ORIGIN = 'https://backoffice.logikaschool.com.ua'
LOGIKA_RSA_PUBKEY_PEM = """-----BEGIN PUBLIC KEY----- MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA3JY9WRwnMeFcnZMIwlAmmGrHqXwxt4svtCaNl5Sgd/YEsCi+m7Bu3eg0h/CEiRylGlXmHBvIZf1k7xF76IgoEOomgTaW+1Q/9wkIuvh7lj9SjeeqQlDVbtighi7cKKly6rfoa8uFNVYCHeZ2Ro5U6H1kHahDg5WRCx22xj6q//NqSPVbaN/V3hpBj34WSJYjMApajHUElJ7cAPUlK6tlHgZvk3PvSr3IZFaUhv6ewBys+Xpx0wt7GsUfRADzgisItuW+L/vDcWICnp+9C64CxGZ1s7AMBBRQhXYEN92O1EBWw0Dg4JOo/Ez+cOdeeeZ4nN0g/fKDVVWRN1VZswe0NwIDAQAB -----END PUBLIC KEY-----"""
_token = None
_xsrf = None

def http_json(method, url, headers=None, body=None, timeout=30.0):
    h = {'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', 'Accept': 'application/json', 'Accept-Language': 'uk-UA,uk;q=0.9,en;q=0.8', 'Origin': ORIGIN, 'Referer': ORIGIN + '/', 'Request-Id': str(uuid.uuid4())}
    if headers: h.update(headers)
    data = None
    if body is not None:
        data = json.dumps(body, ensure_ascii=False).encode(); h['Content-Type'] = 'application/json'
    req = urllib.request.Request(url, data=data, headers=h, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            text = r.read().decode('utf-8', 'ignore')
            try: return r.status, json.loads(text)
            except Exception: return r.status, text
    except urllib.error.HTTPError as e:
        text = e.read().decode('utf-8', 'ignore')
        try: return e.code, json.loads(text)
        except Exception: return e.code, text

_MODE = 'teacher'
_student_id = None
_student_login = None

def _extract_token(body):
    p = body.get('data') if isinstance(body, dict) and isinstance(body.get('data'), dict) else body
    if isinstance(p, dict): return p.get('accessToken') or p.get('access_token') or p.get('token')
    return None

def _find_student_id(obj):
    if isinstance(obj, dict):
        for k in ('studentId', 'student_id'):
            if isinstance(obj.get(k), int): return obj[k]
        for v in obj.values():
            r = _find_student_id(v)
            if r: return r
    elif isinstance(obj, list):
        for v in obj:
            r = _find_student_id(v)
            if r: return r
    return None

def _jwt_payload(token):
    try:
        part = token.split('.')[1]; part += '=' * (-len(part) % 4)
        return json.loads(__import__('base64').urlsafe_b64decode(part))
    except Exception:
        return {}

_rsa_numbers_cache = None
def _rsa_numbers():
    global _rsa_numbers_cache
    if _rsa_numbers_cache: return _rsa_numbers_cache
    b64 = ''.join(LOGIKA_RSA_PUBKEY_PEM.replace('-----BEGIN PUBLIC KEY-----', '').replace('-----END PUBLIC KEY-----', '').split())
    der = base64.b64decode(b64)
    def _len(d, i):
        first = d[i]; i += 1
        if first < 128: return first, i
        nb = first & 0x7f
        return int.from_bytes(d[i:i+nb], 'big'), i + nb
    def _tlv(d, i):
        tag = d[i]; i += 1
        ln, i = _len(d, i)
        return tag, d[i:i+ln], i + ln
    _t, spki, _x = _tlv(der, 0)
    i = 0
    _t, _alg, i = _tlv(spki, i)
    _t, bits, i = _tlv(spki, i)
    _t, rsa, _x = _tlv(bits[1:], 0)
    i = 0
    _t, nb, i = _tlv(rsa, i)
    _t, eb, i = _tlv(rsa, i)
    _rsa_numbers_cache = (int.from_bytes(nb, 'big'), int.from_bytes(eb, 'big'))
    return _rsa_numbers_cache

def _rsa_encrypt_hex(data: bytes) -> str:
    n, e = _rsa_numbers()
    k = (n.bit_length() + 7) // 8
    ps_len = k - len(data) - 3
    if ps_len < 8: raise ValueError('plaintext too long for RSA block')
    ps = bytearray()
    while len(ps) < ps_len:
        ps.extend(b for b in os.urandom(ps_len - len(ps)) if b != 0)
    em = b'\x00\x02' + bytes(ps) + b'\x00' + data
    return pow(int.from_bytes(em, 'big'), e, n).to_bytes(k, 'big').hex()

def _http_text(url, headers, text):
    h = {'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', 'Accept': 'application/json', 'Accept-Language': 'uk-UA,uk;q=0.9,en;q=0.8', 'Origin': ORIGIN, 'Referer': ORIGIN + '/', 'Request-Id': str(uuid.uuid4()), 'Content-Type': 'text/plain;charset=UTF-8'}
    if headers: h.update(headers)
    req = urllib.request.Request(url, data=text.encode('utf-8'), headers=h, method='POST')
    try:
        with urllib.request.urlopen(req, timeout=30.0) as r:
            t = r.read().decode('utf-8', 'ignore')
            try: return r.status, json.loads(t)
            except Exception: return r.status, t
    except urllib.error.HTTPError as e:
        t = e.read().decode('utf-8', 'ignore')
        try: return e.code, json.loads(t)
        except Exception: return e.code, t

def _login_student():
    global _token, _xsrf, _student_id, _student_login
    _login_roles = []
    tok = os.environ.get('LOGIKA_STUDENT_TOKEN')
    if tok:
        st, body = http_json('POST', API + '/auth/login/student/refresh-token', {}, {'refreshToken': tok})
        cand = _extract_token(body) if st == 200 else None
        if cand:
            _token = cand
        else:
            _token = tok
            st2, _c = http_json('GET', API + '/csrf-token', {'Authorization': 'Bearer ' + _token})
            if st2 != 200: raise RuntimeError('студентський токен невалідний')
    else:
        login, password = os.environ.get('LOGIKA_STUDENT_LOGIN'), os.environ.get('LOGIKA_STUDENT_PASSWORD')
        if not login or not password: raise RuntimeError('Немає студентського логіна/пароля для синхронізації')
        def _msg(b):
            if isinstance(b, dict):
                return str(b.get('messageCode') or b.get('code') or '') + ' ' + str(b.get('messageText') or b.get('message') or '')
            return str(b)[:120]
        _codes = []
        def _attempt(label, url, headers, raw=None):
            if raw is not None:
                st, body = _http_text(url, headers, raw)
            else:
                st, body = http_json('POST', url, headers, {'login': login, 'password': password})
            _m = _msg(body).strip()
            _codes.append(label + '=' + str(st) + '/' + (_m.split(' ')[0] if _m else ''))
            print(f"login attempt {label}: HTTP {st} {_m[:160]}", file=sys.stderr, flush=True)
            return st, body
        stud_h = {'Origin': 'https://student.logikaschool.com.ua', 'Referer': 'https://student.logikaschool.com.ua/login'}
        _st_csrf, _csrf = http_json('GET', API + '/csrf-token', {})
        _xsrf = (_csrf.get('token') or (_csrf.get('data') or {}).get('token')) if isinstance(_csrf, dict) else None
        print(f"login csrf: HTTP {_st_csrf} token={'так' if _xsrf else 'ні'}", file=sys.stderr, flush=True)
        tries = []
        _plain = json.dumps({'login': login.strip(), 'password': password.strip()}, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
        try:
            _enc = _rsa_encrypt_hex(_plain)
        except Exception as _e:
            _enc = None; print(f'login rsa encrypt fail: {_e}', file=sys.stderr, flush=True)
        st, body = 0, None
        if _enc:
            st, body = _attempt('v2enc', API + '/auth/v2/login/employee?systemType=STUDENT_CABINET', stud_h, raw=_enc); tries.append(f'v2enc={st}')
        if st != 200:
            st, body = _attempt('legacy+xsrf', API + '/auth/login/student', {**stud_h, **({'X-XSRF-TOKEN': _xsrf} if _xsrf else {})}); tries.append(f'legacy={st}')
        if st != 200:
            st, body = _attempt('legacy', API + '/auth/login/student', stud_h); tries.append(f'legacy2={st}')
        if st != 200:  # фолбек: звичайний employee-вхід (учительський тест-акаунт)
            st, body = _attempt('employee', API + '/auth/login/employee', {'Origin': ORIGIN, 'Referer': ORIGIN + '/', **({'X-XSRF-TOKEN': _xsrf} if _xsrf else {})}); tries.append(f'employee={st}')
        if st != 200: raise RuntimeError(f"login/student -> HTTP {st} ({', '.join(tries)}; {', '.join(_codes)}; перевір логін/пароль)")
        _token = _extract_token(body); _student_id = _find_student_id(body); _student_login = login
        if isinstance(body, dict):
            _src = body.get('data') if isinstance(body.get('data'), dict) else body
            for _r in (_src.get('roles') or []):
                if isinstance(_r, dict) and _r.get('name'): _login_roles.append(str(_r['name']))
                elif isinstance(_r, str): _login_roles.append(_r)
        print(f"login roles: {_login_roles}", file=sys.stderr, flush=True)
        if not _student_id and isinstance(body, dict) and isinstance(body.get('id'), int): _student_id = body['id']
        if not _token: raise RuntimeError('відповідь входу без токена')
    _env_sid = os.environ.get('LOGIKA_STUDENT_ID') or ''
    if not _student_id and _env_sid.isdigit(): _student_id = int(_env_sid)
    if not _student_id:
        pl = _jwt_payload(_token)
        _student_id = _find_student_id(pl)
        if not _student_id:
            for k in ('id', 'studentId', 'sub', 'userId'):
                v = pl.get(k)
                if isinstance(v, int) or (isinstance(v, str) and v.isdigit()): _student_id = int(v); break
    if not _student_login:
        pl = _jwt_payload(_token)
        for k in ('login', 'username', 'sub'):
            if isinstance(pl.get(k), str): _student_login = pl[k]; break
    if _login_roles and 'STUDENT' not in _login_roles and not _env_sid.isdigit(): _student_id = None
    st2, csrf = http_json('GET', API + '/csrf-token', {'Authorization': 'Bearer ' + _token})
    if st2 == 200 and isinstance(csrf, dict):
        _xsrf = csrf.get('token') or (csrf.get('data') or {}).get('token')
    return _token
def login():
    if _MODE == 'student': return _login_student()
    global _token, _xsrf
    tok = os.environ.get('LOGIKA_TEACHER_TOKEN')
    if tok:  # refresh-токен -> новий access; якщо не підійшов — сам токен як access
        st, body = http_json('POST', API + '/auth/refresh_token', {}, {'refreshToken': tok})
        p = (body.get('data') if isinstance(body, dict) and isinstance(body.get('data'), dict) else body) if isinstance(body, dict) else {}
        cand = p.get('accessToken') or p.get('access_token') or p.get('token') if isinstance(p, dict) else None
        if st == 200 and cand:
            _token = cand
        else:
            _token = tok
            st2, _csrf = http_json('GET', API + '/csrf-token', {'Authorization': 'Bearer ' + _token})
            if st2 != 200: raise RuntimeError('Токен невалідний (ні refresh, ні access)')
            _xsrf = None
            st3, csrf = http_json('GET', API + '/csrf-token', {'Authorization': 'Bearer ' + _token})
            if st3 == 200 and isinstance(csrf, dict):
                _xsrf = csrf.get('token') or (csrf.get('data') or {}).get('token')
            return _token
        st2, csrf = http_json('GET', API + '/csrf-token', {'Authorization': 'Bearer ' + _token})
        if st2 == 200 and isinstance(csrf, dict):
            _xsrf = csrf.get('token') or (csrf.get('data') or {}).get('token')
        return _token
    login, password = os.environ.get('LOGIKA_TEACHER_LOGIN'), os.environ.get('LOGIKA_TEACHER_PASSWORD')
    if not login or not password: raise RuntimeError('Немає токена ані логін/пароль працівника')
    st, body = http_json('POST', API + '/auth/login/employee', {}, {'login': login, 'password': password})
    if st != 200: raise RuntimeError(f'login/employee -> HTTP {st} (спробуйте токен)')
    p = body.get('data') if isinstance(body, dict) and isinstance(body.get('data'), dict) else body
    _token = p.get('accessToken') or p.get('access_token') or p.get('token')
    if not _token: raise RuntimeError('auth відповідь без токена')
    st2, csrf = http_json('GET', API + '/csrf-token', {'Authorization': 'Bearer ' + _token})
    if st2 == 200 and isinstance(csrf, dict):
        _xsrf = csrf.get('token') or (csrf.get('data') or {}).get('token')
    return _token

def api_get(path, params=None, retry=True):
    global _token
    if not _token: login()
    url = API + path + ('?' + urllib.parse.urlencode(params) if params else '')
    _h = {'Authorization': 'Bearer ' + _token}
    if _xsrf: _h['X-XSRF-TOKEN'] = _xsrf
    st, body = http_json('GET', url, _h)
    if st == 401 and retry:
        login(); return api_get(path, params, retry=False)
    if st >= 400:
        _m = ''
        if isinstance(body, dict): _m = str(body.get('messageCode') or '') + ' ' + str(body.get('messageText') or body.get('message') or '')
        raise RuntimeError(f'GET {path} -> HTTP {st} {_m.strip()}'[:300])
    return body

def strip_html(s):
    if not s: return ''
    s = re.sub(r'</(p|div|li|h\d)>|<br\s*/?>', '\n', str(s), flags=re.I)
    text = htmlmod.unescape(re.sub(r'<[^>]+>', '', s))
    text = re.sub(r'[ \t\r]+', ' ', text)
    text = re.sub(r' *\n *', '\n', text)
    text = re.sub(r'\n{3,}', '\n\n', text)
    return text.strip()

def parse_task(j):
    cj = {}
    if isinstance(j.get('content'), str) and j['content'].strip():
        try: cj = json.loads(j['content'])
        except Exception: cj = {'_rawContentHead': j['content'][:1500]}
    result, content = cj.get('result') or {}, cj.get('content') or {}
    res = {}
    for k in ('resultType', 'resultCheck', 'resultScore'):
        if result.get(k) is not None: res[k] = result[k]
    if result.get('codeTemplate') is not None: res['codeTemplate'] = result['codeTemplate']
    raw_desc = content.get('description') if isinstance(content, dict) else None
    if not (isinstance(raw_desc, str) and raw_desc.strip()): raw_desc = j.get('description')
    out = {'id': j.get('id'), 'name': j.get('name'), 'type': j.get('type'), 'mechanicType': j.get('mechanicType'),
           'common': cj.get('common'), 'result': res,
           'description': strip_html(raw_desc)}
    if isinstance(raw_desc, str) and '<' in raw_desc:
        out['descriptionHtml'] = raw_desc
    if isinstance(content, dict):
        if content.get('title'): out['title'] = content['title']
        for k in ('subTaskList', 'questionList'):
            if content.get(k) is not None: out[k] = content[k]
        extra = {k: v for k, v in content.items() if k not in ('title', 'description', 'subTaskList', 'questionList')}
        if extra: out['contentExtra'] = extra
    elif cj.get('_rawContentHead'): out.update(cj)
    return out

STATUS_MAP = {'PASSED': 'done', 'ON_REVIEW': 'on_review', 'FAILED': 'failed', 'IN_PROGRESS': 'in_progress'}
SUBMITTED = {'done', 'on_review', 'failed'}
IMG_PAT = re.compile(r'data:image/(\w+);base64,([A-Za-z0-9+/=\s]+)')

def extract_images(doc, pack: Path):
    imgdir = pack / 'assets' / 'extracted'; imgdir.mkdir(parents=True, exist_ok=True)
    def repl(m):
        raw = base64.b64decode(re.sub(r'\s', '', m.group(2)))
        name = hashlib.sha256(raw).hexdigest()[:16] + '.' + m.group(1).lower().replace('jpeg', 'jpg')
        f = imgdir / name
        if not f.exists(): f.write_bytes(raw)
        return f'assets/extracted/{name}'
    def walk(x):
        if isinstance(x, str): return IMG_PAT.sub(repl, x) if 'data:image' in x else x
        if isinstance(x, list): return [walk(v) for v in x]
        if isinstance(x, dict): return {k: walk(v) for k, v in x.items()}
        return x
    return walk(doc)

def normalize_answer(resp):
    if not isinstance(resp, dict): return None, None
    ans = resp.get('answer')
    if ans is None: return None, None
    if isinstance(ans, str):
        try: ans = json.loads(ans)
        except Exception: return None, None
    content = ans.get('content') if isinstance(ans, dict) else ans
    if isinstance(content, dict) and 'codeValue' in content:
        extra = {k: content[k] for k in ('checkedSubTaskIds',) if k in content}
        return content.get('codeValue'), (extra or None)
    return None, content

def download_media(doc, pack: Path):
    ids = set()
    def walk(x):
        if isinstance(x, dict):
            md = x.get('mediaDto')
            if isinstance(md, dict) and isinstance(md.get('id'), int): ids.add(md['id'])
            for v in x.values(): walk(v)
        elif isinstance(x, list):
            for v in x: walk(v)
    walk(doc)
    if not ids: return doc
    outdir = pack / 'assets' / 'media'; outdir.mkdir(parents=True, exist_ok=True)
    local = {}
    for mid in sorted(ids):
        try:
            meta = api_get(f'/media/{mid}')
            ext = str(meta.get('extension') or '').lower().lstrip('.')
            data = b''
            if meta.get('url'):
                with urllib.request.urlopen(meta['url'], timeout=30) as r: data = r.read()
            if not data and meta.get('croppedMedia'):
                data = base64.b64decode(meta['croppedMedia'])
            if ext and data:
                name = f'{mid}.{ext}'; (outdir / name).write_bytes(data); local[mid] = f'assets/media/{name}'
        except Exception as e:
            print(f'WARN media {mid}: {e}', flush=True)
    def annotate(x):
        if isinstance(x, dict):
            md = x.get('mediaDto')
            if isinstance(md, dict) and md.get('id') in local: md['localPath'] = local[md['id']]
            for v in x.values(): annotate(v)
        elif isinstance(x, list):
            for v in x: annotate(v)
    annotate(doc)
    print(f'media downloaded={len(local)}/{len(ids)}', flush=True)
    return doc

IMG_SRC_PAT = re.compile('<img[^>]+src="([^"]+)"', re.I)
IMG_FILE_PAT = re.compile(r'''["']([^"']+[.](?:png|jpe?g|gif|bmp|webp))["']''', re.I)

def _img_ext(name):
    return name.rsplit('.', 1)[-1].lower() if '.' in name else ''

def attach_task_files(doc):
    attached = 0
    for les in doc.get('lessons') or []:
        for u in les.get('units') or []:
            for t in u.get('tasks') or []:
                html = t.get('descriptionHtml') or ''
                srcs = [s for s in IMG_SRC_PAT.findall(html) if s.startswith('assets/')]
                if not srcs: continue
                blob = ((t.get('result') or {}).get('codeTemplate') or '')
                for st in t.get('subTaskList') or []: blob += chr(10) + (st.get('description') or '')
                refs = []
                for r in IMG_FILE_PAT.findall(blob):
                    name = r.split('/')[-1]
                    stem = name.rsplit('.', 1)[0]
                    is_sha = len(stem) == 16 and all(c in '0123456789abcdef' for c in stem)
                    if name not in refs and not is_sha: refs.append(name)
                wants = ('pygame.image.load' in blob) or ('картин' in blob.lower())
                matched = any(i < len(refs) and _img_ext(refs[i]) == _img_ext(srcs[i]) for i in range(len(srcs)))
                if not (wants or matched): continue
                files = []
                for i, src in enumerate(srcs):
                    ext = _img_ext(src) or 'png'
                    if ext not in ('png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp'): ext = 'png'
                    if i < len(refs) and _img_ext(refs[i]) == ext:
                        name = refs[i]
                    elif len(srcs) == 1:
                        name = 'картинка.' + ext
                    else:
                        name = f'картинка{i + 1}.' + ext
                    files.append({'src': src, 'name': name})
                if files:
                    t['taskFiles'] = files; attached += len(files)
    print(f'task files attached={attached}', flush=True)
    return doc
def cmd_content(a):
    course = api_get(f'/courses/{a.course}')
    out = Path(a.out); out.mkdir(parents=True, exist_ok=True)
    lessons, total = [], 0
    for mod in course.get('modules') or []:
        for les in mod.get('lessons') or []:
            lj = api_get(f"/lessons/{les['id']}")
            units = []
            for u in lj.get('units') or []:
                tasks = [parse_task(api_get(f"/tasks/{t['id']}")) for t in (u.get('tasks') or [])]
                total += len(tasks); units.append({'id': u.get('id'), 'name': u.get('name'), 'tasks': tasks})
            lessons.append({'id': les['id'], 'name': lj.get('name'), 'moduleId': mod.get('id'), 'moduleName': mod.get('name'),
                            'materials': [{'name': m.get('name'), 'link': m.get('link')} for m in (lj.get('lessonMaterials') or [])], 'units': units})
    doc = {'format': 'logika-offline-content', 'schema': 1, 'courseId': a.course, 'courseName': course.get('name'),
           'generatedAt': datetime.now(timezone.utc).isoformat()}
    doc['lessons'] = lessons
    doc = extract_images(doc, out)
    doc = download_media(doc, out)
    doc = attach_task_files(doc)
    (out / 'course.json').write_text(json.dumps(doc, ensure_ascii=False), encoding='utf-8')
    (out / 'index.json').write_text(json.dumps({'format': 'logika-offline-course', 'schema': 1, 'courseId': a.course, 'courseName': course.get('name'), 'generatedAt': doc['generatedAt'], 'lessons': len(lessons), 'tasks': total, 'file': 'course.json'}, ensure_ascii=False, indent=1), encoding='utf-8')
    print(f'CONTENT OK lessons={len(lessons)} tasks={total} out={out}', flush=True)

def cmd_progress(a):
    rows = api_get('/groups/students/all', {'groupId': a.group})
    if isinstance(rows, dict): rows = rows.get('content') or []
    kids = [{'studentId': r.get('studentId'), 'login': r.get('studentLogin'), 'fullName': r.get('studentFullName'),
             'groupId': a.group, 'groupName': r.get('groupName'), 'status': r.get('studentStatus')} for r in (rows or [])]
    course = api_get(f'/courses/{a.course}')
    lesson_module = {les['id']: mod.get('id') for mod in (course.get('modules') or []) for les in (mod.get('lessons') or [])}
    out = Path(a.out); (out / 'students').mkdir(parents=True, exist_ok=True)
    rawdir = out / 'raw-answers'; rawdir.mkdir(parents=True, exist_ok=True)
    index = {'format': 'logika-offline-progress-pack', 'schema': 1, 'courseId': a.course, 'generatedAt': datetime.now(timezone.utc).isoformat(),
             'groupId': a.group, 'groupName': kids[0]['groupName'] if kids else None, 'students': []}
    fetched = failed = 0
    for k in kids:
        tasks, page = [], 0
        while True:
            j = api_get('/course-results/', {'page': page, 'size': 100, 'studentId': k['studentId'], 'courseId': a.course})
            batch = (j.get('content') or []) if isinstance(j, dict) else (j or [])
            if not batch: break
            for r in batch:
                td = r.get('taskResultDto') or {}; t = td.get('task') or {}
                tasks.append({'taskId': t.get('id'), 'lessonId': r.get('lessonId'), 'unitId': r.get('unitId'),
                              'status': STATUS_MAP.get(td.get('status') or r.get('status'), 'in_progress'),
                              'code': None, 'answers': None, 'updatedAt': r.get('modified') or r.get('created')})
            page += 1
            if len(batch) < 100: break
        if a.with_code:
            for t in tasks:
                if t['status'] not in SUBMITTED: continue
                try:
                    headers = {'Authorization': 'Bearer ' + _token}
                    if _xsrf: headers['X-XSRF-TOKEN'] = _xsrf
                    st, resp = http_json('POST', API + '/groups/student/result/content', headers,
                                         {'studentId': k['studentId'], 'courseId': a.course, 'moduleId': lesson_module.get(t['lessonId']),
                                          'lessonId': t['lessonId'], 'unitId': t['unitId'], 'taskId': t['taskId'], 'groupId': a.group})
                    if st >= 400: raise RuntimeError(f'HTTP {st}')
                    (rawdir / f"{k['login']}-task{t['taskId']}.json").write_text(json.dumps(resp, ensure_ascii=False), encoding='utf-8')
                    t['code'], t['answers'] = normalize_answer(resp); fetched += 1
                except Exception as e:
                    failed += 1; print(f"WARN {k['login']} task{t['taskId']}: {e}", flush=True)
                time.sleep(0.15)
        safe_login = re.sub(r'[^a-z0-9._-]+', '-', str(k.get('login') or k.get('studentId') or 'student').strip().lower()).strip('-') or str(k.get('studentId') or 'student')
        doc = {'format': 'logika-offline-progress', 'schema': 1, 'courseId': a.course, 'exportedAt': index['generatedAt'], 'student': k, 'tasks': tasks}
        fname = f"students/{safe_login}.json"
        (out / fname).write_text(json.dumps(doc, ensure_ascii=False, indent=1), encoding='utf-8')
        done = sum(1 for t in tasks if t['status'] == 'done')
        index['students'].append({'studentId': k['studentId'], 'login': k['login'], 'fullName': k['fullName'], 'file': fname, 'tasksTotal': len(tasks), 'tasksDone': done})
        print(f"{k['login']}: {len(tasks)} done={done}", flush=True)
    (out / 'index.json').write_text(json.dumps(index, ensure_ascii=False, indent=1), encoding='utf-8')
    with zipfile.ZipFile(str(out) + '.zip', 'w', zipfile.ZIP_DEFLATED) as z:
        for p in sorted(out.rglob('*')):
            if p.is_file(): z.write(p, p.relative_to(out))
    print(f'PROGRESS OK students={len(index["students"])} codes={fetched} failed={failed} out={out}', flush=True)

def cmd_sync(a):
    global _MODE
    _MODE = 'student'; login()
    outp = Path(a.out)
    import types
    try:
        _course_meta = api_get(f'/courses/{a.course}')
        lesson_module = {les['id']: mod.get('id') for mod in (_course_meta.get('modules') or []) for les in (mod.get('lessons') or [])}
    except Exception:
        lesson_module = {}
    if not getattr(a, 'no_content', False):
        print('STEP:content:Оновлення уроків курсу', file=sys.stderr, flush=True)
        try:
            cmd_content(types.SimpleNamespace(course=a.course, out=str(outp / 'content')))
        except Exception as _ce:
            print(f'WARN content sync skipped: {_ce}', file=sys.stderr, flush=True)
    if not _student_id:
        raise RuntimeError(f'Не вдалося визначити studentId (ідентифікатор учня) для акаунта {_student_login or ""}')
    tasks, full_name, group_id = [], None, None
    _got = False
    _student_err = ''
    try:
        _me_groups = api_get('/groups/students/me')
        _list = _me_groups if isinstance(_me_groups, list) else []
        _mine = [g for g in _list if isinstance(g, dict) and ((g.get('groupCourse') or {}).get('key') == a.course)]
        _g = _mine[0] if _mine else (_list[0] if _list else None)
        group_id = _g.get('groupId') if isinstance(_g, dict) else None
        try:
            _me_st = api_get('/students/me')
            if isinstance(_me_st, dict): full_name = _me_st.get('fullName') or full_name
        except Exception:
            pass
        if group_id:
            _cab = api_get(f'/groups/{group_id}/student/{_student_id}/course/{a.course}/result/student-cabinet')
            _now = datetime.now(timezone.utc).isoformat()
            for _mr in ((_cab or {}).get('moduleResults') or []):
                for _lr in (_mr.get('lessonResults') or []):
                    for _ur in (_lr.get('unitResults') or []):
                        for _tr in (_ur.get('taskResults') or []):
                            if _tr.get('status') == 'BLOCKED': continue
                            _t = _tr.get('task') or {}
                            tasks.append({'taskId': _t.get('id'), 'lessonId': _lr.get('lessonId'), 'unitId': _ur.get('id') or _ur.get('unitId'),
                                          'status': STATUS_MAP.get(_tr.get('status') or 'IN_PROGRESS', 'in_progress'),
                                          'code': None, 'answers': None, 'updatedAt': _tr.get('taskCompletedAt') or _t.get('modified') or _t.get('created') or (_now if _tr.get('status') in ('PASSED', 'ON_REVIEW') else None), '_groupId': group_id})
            _got = len(tasks) > 0
            print(f'progress via student-cabinet endpoint: tasks={len(tasks)} group={group_id}', file=sys.stderr, flush=True)
            if not _got: raise RuntimeError('student-cabinet result empty')
    except Exception as _pe:
        _student_err = str(_pe)
        print(f'WARN student progress endpoint failed: {_pe}', file=sys.stderr, flush=True)
    if not _got:
        tasks, page = [], 0
        try:
            while True:
                j = api_get('/course-results/', {'page': page, 'size': 100, 'studentId': _student_id, 'courseId': a.course})
                batch = (j.get('content') or []) if isinstance(j, dict) else (j or [])
                if not batch: break
                for r in batch:
                    td = r.get('taskResultDto') or {}; t = td.get('task') or {}
                    full_name = full_name or r.get('studentFullName'); group_id = group_id if group_id is not None else r.get('groupId')
                    tasks.append({'taskId': t.get('id'), 'lessonId': r.get('lessonId'), 'unitId': r.get('unitId'),
                                  'status': STATUS_MAP.get(td.get('status') or r.get('status'), 'in_progress'),
                                  'code': None, 'answers': None, 'updatedAt': r.get('modified') or r.get('created'), '_groupId': r.get('groupId')})
                page += 1
                if len(batch) < 100: break
        except Exception as _le:
            raise RuntimeError(f'progress failed: student-endpoint=[{_student_err}] legacy=[{_le}]')
    print(f'STEP:progress:Отримано прогрес ({len(tasks)} задач)', file=sys.stderr, flush=True)
    fetched = failed = 0
    if not a.no_code:
        rawdir = outp / 'progress' / 'raw-answers'; rawdir.mkdir(parents=True, exist_ok=True)
        def _fetch_one(t):
            headers = {'Authorization': 'Bearer ' + _token}
            if _xsrf: headers['X-XSRF-TOKEN'] = _xsrf
            st, resp = http_json('POST', API + '/groups/student/result/content', headers,
                                 {'studentId': _student_id, 'courseId': a.course, 'moduleId': lesson_module.get(t['lessonId']),
                                  'lessonId': t['lessonId'], 'unitId': t['unitId'], 'taskId': t['taskId'], 'groupId': t.get('_groupId') or group_id}, timeout=30.0)
            if st >= 400: raise RuntimeError(f'HTTP {st}')
            (rawdir / f"task{t['taskId']}.json").write_text(json.dumps(resp, ensure_ascii=False), encoding='utf-8')
            t['code'], t['answers'] = normalize_answer(resp)
        _todo = [t for t in tasks if t['status'] in SUBMITTED]
        if _todo:
            from concurrent.futures import ThreadPoolExecutor, as_completed
            with ThreadPoolExecutor(max_workers=5) as _ex:
                _futs = {_ex.submit(_fetch_one, t): t for t in _todo}
                for _f in as_completed(_futs):
                    t = _futs[_f]
                    try:
                        _f.result(); fetched += 1
                    except Exception as e:
                        failed += 1; print(f"WARN task{t['taskId']}: {e}", flush=True)
    for t in tasks: t.pop('_groupId', None)
    login_name = _student_login or os.environ.get('LOGIKA_STUDENT_LOGIN') or str(_student_id)
    safe_login = re.sub(r'[^a-z0-9._-]+', '-', str(login_name).strip().lower()).strip('-') or str(_student_id)
    print('STEP:answers:Завантаження відповідей', file=sys.stderr, flush=True)
    student = {'studentId': _student_id, 'login': login_name, 'fullName': full_name, 'groupId': group_id}
    doc = {'format': 'logika-offline-progress', 'schema': 1, 'courseId': a.course, 'exportedAt': datetime.now(timezone.utc).isoformat(), 'student': student, 'tasks': tasks}
    sdir = outp / 'progress' / 'students'; sdir.mkdir(parents=True, exist_ok=True)
    (sdir / f'{safe_login}.json').write_text(json.dumps(doc, ensure_ascii=False, indent=1), encoding='utf-8')
    index = {'format': 'logika-offline-progress-pack', 'schema': 1, 'courseId': a.course, 'generatedAt': doc['exportedAt'],
             'groupId': group_id, 'students': [{'studentId': _student_id, 'login': login_name, 'fullName': full_name, 'file': f'students/{safe_login}.json', 'tasksTotal': len(tasks), 'tasksDone': sum(1 for t in tasks if t['status'] == 'done')}]}
    (outp / 'progress' / 'index.json').write_text(json.dumps(index, ensure_ascii=False, indent=1), encoding='utf-8')
    print(f'SYNC OK studentId={_student_id} tasks={len(tasks)} codes={fetched} failed={failed} out={outp}', flush=True)
if __name__ == '__main__':
    ap = argparse.ArgumentParser(); sub = ap.add_subparsers(dest='cmd', required=True)
    p = sub.add_parser('progress'); p.add_argument('--group', type=int, required=True); p.add_argument('--course', type=int, default=1508); p.add_argument('--out', required=True); p.add_argument('--with-code', action='store_true'); p.set_defaults(f=cmd_progress)
    c = sub.add_parser('content'); c.add_argument('--course', type=int, default=1508); c.add_argument('--out', required=True); c.set_defaults(f=cmd_content)
    s = sub.add_parser('sync'); s.add_argument('--course', type=int, default=1508); s.add_argument('--out', required=True); s.add_argument('--no-code', action='store_true'); s.add_argument('--no-content', action='store_true'); s.set_defaults(f=cmd_sync)
    args = ap.parse_args(); args.f(args)