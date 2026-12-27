/* 時記曆核心：日期、重複、.ics、合併。不碰畫面，網頁和測試共用。 */
const NO_REM = -2147483648, DAY = 86400000, NCOL = 12;
const FIELDS = ['title', 'symbol', 'color', 'allDay', 'start', 'end', 'location', 'notes', 'repeat', 'reminder', 'created'];
const p2 = n => String(n).padStart(2, '0');
const dayStart = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const addDays = (t, n) => { const d = new Date(t); d.setDate(d.getDate() + n); return d.getTime(); };
const dayKey = t => { const d = new Date(t); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };
const newUid = () => crypto.randomUUID().replace(/-/g, '');
/* 同 Java String.hashCode，與 Android 舊資料的 uid 一致 */
const javaHash = s => { let h = 0; for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0; return h; };
const legacyUid = o => 'v1-' + (o.created || 0) + '-' + (javaHash((o.title || '') + String(o.start || 0)) >>> 0).toString(16);
const dispTitle = e => ((e.symbol ? e.symbol + ' ' : '') + (e.title || (e.symbol ? '' : '(無標題)'))).trim();

/* 日期待定：標題以（待定）開頭，或符號為 ⏳。沿用現有欄位，舊版本和 .ics 都能保留。 */
const PEND = /^((?:（衝突副本）)*)[（(\[【]待定[）)\]】]\s*/;
const isPending = e => !e.repeat && (String(e.symbol || '').startsWith('⏳') || PEND.test(e.title || ''));
const plainTitle = e => (e.symbol && !e.symbol.startsWith('⏳') ? e.symbol + ' ' : '') + ((e.title || '').replace(PEND, '$1').trim() || '（無標題）');
const pendMonth = e => { const a = new Date(e.start), b = new Date(e.end), y = a.getFullYear(), s = `${y}年${a.getMonth() + 1}月`; return y === b.getFullYear() ? a.getMonth() === b.getMonth() ? s : `${s}–${b.getMonth() + 1}月` : `${s}–${b.getFullYear()}年${b.getMonth() + 1}月`; };
function pendingIn(events, y, m, now = new Date()) { // 本月另外包括過了預計月份仍未定的
  const from = new Date(y, m, 1).getTime(), to = new Date(y, m + 1, 1).getTime(), cur = now.getFullYear() === y && now.getMonth() === m;
  return [...events].filter(e => isPending(e) && e.start < to && (cur || effEnd(e, e.start) > from)).sort((a, b) => a.start - b.start || (a.uid < b.uid ? -1 : 1));
}

function normEvent(o) {
  const n = (v, d) => { v = Number(v); return Number.isFinite(v) ? v : d; };
  const e = {uid: String(o.uid || '') || legacyUid(o), title: String(o.title || ''), symbol: String(o.symbol || ''), color: Math.min(NCOL - 1, Math.max(0, n(o.color, 0) | 0)),
    allDay: !!o.allDay, start: n(o.start, 0), end: n(o.end, n(o.start, 0)), location: String(o.location || ''), notes: String(o.notes || ''), repeat: n(o.repeat, 0) | 0,
    reminder: o.reminder == null ? NO_REM : n(o.reminder, NO_REM), created: n(o.created, 0) || Date.now(), updated: n(o.updated, 0) || n(o.created, 0) || Date.now()};
  if (e.end < e.start) e.end = e.start;
  e.atts = (Array.isArray(o.atts) ? o.atts : []).filter(a => a && okPath(a.path)).map(a => ({type: a.type | 0, name: String(a.name || a.path), path: String(a.path), mime: String(a.mime || ''), size: n(a.size, 0)}));
  return e;
}
const okPath = p => /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(p || '');
const sameContent = (a, b) => FIELDS.every(k => k === 'created' || (a[k] ?? '') === (b[k] ?? '')) && (a.atts || []).map(x => x.path).sort().join() === (b.atts || []).map(x => x.path).sort().join();

