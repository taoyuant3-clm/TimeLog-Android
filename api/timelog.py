#!/usr/bin/env python3
"""時記曆 API 工具：在雲端倉庫新增、查詢、修改、刪除行程，手機和網頁會自動同步。

只用 Python 標準函式庫。登入方式二選一：
  1. 環境變數 TIMELOG_TOKEN（GitHub 密鑰，對 timelog-data 有 Contents 讀寫權限）
  2. 沒有設定時改用 git，沿用這台電腦／這個環境已有的 GitHub 權限
時間一律用 TIMELOG_TZ（預設 Asia/Taipei）的當地時間。詳見 README.md。
"""
import argparse, base64, calendar, datetime as dt, hashlib, json, os, random, re, subprocess, sys, tempfile, time, urllib.error, urllib.request, uuid
from zoneinfo import ZoneInfo

REPO = os.environ.get('TIMELOG_REPO', 'taoyuant3-clm/timelog-data')
API = os.environ.get('TIMELOG_API', 'https://api.github.com')
_tz = os.environ.get('TIMELOG_TZ', 'Asia/Taipei')
try:
    TZ = ZoneInfo(_tz)
except Exception:  # Windows 沒有內建時區資料
    if _tz not in ('Asia/Taipei', 'Asia/Hong_Kong'):
        sys.exit('錯誤：這台電腦沒有時區資料，請先執行 pip install tzdata')
    TZ = dt.timezone(dt.timedelta(hours=8))
for _f in (sys.stdin, sys.stdout, sys.stderr):
    if hasattr(_f, 'reconfigure'):
        _f.reconfigure(encoding='utf-8')
NO_REM = -2147483648
REPEAT = {'none': 0, 'daily': 1, 'weekly': 2, 'monthly': 3, 'yearly': 4, 'biweekly': 5, 'weekdays': 6}
RNAME = {v: k for k, v in REPEAT.items()}
DEFAULT_LABELS = ['重要', '工作', '會議', '私人', '家庭', '健康', '出差', '地盤', '旅行', '生日', '財務', '其他']


class Err(Exception):
    pass


class Stale(Exception):
    pass


# ---------- 倉庫 ----------
class Rest:
    """用密鑰直接呼叫 GitHub REST API"""

    def __init__(self, token):
        self.t = token

    def call(self, method, path, body=None, raw=False):
        h = {'Authorization': 'Bearer ' + self.t, 'Accept': 'application/vnd.github.raw+json' if raw else 'application/vnd.github+json', 'User-Agent': 'timelog-api'}
        r = urllib.request.Request(API + path, method=method, headers=h, data=None if body is None else json.dumps(body).encode())
        with urllib.request.urlopen(r, timeout=60) as f:
            return f.read()

    def load(self):
        try:
            b = self.call('GET', f'/repos/{REPO}/contents/data.json?t={time.time_ns()}', raw=True)
        except urllib.error.HTTPError as e:
            if e.code == 404:
                self.sha = None
                try:
                    self.call('GET', f'/repos/{REPO}')
                except urllib.error.HTTPError:
                    raise Err(f'找不到倉庫 {REPO}，或密鑰沒有權限')
                return None
            raise Err({401: '密鑰無效或已過期', 403: 'GitHub 拒絕存取（密鑰權限不足或次數受限）'}.get(e.code, f'GitHub 回應 {e.code}'))
        self.sha = hashlib.sha1(b'blob %d\0' % len(b) + b).hexdigest()
        return b

    def save(self, b, msg):
        body = {'message': msg, 'content': base64.b64encode(b).decode()}
        if self.sha:
            body['sha'] = self.sha
        try:
            self.call('PUT', f'/repos/{REPO}/contents/data.json', body)
        except urllib.error.HTTPError as e:
            if e.code in (409, 422):
                raise Stale()
            raise Err({401: '密鑰無效或已過期', 403: '密鑰沒有寫入權限（Contents 要選 Read and write）', 404: '密鑰沒有寫入權限（Contents 要選 Read and write）'}.get(e.code, f'GitHub 回應 {e.code}'))


