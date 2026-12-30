import json, math, os, re, stat, subprocess, sys, zlib
from datetime import datetime, timedelta, timezone

MOVES = ['design', 'plan', 'ask', 'approve', 'bug', 'pushback', 'status', 'delegate', 'decide', 'verify', 'ship', 'tidy', 'handson', 'investigate', 'options', 'rule']
KINDS = ['found', 'decided', 'built', 'fixed', 'dropped', 'open']
MOODS = ['delighted', 'angry', 'impatient', 'confused', 'worried', 'doubtful', 'sorry']
NOTES = ['new', 'better', 'fixed']
DAY = re.compile(r'^\d{4}-\d{2}-\d{2}$')
AT = re.compile(r'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$')

class Bad(Exception): pass

def no(where, why): raise Bad('%s: %s' % (where, why))
def show(v): return 'missing' if v is None else json.dumps(v, ensure_ascii=False)

SHORT = 100
LINE = 672
STDIN_MAX = 339920
WORDS = (13, 21)
NO_SPACES = re.compile(r'[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u9fff]')
GAP = 25
MOST = {'projects': 16, 'releases': 68, 'notes': 216, 'ripples': 808, 'langs': 16, 'soft': 20}
CONTROL = re.compile(r'''[\u0000-\u0008\u000b-\u001f\u007f]''')
EMAIL = re.compile(r'''[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}''')
LINK = re.compile(r'''\bhttps?://([A-Za-z0-9.-]+)(:\d+)?[^\s"'<>)]*''', re.A)
PRIVATE = [
    ('a file path', re.compile(r'''(?:~|/)(?:[^\s"'<>:,()]+/)+[^\s"'<>:,()]*''')),
    ('a key', re.compile(r'''\b(jl|sk|pk|ghp|gho|xox[abp])_[A-Za-z0-9_-]{8,}''', re.A)),
    ('a key', re.compile(r'''\b[A-Fa-f0-9]{32,}\b''', re.A)),
    ('a key', re.compile(r'''\b[A-Za-z0-9+/_-]{40,}={0,2}''', re.A)),
]

def text(v, w, mx=SHORT):
    if not isinstance(v, str) or not v.strip(): no(w, 'needs text, got %s' % show(v))
    n = len(v.strip())
    if n > mx: no(w, 'needs at most %d characters, got %d' % (mx, n))
    return v.strip()

def words(v, w, mx=LINE):
    t = text(v, w, mx)
    s = CONTROL.sub('', t)
    u = LINK.sub('<url>', s)
    has = 'an email address' if EMAIL.search(s) else next((k for k, x in PRIVATE if x.search(u)), None)
    if has: no(w, 'has %s: say it in plain words' % has)
    return t

def sentence(v, w):
    t = words(v, w)
    n = len(re.findall(r'[^ \t\r\n\u00a0\u2009\u202f]+', t))
    if not NO_SPACES.search(t) and not WORDS[0] <= n <= WORDS[1]: no(w, 'needs one sentence of 15 to 18 words, got %d' % n)
    return t

def one(v, xs, w): return v if isinstance(v, str) and v in xs else no(w, '%s is not one of %s' % (show(v), ', '.join(xs)))
def day(v, w): return v if isinstance(v, str) and DAY.match(v) else no(w, 'needs YYYY-MM-DD, got %s' % show(v))
def at(v, w): return v if isinstance(v, str) and AT.match(v) else no(w, 'needs YYYY-MM-DDTHH:MM, got %s' % show(v))
def lst(v, w, mx=float('inf')):
    if not isinstance(v, list): no(w, 'needs a list, got %s' % show(v))
    return v if len(v) <= mx else no(w, 'needs at most %d, got %d' % (mx, len(v)))
def obj(v, w): return v if isinstance(v, dict) else no(w, 'needs an object, got %s' % show(v))

def whole(v, w): return v if isinstance(v, int) and not isinstance(v, bool) and v >= 0 else no(w, 'needs a whole number from 0, got %s' % show(v))

ICONS = ['png', 'svg', 'jpg', 'jpeg', 'webp']
ICON_MAX = 1024 * 1024
SITE = re.compile(r'^https?://[^\s/]+\.[^\s]+$')
OWNER = re.compile(r'^[A-Za-z0-9][A-Za-z0-9-]{0,38}$')
REPO = re.compile(r'^[\w.-]{1,100}$')