/* ---------- 重複（與 Android 相同：0 不重複 1 每日 2 每週 3 每月 4 每年 5 每兩週 6 平日） ---------- */
function occStart(e, k) {
  if (!k) return e.start;
  const d = new Date(e.start), clamp = (y, m) => new Date(y, m, Math.min(d.getDate(), new Date(y, m + 1, 0).getDate()), d.getHours(), d.getMinutes()).getTime();
  const step = {1: 1, 6: 1, 2: 7, 5: 14}[e.repeat];
  if (step) { d.setDate(d.getDate() + step * k); return d.getTime(); }
  return e.repeat === 3 ? clamp(d.getFullYear(), d.getMonth() + k) : e.repeat === 4 ? clamp(d.getFullYear() + k, d.getMonth()) : -1;
}
function effEnd(e, s) { const dur = Math.max(0, e.end - e.start); return e.allDay ? addDays(dayStart(s), Math.round(dur / DAY) + 1) : Math.max(s + dur, s + 1); }
function firstK(e, from) {
  const step = {1: 1, 6: 1, 2: 7, 5: 14, 3: 31, 4: 366}[e.repeat];
  if (from <= e.start || !step) return 0;
  return Math.max(0, Math.floor(((from - e.start) / DAY - (Math.max(0, e.end - e.start) / DAY + 2)) / step) - 1);
}
const isWeekend = t => { const d = new Date(t).getDay(); return d === 0 || d === 6; };
function expand(events, from, to) {
  const out = [];
  for (const e of events) {
    if (!e.repeat) { if (e.start < to && effEnd(e, e.start) > from) out.push({e, s: e.start, en: e.end}); continue; }
    for (let k = firstK(e, from), g = 0; g < 4000; k++, g++) {
      const s = occStart(e, k);
      if (s < 0 || s >= to) break;
      if (e.repeat === 6 && isWeekend(s)) continue;
      if (effEnd(e, s) > from) out.push({e, s, en: s + Math.max(0, e.end - e.start)});
    }
  }
  return out.sort((a, b) => a.e.allDay !== b.e.allDay ? (a.e.allDay ? -1 : 1) : a.s - b.s || (b.en - b.s) - (a.en - a.s) || (a.e.uid < b.e.uid ? -1 : 1));
}
function nextReminder(e, after) {
  if (e.reminder === NO_REM || e.reminder == null) return null;
  for (let k = e.repeat ? firstK(e, after) : 0, g = 0; g < 4000; k++, g++) {
    const s = occStart(e, k); if (s < 0) return null;
    if (!(e.repeat === 6 && isWeekend(s)) && s - e.reminder * 60000 > after) return {at: s - e.reminder * 60000, s};
    if (!e.repeat) return null;
  }
  return null;
}

/* ---------- 合併 ----------
   本機每項記住 base（上次與雲端一致時的 updated）。只有一邊改過：採用那一邊。
   兩邊都改過：較新的生效，另一份另存為「衝突副本」；一邊刪一邊改：保留修改。 */