class Git:
    """用 git clone／push，沿用環境已有的權限"""

    def __init__(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.d = self.tmp.name + '/r'
        self.url = os.environ.get('TIMELOG_GIT', f'https://github.com/{REPO}.git')
        self.cloned = False

    def git(self, *a, check=True):
        r = subprocess.run(['git', '-C', self.d, *a], capture_output=True, text=True)
        if check and r.returncode:
            raise Err('git ' + a[0] + ' 失敗：' + r.stderr.strip()[-300:])
        return r

    def load(self):
        if not self.cloned:
            env = dict(os.environ, GIT_TERMINAL_PROMPT='0')
            r = subprocess.run(['git', 'clone', '-q', '--depth', '1', '--filter=blob:none', '--no-checkout', self.url, self.d], capture_output=True, text=True, env=env)
            if r.returncode:
                raise Err(f'不能讀取 {REPO}：' + r.stderr.strip()[-300:])
            self.cloned = True
        else:
            self.git('fetch', '-q', '--depth', '1', 'origin')
            self.git('reset', '-q', '--soft', 'FETCH_HEAD')
        self.git('sparse-checkout', 'set', '--no-cone', '/data.json', check=False)
        if self.git('rev-parse', 'HEAD', check=False).returncode:
            return None
        self.git('read-tree', 'HEAD')
        r = subprocess.run(['git', '-C', self.d, 'show', 'HEAD:data.json'], capture_output=True)
        return r.stdout if r.returncode == 0 else None

    def save(self, b, msg):
        with open(self.d + '/data.json', 'wb') as f:
            f.write(b)
        self.git('add', '--sparse', 'data.json')
        self.git('-c', 'user.name=timelog-api', '-c', 'user.email=timelog-api@users.noreply.github.com', 'commit', '-q', '-m', msg)
        r = self.git('push', '-q', 'origin', 'HEAD', check=False)
        if r.returncode:
            if any(w in r.stderr for w in ('rejected', 'fetch first', 'non-fast-forward', 'cannot lock ref')):
                raise Stale()
            raise Err('git push 失敗：' + r.stderr.strip()[-300:])


def store():
    t = os.environ.get('TIMELOG_TOKEN')
    return Rest(t) if t else Git()


def parse(b):
    d = json.loads(b) if b and b.strip() else {}
    if d.get('version', 3) > 3:
        raise Err('雲端資料版本較新，請更新這個工具')
    d.setdefault('labels', DEFAULT_LABELS)
    d.setdefault('labelsUpdated', 0)
    d.setdefault('events', [])
    d.setdefault('deleted', [])
    return d


def dump(d):
    j = lambda x: json.dumps(x, ensure_ascii=False, separators=(',', ':'))
    return ('{"app":"timelog","version":3,\n"labels":%s,"labelsUpdated":%d,\n"events":[\n%s\n],\n"deleted":[\n%s\n]}\n' % (
        j(d['labels']), d['labelsUpdated'], ',\n'.join(map(j, d['events'])), ',\n'.join(map(j, d['deleted'])))).encode()


def change(fn, msg):
    """讀取 → 修改 → 寫回；期間若其他裝置剛寫入，就重讀再做一次。"""
    s = store()
    for _ in range(8):
        d = parse(s.load())
        out = fn(d)
        try:
            s.save(dump(d), msg)
            return out
        except Stale:
            time.sleep(0.3 + random.random())
    raise Err('其他裝置正在寫入，請稍後再試')


# ---------- 時間 ----------
now = lambda: int(time.time() * 1000)
ms = lambda t: int(t.timestamp() * 1000)
local = lambda x: dt.datetime.fromtimestamp(x / 1000, TZ)


def when(s):
    """傳回（epoch 毫秒, 是否只有日期）"""
    try:
        if len(s) == 10:
            return ms(dt.datetime.combine(dt.date.fromisoformat(s), dt.time(), TZ)), True
        t = dt.datetime.fromisoformat(s.replace('Z', '+00:00'))
        return ms(t if t.tzinfo else t.replace(tzinfo=TZ)), False
    except ValueError:
        raise Err(f'時間格式不對：{s}（應為 2027-01-05 或 2027-01-05T14:30）')


def add_days(x, n):
    t = local(x)
    return ms(dt.datetime.combine(t.date() + dt.timedelta(n), t.time(), TZ))


def occ(e, k):
    if not k:
        return e['start']
    r, t = e['repeat'], local(e['start'])
    if r in (1, 6, 2, 5):
        return add_days(e['start'], {1: 1, 6: 1, 2: 7, 5: 14}[r] * k)
    m = t.month - 1 + (k if r == 3 else 0)
    y, m = t.year + (k if r == 4 else 0) + m // 12, m % 12 + 1
    return ms(t.replace(year=y, month=m, day=min(t.day, calendar.monthrange(y, m)[1])))


def between(events, a, b):
    out = []
    for e in events:
        for k in range(40000):
            s = occ(e, k)
            if s >= b:
                break
            en = s + e['end'] - e['start']
            if (e['repeat'] != 6 or local(s).weekday() < 5) and (add_days(en, 1) if e['allDay'] else max(en, s + 1)) > a:
                out.append((s, en, e))
            if not e['repeat']:
                break
    return sorted(out, key=lambda x: (x[0], not x[2]['allDay'], x[2]['uid']))


# ---------- 事項 ----------
def view(d, e, s=None, en=None):
    s, en = e['start'] if s is None else s, e['end'] if en is None else en
    f = (lambda x: local(x).date().isoformat()) if e['allDay'] else (lambda x: local(x).strftime('%Y-%m-%dT%H:%M'))
    o = {'uid': e['uid'], 'title': e['title'], 'symbol': e.get('symbol', ''), 'start': f(s), 'end': f(en), 'allDay': e['allDay'],
         'label': d['labels'][e['color']], 'location': e.get('location', ''), 'notes': e.get('notes', ''), 'repeat': RNAME[e['repeat']],
         'remind': None if e.get('reminder', NO_REM) in (None, NO_REM) else e['reminder'], 'attachments': [a['name'] for a in e.get('atts', [])], 'pending': True if is_pending(e) else None}
    return {k: v for k, v in o.items() if v not in ('', None, [])}


PEND = re.compile(r'^((?:（衝突副本）)*)[（(\[【]待定[）)\]】]\s*')
is_pending = lambda e: not e['repeat'] and (e.get('symbol', '').startswith('⏳') or bool(PEND.match(e['title'])))
FIELDS = {'pending', 'uid', 'title', 'start', 'end', 'label', 'location', 'notes', 'repeat', 'remind', 'symbol'}


def fill(d, e, o):
    """把輸入欄位套到事項 e；只改有給的欄位"""
    bad = set(o) - FIELDS
    if bad:
        raise Err('不認識的欄位：' + '、'.join(sorted(bad)))
    for k in ('title', 'location', 'notes', 'symbol'):
        if o.get(k) is not None:
            e[k] = str(o[k])
    if o.get('label') is not None:
        l = str(o['label'])
        if l in d['labels']:
            e['color'] = d['labels'].index(l)
        elif l.isdigit() and int(l) < 12:
            e['color'] = int(l)
        else:
            raise Err(f'沒有「{l}」這個標籤，可用：' + '、'.join(d['labels']))
    if o.get('repeat') is not None:
        if o['repeat'] not in REPEAT:
            raise Err('repeat 可用：' + '、'.join(REPEAT))
        e['repeat'] = REPEAT[o['repeat']]
    if o.get('start') or o.get('end'):
        old, was = e['end'] - e['start'], e['allDay']
        if o.get('start'):
            e['start'], e['allDay'] = when(o['start'])
        if o.get('end'):
            e['end'], day = when(o['end'])
            if day != e['allDay']:
                raise Err('start 和 end 要同時是日期，或同時是日期加時間')
        else:
            e['end'] = e['start'] + (old if old and was == e['allDay'] else 0 if e['allDay'] else 3600000)
        if was != e['allDay'] and o.get('remind') is None:
            e['reminder'] = NO_REM  # 全日與定時的提醒算法不同，不沿用
        if e['end'] < e['start']:
            raise Err('結束時間早於開始時間')
    if o.get('remind') is not None:
        r = str(o['remind'])
        if r == 'none':
            e['reminder'] = NO_REM
        elif ':' in r:
            h, m = map(int, r.split(':'))
            if not e['allDay']:
                raise Err('remind 的 HH:MM 只用於全日事項；定時事項請用開始前的分鐘數')
            e['reminder'] = -(h * 60 + m)
        else:
            e['reminder'] = int(r)
    if o.get('pending') is not None:  # 日期待定：以標題開頭的（待定）記錄
        e['title'] = PEND.sub(r'\1', e['title'])
        if e.get('symbol', '').startswith('⏳'):
            e['symbol'] = ''
        if o['pending']:
            e['title'] = '（待定）' + e['title']
    if o.get('pending') and e['repeat']:
        raise Err('重複事項不能設為日期待定')
    if not e['title'].strip():
        raise Err('需要 title')


def new(d, o):
    if not o.get('start'):
        raise Err('需要 start')
    t = now()
    e = {'uid': o.get('uid') or 'api-' + uuid.uuid4().hex, 'updated': t, 'title': '', 'symbol': '', 'color': 1, 'allDay': False, 'start': 0, 'end': 0,
         'location': '', 'notes': '', 'repeat': 0, 'reminder': NO_REM, 'created': t, 'atts': []}
    fill(d, e, o)
    return e


def find(d, uid):
    for e in d['events']:
        if e['uid'] == uid:
            return e
    raise Err(f'找不到 uid {uid}')


def add(items):
    """新增；若給了已存在的 uid 就更新同一項，重跑不會重複"""
    ids = [o.get('uid') or 'api-' + uuid.uuid4().hex for o in items]

    def fn(d):
        out = []
        for u, o in zip(ids, items):
            o = dict(o, uid=u)
            old = next((e for e in d['events'] if e['uid'] == u), None)
            if old:
                fill(d, old, o)
                old['updated'] = max(now(), old['updated'] + 1)
                out.append(view(d, old))
                continue
            e = new(d, o)
            gone = next((x for x in d['deleted'] if x['uid'] == u), None)
            if gone:
                e['updated'] = max(e['updated'], gone['at'] + 1)
                d['deleted'].remove(gone)
            d['events'].append(e)
            out.append(view(d, e))
        return out
    return change(fn, f'API 新增 {len(items)} 項')


def update(uid, o):
    def fn(d):
        e = find(d, uid)
        fill(d, e, o)
        e['updated'] = max(now(), e['updated'] + 1)
        return view(d, e)
    return change(fn, 'API 修改')


def delete(uids):
    def fn(d):
        out = []
        for u in uids:
            e = find(d, u)
            d['events'].remove(e)
            d['deleted'] = [x for x in d['deleted'] if x['uid'] != u] + [{'uid': u, 'at': max(now(), e['updated'] + 1), 'event': e}]
            out.append(view(d, e))
        return out
    return change(fn, f'API 刪除 {len(uids)} 項')


def query(a, b, text=None):
    d = parse(store().load())
    r = between(d['events'], when(a)[0], add_days(when(b)[0], 1) if when(b)[1] else when(b)[0])
    hit = lambda e: not text or text.lower() in (e['title'] + e.get('notes', '') + e.get('location', '')).lower()
    return [view(d, e, s, en) for s, en, e in r if hit(e)]


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    s = p.add_subparsers(dest='c', required=True)

    def fields(x, need):
        x.add_argument('--title', required=need)
        x.add_argument('--start', required=need, help='2027-01-05（全日）或 2027-01-05T14:30')
        x.add_argument('--end', help='全日為最後一天（含）；不給時定時事項為 1 小時')
        x.add_argument('--label', help='標籤名稱或 0–11')
        x.add_argument('--location')
        x.add_argument('--notes')
        x.add_argument('--symbol', help='標題前的符號，例如 ⭐')
        x.add_argument('--repeat', choices=list(REPEAT))
        x.add_argument('--remind', help='開始前幾分鐘；全日事項可用 09:00 表示當天時間；none 取消')
        x.add_argument('--pending', action=argparse.BooleanOptionalAction, help='日期待定：列在該月份的月曆下方；定了日期用 --no-pending')
    x = s.add_parser('add', help='新增一項')
    fields(x, True)
    x.add_argument('--uid', help='自訂編號；同一編號再次新增會變成更新')
    x = s.add_parser('add-json', help='由 stdin 或檔案讀入 JSON 陣列，一次新增多項')
    x.add_argument('file', nargs='?', default='-')
    x = s.add_parser('list', help='查詢日期範圍（重複事項會展開）')
    x.add_argument('from_', metavar='from')
    x.add_argument('to', nargs='?')
    x.add_argument('--text')
    x = s.add_parser('get', help='看一項')
    x.add_argument('uid')
    x = s.add_parser('update', help='修改一項，只改有給的欄位')
    x.add_argument('uid')
    fields(x, False)
    x = s.add_parser('delete', help='刪除（90 天內可在 App 還原）')
    x.add_argument('uid', nargs='+')
    s.add_parser('labels', help='列出標籤')
    a = p.parse_args()
    o = {k: getattr(a, k) for k in FIELDS if k != 'uid' and getattr(a, k, None) is not None}
    try:
        if a.c == 'add':
            r = add([dict(o, **({'uid': a.uid} if a.uid else {}))])[0]
        elif a.c == 'add-json':
            items = json.load(sys.stdin if a.file == '-' else open(a.file, encoding='utf-8'))
            r = add(items if isinstance(items, list) else [items])
        elif a.c == 'list':
            r = query(a.from_, a.to or a.from_, a.text)
        elif a.c == 'get':
            d = parse(store().load())
            r = view(d, find(d, a.uid))
        elif a.c == 'update':
            r = update(a.uid, o)
        elif a.c == 'delete':
            r = delete(a.uid)
        else:
            r = parse(store().load())['labels']
    except (Err, urllib.error.URLError, ValueError) as e:
        print('錯誤：' + str(e), file=sys.stderr)
        sys.exit(1)
    print(json.dumps(r, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    main()