SHOTS = ['png', 'jpg', 'jpeg', 'webp', 'gif']
SHOT_MAX = 5 * 1024 * 1024
SHOT_N = 3
SVG = re.compile(r'''^\s*(?:<\?xml[^>]*>\s*)?(?:<!--(?:(?!-->)[\s\S])*-->\s*)*(?:<!DOCTYPE[^>[]*>\s*)?(?:<!--(?:(?!-->)[\s\S])*-->\s*)*<svg[\s>/]''', re.I)
UNSAFE = [re.compile(x, re.I) for x in (
    r'''<(?:[^\s<>/:]+:)?(?:script|foreignObject|iframe|embed|object)''',
    r'''[\s"'/]on[a-z]+\s*=''',
    r'''attributeName\s*=\s*["']\s*(?:[^\s"':]+:)?(?:href|on)''',
    r'''href\s*=(?!\s*["']\s*(?:#|data:))''',
    r'''url\((?!\s*(?:["']|&quot;|&apos;|&#3[49];)?\s*(?:#|data:))''',
    r'''@import|<!ENTITY''',
    r'''<\?xml[^>]*encoding\s*=\s*["'](?!utf-8["'])''',
)]

def type_of(b):
    if b.startswith(b'\x89PNG\r\n\x1a\n'): return 'png'
    if b.startswith(b'\xff\xd8\xff'): return 'jpg'
    if b[:6] in (b'GIF87a', b'GIF89a'): return 'gif'
    if b[:4] == b'RIFF' and b[8:12] == b'WEBP': return 'webp'
    try: return 'svg' if SVG.match(b.decode('utf-8-sig')) else None
    except UnicodeDecodeError: return None

def size_of(b, kind):
    be = lambda i, n: int.from_bytes(b[i:i + n], 'big')
    le = lambda i, n: int.from_bytes(b[i:i + n], 'little')
    if kind == 'png' and len(b) >= 24: return [be(16, 4), be(20, 4)]
    if kind == 'gif' and len(b) >= 10: return [le(6, 2), le(8, 2)]
    if kind == 'webp' and len(b) >= 30:
        if b[12:16] == b'VP8X': return [le(24, 3) + 1, le(27, 3) + 1]
        if b[12:16] == b'VP8 ': return [le(26, 2) & 16383, le(28, 2) & 16383]
        if b[12:16] == b'VP8L':
            v = le(21, 4)
            return [(v & 16383) + 1, ((v >> 14) & 16383) + 1]
    if kind == 'jpg':
        i = 2
        while i + 9 <= len(b) and b[i] == 255:
            m = b[i + 1]
            if m == 255:
                i += 1
                continue
            if 192 <= m <= 207 and m not in (196, 200, 204): return [be(i + 7, 2), be(i + 5, 2)]
            i += 2 + be(i + 2, 2)
    if kind == 'svg':
        m = re.search(r'<svg[^>]*>', b.decode('utf-8'), re.I)
        tag = m.group(0) if m else ''
        def side(k):
            x = re.search(r'''[ \t\r\n]%s[ \t\r\n]*=[ \t\r\n]*["'][ \t\r\n]*([0-9]+(?:[.][0-9]+)?)(?:px)?[ \t\r\n]*["']''' % k, tag, re.I)
            return float(x.group(1)) if x else 0
        if side('width') and side('height'): return [side('width'), side('height')]
        x = re.search(r'''viewBox[ \t\r\n]*=[ \t\r\n]*["'][ \t\r\n]*[-0-9.]+[ \t\r\n,]+[-0-9.]+[ \t\r\n,]+([0-9]+(?:[.][0-9]+)?)[ \t\r\n,]+([0-9]+(?:[.][0-9]+)?)''', tag, re.I)
        if x: return [float(x.group(1)), float(x.group(2))]
    return None