function conflictCopy(loser) {
  return {...loser, uid: 'c' + (javaHash(loser.uid) >>> 0).toString(16) + '-' + loser.updated, title: '（衝突副本）' + loser.title, reminder: NO_REM, base: null};
}
function mergeSets(local, remote) {
  const L = local.events, LD = local.deleted, R = new Map(), RD = new Map(), res = {put: [], del: [], copies: [], push: !remote.events};
  for (const o of remote.events || []) { const e = normEvent(o); R.set(e.uid, e); }
  for (const d of remote.deleted || []) if (d && d.uid) RD.set(d.uid, {uid: d.uid, at: Number(d.at) || 0, event: d.event || null});
  const outE = [], outD = [], done = [];
  const uids = new Set([...L.keys(), ...LD.keys(), ...R.keys(), ...RD.keys()]);
  const keepE = (e, isLocal) => { outE.push(e); done.push([e.uid, e.updated]); if (isLocal) res.push = true; };
  const keepD = (d, isLocal) => { outD.push(d); done.push([d.uid, d.at]); if (isLocal) res.push = true; };
  for (const u of uids) {
    let l = L.get(u), ld = l ? null : LD.get(u), r = R.get(u), rd = RD.get(u);
    if (r && rd) { if (r.updated > rd.at) rd = null; else r = null; }
    const lt = l ? l.updated : ld ? ld.at : null, rt = r ? r.updated : rd ? rd.at : null, base = l ? l.base : ld ? ld.base : null;
    const takeR = () => { if (r) { res.put.push({...r, base: r.updated}); keepE(r); } else { const d = {...rd, event: rd.event || (l ? pub(l) : ld && ld.event) || null}; res.del.push({...d, base: rd.at}); keepD(d, !rd.event && !!d.event); } };
    const takeL = () => l ? keepE(pub(l), true) : keepD({uid: u, at: ld.at, event: ld.event || (r ? r : rd && rd.event) || null}, true);
    if (rt == null) { takeL(); continue; }
    if (lt == null) { takeR(); continue; }
    if (lt === rt && !!l === !!r) { if (l) { if (l.base !== lt) res.put.push({...l, base: lt}); keepE(r); } else { if (ld.base !== lt) res.del.push({...ld, base: lt}); keepD(rd); } continue; }
    if (base == null) { lt > rt ? takeL() : takeR(); continue; }
    const lc = lt !== base, rc = rt !== base;
    if (!lc) { takeR(); continue; }
    if (!rc) { takeL(); continue; }
    if (l && r) {
      const win = lt > rt ? 'l' : 'r';
      if (!sameContent(l, r)) { const c = conflictCopy(win === 'l' ? r : pub(l)); if (!L.has(c.uid) && !LD.has(c.uid) && !R.has(c.uid) && !RD.has(c.uid)) { res.copies.push(c); outE.push(pub(c)); done.push([c.uid, c.updated]); res.push = true; } }
      win === 'l' ? takeL() : takeR();
    } else if (l) { l = {...l, updated: Math.max(lt, rt + 1)}; res.put.push(l); keepE(pub(l), true); }
    else if (r) takeR();
    else lt > rt ? takeL() : takeR();
  }
  outE.sort((a, b) => a.created - b.created || (a.uid < b.uid ? -1 : 1)); outD.sort((a, b) => a.at - b.at || (a.uid < b.uid ? -1 : 1));
  return {...res, events: outE, deleted: outD, done};
}
/* 上傳用欄位（去掉 base） */
const pub = e => { const o = {uid: e.uid, updated: e.updated}; for (const k of FIELDS) o[k] = e[k]; o.atts = (e.atts || []).map(a => ({type: a.type, name: a.name, path: a.path, mime: a.mime, size: a.size || 0})); return o; };
const TRASH_DAYS = 90;
function serialize(events, deleted, labels, labelsUpdated, now = Date.now()) {
  const del = deleted.map(d => ({uid: d.uid, at: d.at, event: d.event && now - d.at < TRASH_DAYS * DAY ? d.event : null}));
  return '{"app":"timelog","version":3,\n"labels":' + JSON.stringify(labels) + ',"labelsUpdated":' + (labelsUpdated || 0) + ',\n"events":[\n' + events.map(e => JSON.stringify(e)).join(',\n') + '\n],\n"deleted":[\n' + del.map(d => JSON.stringify(d)).join(',\n') + '\n]}\n';
}