def frames(b, kind):
    if kind == 'png':
        i = 8
        while i + 12 <= len(b):
            if b[i + 4:i + 8] == b'acTL': return int.from_bytes(b[i + 8:i + 12], 'big') or 1
            if b[i + 4:i + 8] == b'IDAT': break
            i += 12 + int.from_bytes(b[i:i + 4], 'big')
        return 1
    if kind == 'webp':
        i, n = 12, 0
        while i + 8 <= len(b):
            s = int.from_bytes(b[i + 4:i + 8], 'little')
            if b[i:i + 4] == b'ANMF': n += 1
            i += 8 + s + (s & 1)
        return n or 1
    if kind != 'gif' or len(b) < 13: return 1
    table = lambda k: 3 << ((b[k] & 7) + 1) if k < len(b) and b[k] & 128 else 0
    def blocks(i):
        while i < len(b) and b[i]: i += b[i] + 1
        return i + 1
    i, n = 13 + table(10), 0
    while i < len(b):
        if b[i] == 0x2c:
            n += 1
            i = blocks(i + 11 + table(i + 9))
        elif b[i] == 0x21: i = blocks(i + 2)
        else: break
    return n or 1

def square(s): return GAP * abs(s[0] - s[1]) <= max(s)
def rounded(n): return int(math.floor(n + 0.5))

def read_once(f, v, w, mx):
    try: st = os.lstat(f)
    except OSError: no(w, 'no file at %s' % show(v))
    if stat.S_ISLNK(st.st_mode): no(w, 'needs the file itself, not a link, got %s' % show(v))
    if not stat.S_ISREG(st.st_mode): no(w, 'no file at %s' % show(v))
    try: fd = os.open(f, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    except OSError: no(w, "can't read %s" % show(v))
    with os.fdopen(fd, 'rb') as h:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode): no(w, 'no file at %s' % show(v))
        if st.st_size > mx: no(w, 'needs a file of at most %d bytes, got %d' % (mx, st.st_size))
        return h.read(st.st_size)

def image(v, w, kinds=ICONS, mx=ICON_MAX):
    if not isinstance(v, str) or not v.strip(): no(w, 'needs the path of an image file, got %s' % show(v))
    body = read_once(os.path.abspath(v.strip()), v, w, mx)
    kind = type_of(body)
    if kind not in kinds: no(w, 'needs a %s file, got %s' % (', '.join(kinds), show(v)))
    if kind == 'svg' and any(x.search(body.decode('utf-8')) for x in UNSAFE): no(w, 'needs an svg without scripts or outside links, got %s' % show(v))
    return {'type': kind, 'body': body}

def icon(v, w):
    img = image(v, w)
    s = size_of(img['body'], img['type'])
    if s and not square(s): no(w, 'needs a square image, got %d×%d' % (rounded(s[0]), rounded(s[1])))
    return img

SIPS = '/usr/bin/sips'
ICON_SIDE = 128
SHOT_SIDE = 1280
QUALITY = '80'
PIXELS = 1 << 26
SIPS_S = 10
TURN = {2: ['-f', 'horizontal'], 3: ['-r', '180'], 4: ['-f', 'vertical'], 5: ['-f', 'horizontal', '-r', '90'], 6: ['-r', '90'], 7: ['-r', '90', '-f', 'horizontal'], 8: ['-r', '270']}
PNG_KEEP = (b'IHDR', b'PLTE', b'tRNS', b'sRGB', b'gAMA', b'cHRM', b'iCCP', b'IDAT')

def orientation(b):
    i = b.find(b'Exif\0\0') + 6
    if i == 5: i = b.find(b'eXIf') + 4
    if i == 3 or i + 10 > len(b): return 1
    order = 'big' if b[i:i + 2] == b'MM' else 'little'
    two = lambda k: int.from_bytes(b[k:k + 2], order) if k + 2 <= len(b) else 0
    start = i + int.from_bytes(b[i + 4:i + 8], order)
    for k in range(two(start)):
        if two(start + 2 + k * 12) == 0x0112: return two(start + 10 + k * 12)
    return 1

def strip(b):
    kind = type_of(b)
    if kind == 'png':
        out, i = [b[:8]], 8
        while i + 12 <= len(b):
            k, end = b[i + 4:i + 8], i + 12 + int.from_bytes(b[i:i + 4], 'big')
            if end > len(b): return None
            if k == b'IEND': return b''.join(out + [b[i:end]])
            if k in PNG_KEEP: out.append(b[i:end])
            i = end
    if kind == 'jpg':
        out, i = [b[:2]], 2
        while i + 4 <= len(b) and b[i] == 255:
            m, end = b[i + 1], i + 2 + int.from_bytes(b[i + 2:i + 4], 'big')
            if m == 0xda: return b''.join(out + [b[i:]])
            if not ((0xe1 <= m <= 0xef and m not in (0xe2, 0xee)) or m == 0xfe or (m == 0xe2 and b[i + 4:i + 16] != b'ICC_PROFILE\0')): out.append(b[i:end])
            i = end
    return None