/* ---------- .ics 匯出 ---------- */
const icsEsc = s => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const utc = t => { const d = new Date(t); return `${d.getUTCFullYear()}${p2(d.getUTCMonth() + 1)}${p2(d.getUTCDate())}T${p2(d.getUTCHours())}${p2(d.getUTCMinutes())}${p2(d.getUTCSeconds())}Z`; };
const ymd = t => String(dayKey(t));
const localDT = t => { const d = new Date(t); return ymd(t) + 'T' + p2(d.getHours()) + p2(d.getMinutes()) + p2(d.getSeconds()); };
function fold(line) { // RFC 5545：每行最多 75 位元組，不切開 UTF-8 字元
  const enc = new TextEncoder(); let out = '', cur = '', n = 0;
  for (const ch of line) { const b = enc.encode(ch).length; if (n + b > 73) { out += cur + '\r\n '; cur = ''; n = 1; } cur += ch; n += b; }
  return out + cur;
}
function offsetStr(min) { const s = min < 0 ? '-' : '+', a = Math.abs(min); return s + p2(Math.floor(a / 60)) + p2(a % 60); }
function rruleOf(e) {
  const d = new Date(e.start).getDate(), m = new Date(e.start).getMonth() + 1, set = n => { const a = []; for (let i = 28; i <= n; i++) a.push(i); return a.join(','); };
  switch (e.repeat) {
    case 1: return 'FREQ=DAILY'; case 2: return 'FREQ=WEEKLY'; case 5: return 'FREQ=WEEKLY;INTERVAL=2'; case 6: return 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR';
    case 3: return d > 28 ? `FREQ=MONTHLY;BYMONTHDAY=${set(d)};BYSETPOS=-1` : 'FREQ=MONTHLY';
    case 4: return m === 2 && d === 29 ? 'FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=28,29;BYSETPOS=-1' : 'FREQ=YEARLY';
  }
  return '';
}
function toICS(events, labels, now = Date.now()) {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Taipei', y = new Date(now).getFullYear();
  const o1 = -new Date(y, 0, 1).getTimezoneOffset(), o2 = -new Date(y, 6, 1).getTimezoneOffset();
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//TatFung//TimeLog//ZH-TW', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:時記曆', 'X-WR-TIMEZONE:' + tz];
  if (o1 === o2 && events.some(e => e.repeat && !e.allDay)) L.push('BEGIN:VTIMEZONE', 'TZID:' + tz, 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:' + offsetStr(o1), 'TZOFFSETTO:' + offsetStr(o1), 'TZNAME:' + tz, 'END:STANDARD', 'END:VTIMEZONE');
  for (const e of events) {
    let s = e.start, en = e.end;
    if (e.repeat === 6) while (isWeekend(s)) { s = addDays(s, 1); en = addDays(en, 1); }
    L.push('BEGIN:VEVENT', 'UID:' + icsEsc(e.uid), 'DTSTAMP:' + utc(e.updated || now), 'LAST-MODIFIED:' + utc(e.updated || now), 'CREATED:' + utc(e.created || now));
    if (e.allDay) L.push('DTSTART;VALUE=DATE:' + ymd(s), 'DTEND;VALUE=DATE:' + ymd(addDays(dayStart(en), 1)));
    else if (e.repeat) L.push(`DTSTART;TZID=${tz}:` + localDT(s), `DTEND;TZID=${tz}:` + localDT(en));
    else L.push('DTSTART:' + utc(s), 'DTEND:' + utc(en));
    L.push('SUMMARY:' + icsEsc(dispTitle(e)));
    if (e.repeat) L.push('RRULE:' + rruleOf(e));
    if (e.location) L.push('LOCATION:' + icsEsc(e.location));
    if (e.notes) L.push('DESCRIPTION:' + icsEsc(e.notes));
    L.push('CATEGORIES:' + icsEsc(labels[e.color] || ''), 'X-TIMELOG-COLOR:' + e.color);
    if (e.symbol) L.push('X-TIMELOG-SYMBOL:' + icsEsc(e.symbol));
    if (e.reminder !== NO_REM && e.reminder != null) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsEsc(dispTitle(e)), 'TRIGGER:' + (e.reminder > 0 ? '-' : '') + 'PT' + Math.abs(e.reminder) + 'M', 'END:VALARM');
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}

/* ---------- .ics 匯入 ---------- */
const icsUn = s => s.replace(/\\([nN,;\\])/g, (_, c) => c === 'n' || c === 'N' ? '\n' : c);
const WIN_TZ = {'Taipei Standard Time': 'Asia/Taipei', 'China Standard Time': 'Asia/Shanghai', 'Tokyo Standard Time': 'Asia/Tokyo', 'Korea Standard Time': 'Asia/Seoul', 'Singapore Standard Time': 'Asia/Singapore', 'SE Asia Standard Time': 'Asia/Bangkok', 'GMT Standard Time': 'Europe/London', 'W. Europe Standard Time': 'Europe/Berlin', 'Romance Standard Time': 'Europe/Paris', 'Eastern Standard Time': 'America/New_York', 'Central Standard Time': 'America/Chicago', 'Pacific Standard Time': 'America/Los_Angeles', 'AUS Eastern Standard Time': 'Australia/Sydney', 'UTC': 'UTC'};
function parseLine(line) {
  let i = 0, q = false; while (i < line.length && (q || line[i] !== ':')) { if (line[i] === '"') q = !q; i++; }
  const head = line.slice(0, i).match(/(?:[^;"]|"[^"]*")+/g) || [''], P = {};
  head.slice(1).forEach(x => { const k = x.indexOf('='); P[x.slice(0, k).toUpperCase()] = x.slice(k + 1).replace(/^"|"$/g, ''); });
  return {n: head[0].toUpperCase().replace(/^.*\./, ''), P, v: line.slice(i + 1)};
}
function zoneMs(y, mo, d, h, mi, s, zone) { // 指定時區的當地時間 → epoch
  const guess = Date.UTC(y, mo - 1, d, h, mi, s), f = new Intl.DateTimeFormat('en-US', {timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric'});
  const off = t => { const m = {}; f.formatToParts(t).forEach(x => m[x.type] = +x.value); return Date.UTC(m.year, m.month - 1, m.day, m.hour, m.minute, m.second) - t; };
  let t = guess - off(guess); return guess - off(t);
}
function icsTime(p, zones) {
  const m = p.v.trim().match(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/); if (!m) return null;
  const a = m.slice(1, 7).map(x => +(x || 0));
  if (m[4] === undefined) return {t: new Date(a[0], a[1] - 1, a[2]).getTime(), date: true};
  if (m[7]) return {t: Date.UTC(a[0], a[1] - 1, a[2], a[3], a[4], a[5])};
  const id = p.P.TZID;
  if (id) {
    try { return {t: zoneMs(...a, WIN_TZ[id] || id.replace(/^\/[^/]+\/[^/]+\//, ''))}; } catch { }
    if (zones[id] != null) return {t: Date.UTC(a[0], a[1] - 1, a[2], a[3], a[4], a[5]) - zones[id] * 60000};
  }
  return {t: new Date(a[0], a[1] - 1, a[2], a[3], a[4], a[5]).getTime()};
}
function icsDur(s) { const m = s.trim().match(/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/); return m ? (m[1] === '-' ? -1 : 1) * ((+m[2] || 0) * 7 * DAY + (+m[3] || 0) * DAY + (+m[4] || 0) * 3600000 + (+m[5] || 0) * 60000 + (+m[6] || 0) * 1000) : null; }
const WDAY = {SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6};
/** 回傳時記曆的 repeat 代碼；不能原樣表示時回傳 -1 */
function nativeRepeat(r, start) {
  const by = Object.keys(r).filter(k => k.startsWith('BY')).sort().join(), iv = +(r.INTERVAL || 1), d = new Date(start), wd = Object.keys(WDAY)[d.getDay()];
  if (r.COUNT || r.UNTIL) return -1;
  if (r.FREQ === 'DAILY') return iv === 1 && !by ? 1 : -1;
  if (r.FREQ === 'WEEKLY') { if (by && by !== 'BYDAY') return -1; const days = (r.BYDAY || wd).split(',').sort().join(); if (days === wd) return iv === 1 ? 2 : iv === 2 ? 5 : -1; return days === 'FR,MO,TH,TU,WE' && iv === 1 && !isWeekend(start) ? 6 : -1; }
  const D = d.getDate(), M = d.getMonth() + 1, seq = n => { const a = []; for (let i = 28; i <= n; i++) a.push(i); return a.join(','); };
  if (r.FREQ === 'MONTHLY' && iv === 1) return (D <= 28 && (!by || by === 'BYMONTHDAY' && +r.BYMONTHDAY === D)) || (r.BYSETPOS === '-1' && r.BYMONTHDAY === seq(D) && by === 'BYMONTHDAY,BYSETPOS') ? 3 : -1;
  if (r.FREQ === 'YEARLY' && iv === 1) { if (M === 2 && D === 29) return r.BYSETPOS === '-1' ? 4 : -1; return !by || ((!r.BYMONTH || +r.BYMONTH === M) && (!r.BYMONTHDAY || +r.BYMONTHDAY === D) && !r.BYDAY && !r.BYSETPOS && !r.BYWEEKNO && !r.BYYEARDAY) ? 4 : -1; }
  return -1;
}
/** 逐日測試規則，展開成單次日期（最多兩年、400 次） */
function expandRule(r, start, skip, until, now) {
  const s0 = dayStart(start), tod = start - s0, sd = new Date(s0), iv = Math.max(1, +(r.INTERVAL || 1)), out = [], cnt = +(r.COUNT || 0);
  const wk = t => { const d = new Date(t); return Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - DAY * ((d.getDay() + 6) % 7)) / DAY / 7); };
  const days = (r.BYDAY || '').split(',').filter(Boolean).map(x => { const m = x.match(/^([+-]?\d+)?(\w\w)$/); return m ? {o: +(m[1] || 0), d: WDAY[m[2]]} : null; }).filter(Boolean);
  const mdays = (r.BYMONTHDAY || '').split(',').filter(Boolean).map(Number), months = (r.BYMONTH || '').split(',').filter(Boolean).map(Number);
  const inMonth = d => { const dim = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(), D = d.getDate();
    if (mdays.length && !mdays.some(x => x === D || x < 0 && dim + 1 + x === D)) return false;
    if (days.length && !days.some(x => x.d === d.getDay() && (!x.o || (x.o > 0 ? Math.ceil(D / 7) === x.o : Math.ceil((dim - D + 1) / 7) === -x.o)))) return false;
    return mdays.length || days.length ? true : D === sd.getDate(); };
  const limit = Math.min(until || Infinity, addDays(Math.max(now, start), 730)); let n = 0;
  for (let i = 0; i < 4000 && out.length < 400; i++) {
    const day = addDays(s0, i), d = new Date(day), t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, tod).getTime(); if (t > limit) break;
    if (months.length && !months.includes(d.getMonth() + 1)) continue;
    let ok = false;
    if (r.FREQ === 'DAILY') ok = i % iv === 0 && (!days.length || days.some(x => x.d === d.getDay())) && (!mdays.length || mdays.includes(d.getDate()));
    else if (r.FREQ === 'WEEKLY') ok = (wk(day) - wk(s0)) % iv === 0 && (days.length ? days.some(x => x.d === d.getDay()) : d.getDay() === sd.getDay());
    else if (r.FREQ === 'MONTHLY') ok = ((d.getFullYear() - sd.getFullYear()) * 12 + d.getMonth() - sd.getMonth()) % iv === 0 && inMonth(d);
    else if (r.FREQ === 'YEARLY') ok = (d.getFullYear() - sd.getFullYear()) % iv === 0 && (months.length || d.getMonth() === sd.getMonth()) && inMonth(d);
    if (!ok) continue;
    n++; if (cnt && n > cnt) break;
    if (!skip.has(dayKey(t))) out.push(t);
  }
  return out;
}
function parseICS(text, now = Date.now()) {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n|\r/g, '\n').replace(/\n[ \t]/g, '').split('\n').filter(Boolean).map(parseLine);
  if (!lines.some(l => l.n === 'BEGIN' && l.v.trim().toUpperCase() === 'VCALENDAR')) throw new Error('這不是有效的 .ics 檔案');
  const zones = {}, evs = [], stack = []; let cur = null, tz = null;
  for (const l of lines) {
    const V = l.v.trim().toUpperCase();
    if (l.n === 'BEGIN') { stack.push(V); if (V === 'VEVENT') { cur = {p: {}, ex: [], alarm: null}; evs.push(cur); } continue; }
    if (l.n === 'END') { stack.pop(); if (V === 'VEVENT') cur = null; continue; }
    const top = stack[stack.length - 1];
    if (top === 'VTIMEZONE' && l.n === 'TZID') tz = l.v.trim();
    if (top === 'STANDARD' && l.n === 'TZOFFSETTO' && tz) { const m = l.v.trim().match(/^([+-])(\d\d)(\d\d)/); if (m) zones[tz] = (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +m[3]); }
    if (!cur) continue;
    if (top === 'VALARM') { if (l.n === 'TRIGGER' && cur.alarm == null && l.P.VALUE !== 'DATE-TIME' && l.P.RELATED !== 'END') { const d = icsDur(l.v); if (d != null) cur.alarm = Math.round(-d / 60000); } }
    else if (top === 'VEVENT') { if (l.n === 'EXDATE') l.v.split(',').forEach(v => cur.ex.push({...l, v})); else if (!(l.n in cur.p)) cur.p[l.n] = l; }
  }
  const items = [], warn = {expanded: 0, cancelled: 0, bad: 0}, overrides = {};
  for (const c of evs) if (c.p['RECURRENCE-ID'] && c.p.UID) (overrides[c.p.UID.v] ||= []).push(icsTime(c.p['RECURRENCE-ID'], zones));
  const txt = (c, k) => c.p[k] ? icsUn(c.p[k].v).trim() : '';
  for (const c of evs) {
    const s = c.p.DTSTART && icsTime(c.p.DTSTART, zones);
    if (!s) { warn.bad++; continue; }
    if (txt(c, 'STATUS').toUpperCase() === 'CANCELLED') { warn.cancelled++; continue; }
    const d = c.p.DURATION && icsDur(c.p.DURATION.v); let en = c.p.DTEND ? icsTime(c.p.DTEND, zones) : null, end = en ? en.t : d ? s.t + d : s.date ? addDays(s.t, 1) : s.t;
    if (s.date) end = Math.max(s.t, dayStart(addDays(end, -1)));
    const stamp = ['LAST-MODIFIED', 'DTSTAMP'].map(k => c.p[k] && icsTime(c.p[k], zones)).find(Boolean), sym = txt(c, 'X-TIMELOG-SYMBOL');
    let title = txt(c, 'SUMMARY').replace(/\s*\n\s*/g, ' '); if (sym && title.startsWith(sym)) title = title.slice(sym.length).trim();
    let uid = txt(c, 'UID') || 'ics-' + (javaHash(title + s.t) >>> 0).toString(16);
    const rid = c.p['RECURRENCE-ID'] && icsTime(c.p['RECURRENCE-ID'], zones); const cr = c.p.CREATED && icsTime(c.p.CREATED, zones);
    const col = c.p['X-TIMELOG-COLOR'] ? +c.p['X-TIMELOG-COLOR'].v : null;
    const e = {uid, title, symbol: sym, color: col, allDay: !!s.date, start: s.t, end: Math.max(end, s.t), location: txt(c, 'LOCATION'), notes: txt(c, 'DESCRIPTION'), repeat: 0,
      reminder: c.alarm == null ? NO_REM : c.alarm, created: cr ? cr.t : now, updated: stamp ? stamp.t : 0, atts: [], category: txt(c, 'CATEGORIES')};
    if (rid) { e.uid = uid + '#' + dayKey(rid.t); items.push(e); continue; }
    if (!c.p.RRULE) { items.push(e); continue; }
    const r = {}; c.p.RRULE.v.trim().toUpperCase().split(';').forEach(x => { const [k, v] = x.split('='); r[k] = v; });
    const skip = new Set([...c.ex.map(x => icsTime(x, zones)), ...(overrides[uid] || [])].filter(Boolean).map(x => dayKey(x.t))), nr = nativeRepeat(r, s.t);
    if (nr > 0 && !skip.size) { items.push({...e, repeat: nr}); continue; }
    const u = r.UNTIL && icsTime({v: r.UNTIL, P: {}}, zones), dur = e.end - e.start; warn.expanded++;
    for (const t of expandRule(r, s.t, skip, u ? (u.date ? addDays(u.t, 1) - 1 : u.t) : 0, now)) items.push({...e, uid: uid + '#' + dayKey(t), start: t, end: e.allDay ? addDays(t, Math.round(dur / DAY)) : t + dur, series: true});
  }
  return {items, warn};
}
/** 匯入前比對：new 新增、update 較新、same 相同、older 本機較新、dup 疑似重複（UID 不同但標題時間相同）、trash 曾刪除 */
function classify(items, local, deleted) {
  const seen = new Set(), key = e => dispTitle(e) + '|' + e.start + '|' + !!e.allDay, keys = new Set([...local.values()].map(key)), out = [];
  for (const e of items) {
    if (seen.has(e.uid)) continue; seen.add(e.uid);
    const l = local.get(e.uid); let st;
    if (l) { const c = {...e, color: e.color ?? l.color, atts: e.atts?.length ? e.atts : l.atts}; st = sameContent(l, c) ? 'same' : !e.updated || e.updated > l.updated ? 'update' : 'older'; }
    else st = deleted.has(e.uid) ? 'trash' : keys.has(key(e)) ? 'dup' : 'new';
    out.push({e, st, on: st === 'new' || st === 'update'});
  }
  return out;
}
if (typeof module !== 'undefined') module.exports = {NO_REM, DAY, normEvent, expand, mergeSets, serialize, toICS, parseICS, classify, nextReminder, dayKey, pub, conflictCopy, sameContent, dispTitle};