def see_through(b):
    if b[24] != 8 or b[25] not in (6, 4): return b[25] == 3 and b'tRNS' in b
    data, bpp, i = [], 4 if b[25] == 6 else 2, 8
    row = int.from_bytes(b[16:20], 'big') * bpp
    while i + 12 <= len(b):
        n = int.from_bytes(b[i:i + 4], 'big')
        if b[i + 4:i + 8] == b'IDAT': data.append(b[i + 8:i + 8 + n])
        i += 12 + n
    raw = zlib.decompress(b''.join(data))
    f, a = raw[0], 0
    for k in range(bpp, row + 1, bpp):
        a = (raw[k] + (a if f in (1, 4) else a >> 1 if f == 3 else 0)) & 255
        if a < 255: return True
    return False

def sips(args, tmp):
    try:
        if os.path.lexists(tmp): os.remove(tmp)
        subprocess.run([SIPS] + args, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=SIPS_S, check=True)
        with open(tmp, 'rb') as h: return h.read()
    except (OSError, subprocess.SubprocessError): return None

def smaller(f, img, size, small, tmp):
    kind = img['type']
    if not size or not (size[0] >= 1 and size[1] >= 1) or size[0] * size[1] > PIXELS: return None
    side = ICON_SIDE if small else SHOT_SIDE
    fit = ['-Z', str(side)] if kind == 'svg' or max(size) > side else []
    turn, best = None, None
    for k in ['png'] if small else ['jpeg'] if kind == 'jpg' else ['png', 'jpeg']:
        args = lambda: ['-s', 'format', k] + (['-s', 'formatOptions', QUALITY] if k == 'jpeg' else []) + (turn or []) + fit + [f, '--out', tmp]
        made = sips(args(), tmp)
        if made and turn is None:
            turn = TURN.get(orientation(made), [])
            if turn: made = sips(args(), tmp)
        made = strip(made) if made else None
        if not made: return best
        if best is None or len(made) < len(best): best = made
        if k == 'png' and see_through(made): break
    own = strip(img['body']) if not small and not fit and not turn and frames(img['body'], kind) == 1 else None
    return own if own and len(own) <= len(best) else best

def variant(folder, name, img, small):
    if not os.path.exists(SIPS): return None
    folder = os.path.abspath(folder)
    tmp = os.path.join(folder, '%s.%d.tmp' % (name, os.getpid()))
    try:
        size = size_of(img['body'], img['type'])
        made = smaller(os.path.join(folder, name), img, size, small, tmp)
        wh = size_of(made, type_of(made)) if made else None
        if not wh: return None
        src = '%s-v%d.%s' % (os.path.splitext(name)[0], ICON_SIDE if small else SHOT_SIDE, type_of(made))
        with open(tmp, 'wb') as h: h.write(made)
        os.chmod(tmp, 0o600)
        os.rename(tmp, os.path.join(folder, src))
        return {'src': src, 'w': wh[0], 'h': wh[1], 'bytes': len(made), 'from': {'w': rounded(size[0]), 'h': rounded(size[1]), 'bytes': len(img['body']), 'frames': frames(img['body'], img['type'])}}
    except Exception: return None
    finally:
        if os.path.lexists(tmp): os.remove(tmp)

def about(a, w):
    obj(a, w)
    out = {}
    has = lambda k: a.get(k) is not None
    if has('what'): out['what'] = words(a['what'], w + '.what')
    if has('site'): out['site'] = text(a['site'], w + '.site', LINE) if isinstance(a['site'], str) and SITE.match(a['site'].strip()) else no(w + '.site', 'needs a web address starting with https://, got %s' % show(a['site']))
    if has('licence'): out['licence'] = words(a['licence'], w + '.licence', SHORT)
    if has('langs'):
        out['langs'] = []
        for k, l in enumerate(lst(a['langs'], w + '.langs', MOST['langs'])):
            u = '%s.langs[%d]' % (w, k)
            obj(l, u)
            pc = l.get('percent')
            if isinstance(pc, bool) or not isinstance(pc, (int, float)) or not 0 <= pc <= 100: no(u + '.percent', 'needs a number from 0 to 100, got %s' % show(pc))
            out['langs'].append({'name': words(l.get('name'), u + '.name', SHORT), 'percent': pc})
        total = 0
        for l in out['langs']: total += l['percent']
        if total > 100 + len(out['langs']) / 2: no(w + '.langs', 'needs percents that add up to 100, got %d' % rounded(total))
    if has('soft'): out['soft'] = [words(x, '%s.soft[%d]' % (w, k), SHORT) for k, x in enumerate(lst(a['soft'], w + '.soft', MOST['soft']))]
    if has('github'):
        u = w + '.github'
        g = obj(a['github'], u)
        gh = {'owner': g['owner'] if isinstance(g.get('owner'), str) and OWNER.match(g['owner']) else no(u + '.owner', 'needs a GitHub user or organisation name, got %s' % show(g.get('owner'))),
              'repo': g['repo'] if isinstance(g.get('repo'), str) and REPO.match(g['repo']) else no(u + '.repo', 'needs a GitHub repository name, got %s' % show(g.get('repo')))}
        for k in ['stars', 'downloads', 'releases']:
            if g.get(k) is not None: gh[k] = whole(g[k], '%s.%s' % (u, k))
        if g.get('private') is not None: gh['private'] = g['private'] if isinstance(g['private'], bool) else no(u + '.private', 'needs true or false, got %s' % show(g['private']))
        out['github'] = gh
    if has('commits'): out['commits'] = whole(a['commits'], w + '.commits')
    if has('icon'): out['icon'] = icon(a['icon'], w + '.icon')
    if has('shots'):
        l = lst(a['shots'], w + '.shots')
        if len(l) > SHOT_N: no(w + '.shots', 'needs at most %d images, got %d' % (SHOT_N, len(l)))
        if l: out['shots'] = [image(x, '%s.shots[%d]' % (w, k), SHOTS, SHOT_MAX) for k, x in enumerate(l)]
    return out

def note(n, u):
    obj(n, u)
    return {'kind': one(n.get('kind'), NOTES, u + '.kind'), 'text': words(n.get('text'), u + '.text')}

def ripple(n, u):
    obj(n, u)
    rounds = n.get('rounds', 1)
    if rounds is None: rounds = 1
    if isinstance(rounds, bool) or not isinstance(rounds, int) or rounds < 1: no(u + '.rounds', 'needs a whole number from 1, got %s' % show(n.get('rounds')))
    start = at(n.get('at'), u + '.at')
    until = None if n.get('until') is None else at(n['until'], u + '.until')
    if until and until[:16] < start[:16]: no(u + '.until', 'needs a time from %s on, got %s' % (start, show(until)))
    return {'at': start, 'until': until, 'rounds': rounds,
            'move': one(n.get('move'), MOVES, u + '.move'), 'kind': one(n.get('kind'), KINDS, u + '.kind'),
            'mood': None if n.get('mood') is None else one(n['mood'], MOODS, u + '.mood'), 'text': sentence(n.get('text'), u + '.text')}

def release(x, v):
    obj(x, v)
    tag = None if x.get('tag') is None else text(x['tag'], v + '.tag')
    date = day(x.get('date'), v + '.date') if tag is not None or x.get('date') is not None else None
    notes = x.get('notes'); notes = [] if notes is None else notes
    rips = x.get('ripples'); rips = [] if rips is None else rips
    return {'tag': tag, 'date': date,
            'notes': [note(n, '%s.notes[%d]' % (v, k)) for k, n in enumerate(lst(notes, v + '.notes'))],
            'ripples': [ripple(n, '%s.ripples[%d]' % (v, k)) for k, n in enumerate(lst(rips, v + '.ripples'))]}

def check(data):
    obj(data, 'report')
    r = obj(data.get('range'), 'range')
    out = {'range': {'from': day(r.get('from'), 'range.from'), 'to': day(r.get('to'), 'range.to')}, 'projects': []}
    g = out['range']
    if g['to'] < g['from']: no('range.to', 'needs a day from %s on, got %s' % (g['from'], show(g['to'])))
    if r.get('until') is not None:
        g['until'] = at(r['until'], 'range.until')
        if not g['from'] <= g['until'][:10] <= g['to']: no('range.until', 'needs a time from %s to %s, got %s' % (g['from'], g['to'], show(g['until'])))
    for i, p in enumerate(lst(data.get('projects'), 'projects', MOST['projects'])):
        w = 'projects[%d]' % i
        obj(p, w)
        a = None if p.get('about') is None else about(p['about'], w + '.about')
        name = words(p.get('name'), w + '.name', SHORT)
        item = {'name': name}
        if a: item['about'] = a
        item['releases'] = [release(x, '%s.releases[%d]' % (w, j)) for j, x in enumerate(lst(p.get('releases'), w + '.releases', MOST['releases']))]
        out['projects'].append(item)
    for k in ['notes', 'ripples']:
        n = sum(len(x[k]) for p in out['projects'] for x in p['releases'])
        if n > MOST[k]: no(k, 'needs at most %d in one report, got %d' % (MOST[k], n))
    return out

def project_key(n):
    return re.sub(r'[\s_-]+', ' ', n.strip().lower())

SAVED = re.compile(r'^[0-9]{8}T[0-9]{6}Z(-[0-9]+)?\.json$')

def saved(d):
    folder = os.path.join(d, 'reports')
    try: names = sorted(f for f in os.listdir(folder) if f.endswith('.json'))
    except OSError: names = []
    out = []
    for f in names:
        try:
            with open(os.path.join(folder, f), encoding='utf-8') as h: r = json.load(h)
            if isinstance(r, dict): out.append((f, r))
        except Exception: pass
    return out

def each(v): return [x for x in v if isinstance(x, dict)] if isinstance(v, list) else []

def fresh(d, report):
    had = {}
    for _, r in saved(d):
        for p in each(r.get('projects')):
            if not isinstance(p.get('name'), str): continue
            old = had.setdefault(project_key(p['name']), set())
            for x in each(p.get('releases')):
                for y in each(x.get('ripples')):
                    if isinstance(y.get('at'), str): old.add(y['at'][:16])
    dropped, projects = 0, []
    for p in report['projects']:
        old, rels = had.get(project_key(p['name']), set()), []
        for x in p['releases']:
            rips = [y for y in x['ripples'] if y['at'][:16] not in old]
            gone = len(x['ripples']) - len(rips)
            dropped += gone
            if not gone or rips or x['notes']: rels.append(dict(x, ripples=rips))
        projects.append(dict(p, releases=rels))
    return dict(report, projects=projects), dropped

def tags(d):
    by = {}
    for _, r in saved(d):
        for p in each(r.get('projects')):
            if not isinstance(p.get('name'), str): continue
            q = by.setdefault(project_key(p['name']), (p['name'], []))
            for x in each(p.get('releases')):
                if isinstance(x.get('tag'), str) and each(x.get('notes')) and x['tag'] not in q[1]: q[1].append(x['tag'])
    return ''.join('%s: %s\n' % (n, ', '.join(t) or 'none') for n, t in by.values())

def cap(s): return 'Hands-on' if s == 'handson' else s[0].upper() + s[1:]
def clock(s): return s[:16].replace('T', ' ')
def printed(report):
    out = []
    for p in report['projects']:
        out.append(p['name'])
        for x in p['releases']:
            out.append('  %s · %s' % ('Next' if x['tag'] is None else x['tag'], 'not released' if x['date'] is None else x['date']))
            if x['notes']: out += ['    Release notes'] + ['      %s · %s' % (cap(n['kind']), n['text']) for n in x['notes']]
            if x['ripples']: out.append('    Ripples')
            for y in x['ripples']:
                end = '' if not y['until'] else '–' + (y['until'][11:16] if y['until'][:10] == y['at'][:10] else clock(y['until']))
                out.append('      %s%s · %s · %s%s · %s%s' % (clock(y['at']), end, cap(y['move']), cap(y['kind']), ' · ' + cap(y['mood']) if y['mood'] else '', y['text'], ' · %d rounds' % y['rounds'] if y['rounds'] > 1 else ''))
    return '\n'.join(out) + '\n\n' if out else ''

def save(d, report):
    folder = os.path.join(d, 'reports')
    os.makedirs(folder, mode=0o700, exist_ok=True)
    os.chmod(folder, 0o700)
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    i = 1
    while True:
        f = os.path.join(folder, stamp + ('-%d' % i if i > 1 else '') + '.json')
        try: fd = os.open(f, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        except FileExistsError: i += 1; continue
        break
    known = {}
    for g in sorted(x for x in os.listdir(folder) if re.match(r'^\d{8}T\d{6}Z(-\d+)?\.json$', x)):
        try:
            with open(os.path.join(folder, g), encoding='utf-8') as h:
                for q in json.load(h).get('projects') or []:
                    if isinstance(q, dict) and isinstance(q.get('name'), str): known.setdefault(project_key(q['name']), q['name'])
        except Exception: pass
    projects = []
    for k, p in enumerate(report['projects']):
        p = dict(p, name=known.get(project_key(p['name']), p['name']))
        def keep(src, tail):
            name = '%s-%d%s.%s' % (os.path.basename(f)[:-5], k + 1, tail, src['type'])
            with os.fdopen(os.open(os.path.join(folder, name), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), 'wb') as h: h.write(src['body'])
            os.chmod(os.path.join(folder, name), 0o600)
            return name
        a = p.get('about', {})
        pic, shots = a.get('icon'), a.get('shots') or []
        if pic: a = dict(a, icon=keep(pic, ''))
        if shots: a = dict(a, shots=[keep(s, '-s%d' % (j + 1)) for j, s in enumerate(shots)])
        small = variant(folder, a['icon'], pic, True) if pic else None
        views = [variant(folder, a['shots'][j], s, False) for j, s in enumerate(shots)]
        if small: a = dict(a, iconSmall=small)
        if any(views): a = dict(a, shotsMeta=views)
        if a: p = dict(p, about=a)
        projects.append(p)
    body = (json.dumps(dict(report, projects=projects), indent=2, ensure_ascii=False) + '\n').encode('utf-8')
    with os.fdopen(fd, 'wb') as h: h.write(body)
    return f

def last(d):
    best = ''
    for f, r in saved(d):
        g = r.get('range') if isinstance(r.get('range'), dict) else {}
        to, until = g.get('to'), g.get('until')
        if not isinstance(to, str) or not DAY.match(to): continue
        end = to
        if SAVED.match(f):
            try: read = until if isinstance(until, str) and AT.match(until) else (datetime.strptime(to, '%Y-%m-%d') + timedelta(days=1)).strftime('%Y-%m-%dT%H:%M:%S')
            except ValueError: continue
            end = min(read, datetime.strptime(f[:16], '%Y%m%dT%H%M%SZ').replace(tzinfo=timezone.utc).astimezone().strftime('%Y-%m-%dT%H:%M:%S'))
        best = max(best, end)
    return best

def plural(n, a, b): return '%d %s' % (n, a if n == 1 else b)

def main(a):
    cmd, d = (a + ['', ''])[:2]
    port = a[2] if len(a) > 2 and a[2] else '4601'
    if cmd == 'last':
        to = last(d)
        if to: print(to)
        return 0
    if cmd == 'tags':
        sys.stdout.buffer.write(tags(d).encode('utf-8')); return 0
    if cmd != 'submit':
        sys.stderr.write('usage: report submit|last|tags <dir> [port]\n'); return 2
    raw = sys.stdin.buffer.read(STDIN_MAX + 1)
    if len(raw) > STDIN_MAX:
        sys.stderr.write('puddle: report: needs at most %d bytes\n' % STDIN_MAX); return 1
    try: data = json.loads(raw.decode('utf-8'))
    except Exception as e:
        sys.stderr.write("puddle: the report isn't valid JSON (%s)\n" % e); return 1
    try: report = check(data)
    except Bad as e:
        sys.stderr.write('puddle: %s\n' % e); return 1
    report, dropped = fresh(d, report)
    f = save(d, report)
    rel = [r for p in report['projects'] for r in p['releases']]
    line = '%sSaved %s · %s · %s · %s%s · review: http://127.0.0.1:%s/report\n' % (printed(report), f, plural(len(report['projects']), 'project', 'projects'),
          plural(sum(len(r['notes']) for r in rel), 'release note', 'release notes'), plural(sum(len(r['ripples']) for r in rel), 'ripple', 'ripples'), ' · %d already saved, left out' % dropped if dropped else '', port)
    sys.stdout.buffer.write(line.encode('utf-8'))
    return 0

sys.exit(main(sys.argv[1:]))
