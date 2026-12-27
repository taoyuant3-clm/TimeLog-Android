'use strict';
/* 時記曆網頁版介面。手機單欄；900px 以上右側為當日清單，編輯在側面板。 */
const VERSION = '2.2';
const COLORS = ['#E53935', '#FB8C00', '#F9C80E', '#7CB342', '#2BAE7E', '#00897B', '#039BE5', '#3949AB', '#8E24AA', '#D81B60', '#6D4C41', '#607D8B'];
const WEEK = '日一二三四五六', HOL = [['日本', '🇯🇵', '日', 9], ['香港', '🇭🇰', '港', 8], ['台灣', '🇹🇼', '台', 4]];
const REP = [[0, '不重複'], [1, '每日'], [6, '平日（一至五）'], [2, '每週'], [5, '每兩週'], [3, '每月'], [4, '每年']], repName = r => (REP.find(x => x[0] === r) || REP[0])[1];
const REM_T = [[NO_REM, '無'], [0, '準時'], [5, '5 分鐘前'], [10, '10 分鐘前'], [15, '15 分鐘前'], [30, '30 分鐘前'], [60, '1 小時前'], [120, '2 小時前'], [1440, '1 天前'], [2880, '2 天前']];
const REM_A = [[NO_REM, '無'], [-540, '當天 09:00'], [-480, '當天 08:00'], [900, '前一天 09:00'], [960, '前一天 08:00'], [2340, '兩天前 09:00']];
const HMAP = {}; HOL_DATA.forEach((l, c) => l.forEach(s => (HMAP[+s.slice(0, 8)] ||= []).push({c, name: s.slice(8)})));
const PREF = (() => { try { return JSON.parse(localStorage.tlPref || '{}'); } catch { return {}; } })(), setPref = (k, v) => { PREF[k] = v; try { localStorage.tlPref = JSON.stringify(PREF); } catch { } };
const holOn = c => PREF['hol' + c] ?? true, holCol = c => COLORS[PREF['hc' + c] ?? HOL[c][3]];
const holidays = k => [2, 1, 0].filter(holOn).flatMap(c => (HMAP[k] || []).filter(h => h.c === c));
const col = i => COLORS[i] || COLORS[0], label = i => LOC.labels?.[i] || DEFAULT_LABELS[i] || '';
const $ = (s, r = document) => r.querySelector(s);
function h(tag, p, ...kids) { const e = document.createElement(tag); for (const k in p || {}) { const v = p[k]; if (v == null) continue; if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'style' || k.includes('-') || !(k in e)) e.setAttribute(k, v); else e[k] = v; } for (const c of kids.flat(3)) if (c != null && c !== false) e.append(c); return e; }
const fMD = t => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()}`; }, fD = t => new Date(t).getFullYear() + '/' + fMD(t), fT = t => { const d = new Date(t); return p2(d.getHours()) + ':' + p2(d.getMinutes()); };
const fL = t => { const d = new Date(t); return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日（${WEEK[d.getDay()]}）`; }, iso = t => { const d = new Date(t); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
const stamp = () => { const t = Date.now(); return dayKey(t) + '_' + fT(t).replace(':', ''); };
const onCol = x => { const n = parseInt(x.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 > 0.72 ? '#333' : '#fff'; };
const range = (e, s, en) => { const same = dayStart(s) === dayStart(en); return e.allDay ? same ? '全日' : `全日 ${fMD(s)} – ${fMD(en)}` : same ? `${fT(s)} – ${fT(en)}` : `${fMD(s)} ${fT(s)} – ${fMD(en)} ${fT(en)}`; };
const remName = e => (e.allDay ? REM_A : REM_T).find(x => x[0] === e.reminder)?.[1] || (e.reminder === NO_REM ? '無' : e.reminder > 0 ? e.reminder + ' 分鐘前' : '開始後 ' + -e.reminder + ' 分鐘');
const size = n => n < 1024 ? n + ' B' : n < 1048576 ? Math.round(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
const icon = a => /\.pdf$/i.test(a.name) ? '📕' : /\.(xls|csv)/i.test(a.name) ? '📗' : /\.doc/i.test(a.name) ? '📘' : /\.ppt/i.test(a.name) ? '📙' : /\.(dwg|dxf)$/i.test(a.name) ? '📐' : (a.mime || '').startsWith('video/') ? '🎞️' : (a.mime || '').startsWith('image/') ? '🖼️' : '📄';
let tt; function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 3200); }
const oops = e => toast(e?.name === 'QuotaExceededError' ? '這台裝置的瀏覽器空間不足' : '未能完成：' + (e?.message || e));

/* ---------- 對話框 ---------- */
function modal(build, wide) { return new Promise(ok => { const bg = h('div', {class: 'bg'}), done = v => { bg.remove(); document.removeEventListener('keydown', esc, true); ok(v); }, esc = e => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } }; bg.append(h('div', {class: 'sheet' + (wide ? ' w' : ''), role: 'dialog', 'aria-modal': 'true'}, build(done))); bg.onclick = e => { if (e.target === bg) done(null); }; document.addEventListener('keydown', esc, true); document.body.append(bg); (bg.querySelector('[data-f]') || bg.querySelector('.acts button:last-child'))?.focus(); }); }
const choose = (msg, ...b) => modal(done => [h('div', {class: 'msg'}, msg), h('div', {class: 'acts'}, b.map(([t, v, c]) => h('button', {class: c || '', onclick: () => done(v)}, t)))]);
const ask = (msg, yes, danger) => choose(msg, ['取消', false], [yes, true, danger ? 'dg' : 'p']), info = msg => choose(msg, ['好', true, 'p']);
const askText = (title, val, ph) => modal(done => { const i = h('input', {class: 'inp', value: val || '', placeholder: ph || '', 'data-f': 1, onkeydown: e => { if (e.key === 'Enter') done(i.value); }}); return [h('h3', {}, title), h('div', {class: 'pad'}, i), h('div', {class: 'acts'}, h('button', {onclick: () => done(null)}, '取消'), h('button', {class: 'p', onclick: () => done(i.value)}, '確定'))]; });

/* ---------- 畫面切換 ---------- */
const now0 = new Date(), S = {y: now0.getFullYear(), m: now0.getMonth(), sel: dayStart(Date.now()), by: {}, g: null};
const screens = {}, stack = [], desk = matchMedia('(min-width:900px)');
const scr = n => screens[n] ||= (() => { const e = h('div', {class: 'screen', hidden: true, id: 's-' + n}); $('#app').append(e); return e; })();
function layout() { const top = stack.at(-1) || 'main'; for (const k in screens) { screens[k].hidden = k !== top; screens[k].classList.remove('panel'); } const p = top !== 'main' && desk.matches; $('#scrim').hidden = !p; if (p) { screens.main.hidden = false; screens[top].classList.add('panel'); } }
function show(n) { if (stack.at(-1) !== n) stack.push(n); layout(); }
function back() { stack.pop(); const t = stack.at(-1); if (t === 'detail') openDetail(DT.uid, DT.s, true); if (t === 'search') runSearch(); if (!t) render(); layout(); }
const goBack = () => { const t = stack.at(-1); if (t === 'editor') cancelEd(); else if (t) back(); };
const bar = (t, ...b) => h('div', {class: 'bar'}, h('button', {class: 'big', 'aria-label': '返回', onclick: goBack}, '‹'), h('div', {class: 't'}, t), b);
function refresh() { render(); const t = stack.at(-1); if (t === 'detail') openDetail(DT.uid, DT.s, true); if (t === 'search') runSearch(); }

/* ---------- 月曆 ---------- */
function buildMain() {
  const g = h('div', {id: 'grid'});
  scr('main').append(h('div', {class: 'bar'}, h('button', {class: 'big', 'aria-label': '上個月', onclick: () => move(-1)}, '‹'), h('button', {class: 'mt', id: 'mt', onclick: pickMonth}), h('button', {class: 'big', 'aria-label': '下個月', onclick: () => move(1)}, '›'), h('span', {class: 'grow'}),
    h('button', {class: 'sy', id: 'sy', title: '同步狀態', onclick: () => SYNC.cfg().token && !SYNC.bad ? SYNC.run() : openSettings()}), h('button', {onclick: () => { const d = new Date(); S.y = d.getFullYear(); S.m = d.getMonth(); S.sel = dayStart(d); render(); }}, '今'), h('button', {'aria-label': '搜尋', onclick: openSearch}, '🔍'), h('button', {'aria-label': '設定', onclick: openSettings}, '⚙︎')),
    h('div', {class: 'body'}, h('div', {class: 'cal'}, h('div', {class: 'week', id: 'week'}), g, h('div', {id: 'pend', hidden: true})), h('div', {class: 'side'}, h('div', {class: 'dh1'}, h('b', {id: 'dh'}), h('span', {id: 'dhol'})), h('div', {id: 'daylist'}), h('button', {class: 'fab', 'aria-label': '新增事項', onclick: () => openEd(null, S.sel)}, '＋'))));
  let sx, sy, tm, long, moved; const at = e => +e.target.closest('.cell')?.dataset.day;
  g.addEventListener('pointerdown', e => { sx = e.clientX; sy = e.clientY; long = moved = false; const d = at(e); clearTimeout(tm); if (d) tm = setTimeout(() => { long = true; pick(d); openEd(null, d); }, 550); });
  g.addEventListener('pointermove', e => { if (Math.abs(e.clientX - sx) + Math.abs(e.clientY - sy) > 10) clearTimeout(tm); }); g.addEventListener('pointercancel', () => clearTimeout(tm));
  g.addEventListener('pointerup', e => { clearTimeout(tm); if (long) return; const dx = e.clientX - sx, dy = e.clientY - sy; if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) return move(dx < 0 ? 1 : -1); const d = at(e); if (d && Math.abs(dx) + Math.abs(dy) < 20) { if (d === S.sel && !desk.matches && !(S.by[dayKey(d)] || []).length) openEd(null, d); else pick(d); } });
  let sX = 0, sY = 0; g.addEventListener('touchstart', e => { sX = e.touches[0].clientX; sY = e.touches[0].clientY; }, {passive: true}); g.addEventListener('touchend', e => { const y = e.changedTouches[0].clientY - sY; if (Math.abs(y) > 80 && Math.abs(y) > 1.5 * Math.abs(e.changedTouches[0].clientX - sX)) move(y < 0 ? 1 : -1); }, {passive: true});
  g.addEventListener('dblclick', e => { const d = at(e); if (d) openEd(null, d); }); g.addEventListener('contextmenu', e => e.preventDefault());
  new ResizeObserver(() => S.g && drawGrid()).observe(g);
}
function move(n) { const d = new Date(S.y, S.m + n, 1), t = new Date(); S.y = d.getFullYear(); S.m = d.getMonth(); S.sel = t.getFullYear() === S.y && t.getMonth() === S.m ? dayStart(t) : d.getTime(); render(); }
function pick(day) { const d = new Date(day); S.sel = day; if (d.getMonth() !== S.m || d.getFullYear() !== S.y) { S.y = d.getFullYear(); S.m = d.getMonth(); render(); } else { drawGrid(); drawDay(); } }
function pickMonth() { let y = S.y; modal(done => { const box = h('div'), draw = () => box.replaceChildren(h('div', {class: 'yr'}, h('button', {onclick: () => { y--; draw(); }}, '‹'), y + ' 年', h('button', {onclick: () => { y++; draw(); }}, '›')), h('div', {class: 'mg'}, [...Array(12)].map((_, m) => h('button', {class: y === S.y && m === S.m ? 'on' : '', onclick: () => { S.y = y; S.m = m; S.sel = new Date(y, m, 1).getTime(); done(); render(); }}, m + 1 + ' 月')))); draw(); return [h('h3', {}, '選擇月份'), box]; }); }
function render() {
  const fd = PREF.first || 0, first = new Date(S.y, S.m, 1), off = (first.getDay() - fd + 7) % 7, rows = Math.ceil((off + new Date(S.y, S.m + 1, 0).getDate()) / 7), start = new Date(S.y, S.m, 1 - off).getTime(), end = addDays(start, rows * 7);
  $('#mt').textContent = `${S.y}年${S.m + 1}月 ▾`; $('#week').replaceChildren(...[...Array(7)].map((_, k) => { const d = (fd + k) % 7; return h('span', {class: d ? d === 6 ? 'sa' : '' : 'su'}, WEEK[d]); }));
  const from = Math.min(start, S.sel), to = Math.max(end, addDays(S.sel, 1)), by = {};
  for (const o of expand([...LOC.events.values()].filter(e => !isPending(e)), from, to)) { const e = effEnd(o.e, o.s); for (let d = Math.max(from, dayStart(o.s)), n = 0; d < e && d < to && n++ < 400; d = addDays(d, 1)) (by[dayKey(d)] ||= []).push(o); }
  S.by = by; S.g = {start, rows}; drawPend(); drawGrid(); drawDay();
}
function drawPend() {
  const l = pendingIn(LOC.events.values(), S.y, S.m), p = $('#pend'), m0 = new Date(S.y, S.m, 1).getTime(); p.hidden = !l.length; if (!l.length) return p.replaceChildren();
  p.replaceChildren(h('b', {}, `⏳ 日期待定（${l.length}）`), h('div', {class: 'pl' + (l.length > 3 ? ' more3' : '')}, l.map(e => { const late = effEnd(e, e.start) <= m0; return h('button', {onclick: () => openDetail(e.uid)}, h('i', {style: 'background:' + col(e.color)}), h('span', {}, plainTitle(e)), h('small', {class: late ? 'late' : ''}, late ? '原定' + pendMonth(e) : e.location)); })));
}
function drawGrid() {
  const g = $('#grid'), {start, rows} = S.g, big = desk.matches, H = (g.clientHeight || 400) / rows, hH = big ? 14 : 12, eH = big ? 20 : 17, today = dayStart(Date.now()), out = []; g.style.gridTemplateRows = `repeat(${rows},1fr)`;
  for (let i = 0; i < rows * 7; i++) {
    const day = addDays(start, i), d = new Date(day), k = dayKey(day), hs = holidays(k), w = d.getDay(), l = S.by[k] || []; let used = 23;
    const c = h('div', {class: 'cell' + (d.getMonth() === S.m ? '' : ' out') + (day === S.sel ? ' sel' : ''), 'data-day': day}, h('div', {class: 'n'}, h('span', {class: day === today ? 'td' : '', style: `color:var(--${!w || hs.length ? 'red' : w === 6 ? 'blue' : 'text'})`}, String(d.getDate()))));
    for (const x of hs.slice(0, 2)) if (used + hH <= H - 2) { c.append(h('div', {class: 'h', style: 'color:' + holCol(x.c)}, HOL[x.c][2] + '·' + x.name)); used += hH; }
    const fit = Math.max(0, Math.floor((H - used - 2) / eH)), n = l.length <= fit ? l.length : Math.max(0, fit - 1);
    for (const o of l.slice(0, n)) { const cc = col(o.e.color), multi = o.e.allDay || dayStart(o.s) !== dayStart(Math.max(o.s, o.en - 1)); c.append(h('div', {class: 'ev' + (multi ? '' : ' timed'), style: multi ? `background:${cc};color:${onCol(cc)}` : `background:${cc}33;border-left-color:${cc}`}, (big && !multi ? fT(o.s) + ' ' : '') + dispTitle(o.e))); }
    if (n < l.length && fit) c.append(h('div', {class: 'more'}, '+' + (l.length - n))); out.push(c);
  }
  g.replaceChildren(...out);
}
function row(e, when, go) { const np = e.atts.filter(a => !a.type).length, nf = e.atts.length - np, x = [e.location && '📍' + e.location, e.notes && '📝', np && '📷' + np, nf && '📎' + nf].filter(Boolean).join('  '); return h('button', {class: 'row', onclick: go}, h('span', {class: 'st', style: 'background:' + col(e.color)}), h('span', {class: 'c'}, h('b', {}, isPending(e) ? '⏳ ' + plainTitle(e) : dispTitle(e)), h('small', {}, `${when}　${label(e.color)}${e.repeat ? '  🔁' : ''}${e.reminder !== NO_REM ? '  🔔' : ''}`), x && h('small', {}, x))); }
function drawDay() {
  $('#dh').textContent = fL(S.sel) + (S.sel === dayStart(Date.now()) ? '  · 今天' : ''); const hs = holidays(dayKey(S.sel)), l = S.by[dayKey(S.sel)] || []; $('#dhol').textContent = hs.map(x => HOL[x.c][1] + ' ' + x.name).join('　'); if (hs[0]) $('#dhol').style.color = holCol(hs[0].c);
  $('#daylist').replaceChildren(...l.length ? l.map(o => row(o.e, range(o.e, o.s, o.en), () => openDetail(o.e.uid, o.s))) : [h('div', {class: 'empty', style: 'white-space:pre-line'}, desk.matches ? '沒有事項\n按 ＋ 新增，或雙擊日期' : '沒有事項\n按 ＋ 新增（或長按日期）')]);
}

/* ---------- 詳情 ---------- */
let DT = {};
const linkify = t => t.split(/(https?:\/\/[^\s<>"]+)/).map((x, i) => i % 2 ? h('a', {href: x, target: '_blank', rel: 'noopener noreferrer'}, x) : x);
function img(a) { const i = h('img', {alt: a.name}); attUrl(a).then(u => i.src = u, () => i.replaceWith(h('span', {class: 'note', style: 'display:block;padding:8px'}, '未同步'))); return i; }
function openDetail(uid, s, re) {
  const e = LOC.events.get(uid); if (!e) { if (stack.at(-1) === 'detail') { stack.pop(); layout(); render(); } return; }
  s = s ?? e.start; DT = {uid, s}; const en = s + Math.max(0, e.end - e.start), c = col(e.color), same = dayStart(s) === dayStart(en), hs = holidays(dayKey(s)), ph = e.atts.filter(a => !a.type), fs = e.atts.filter(a => a.type);
  const it = (i, t) => h('div', {class: 'it'}, h('i', {}, i), h('div', {}, t));
  scr('detail').replaceChildren(bar('事項詳情', h('button', {onclick: () => dup(e)}, '複製'), h('button', {onclick: () => saveFile(new Blob([toICS([e], LOC.labels)], {type: 'text/calendar'}), dispTitle(e).replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40) + '.ics')}, '.ics'), h('button', {onclick: () => openEd(uid)}, h('b', {}, '編輯'))),
    h('div', {class: 'scroll'}, h('div', {class: 'hd', style: `background:${c};color:${onCol(c)}`}, h('h2', {}, isPending(e) ? '⏳ ' + plainTitle(e) : dispTitle(e)), '● ' + label(e.color)),
      it('🕒', isPending(e) ? `日期待定（預計${pendMonth(e)}）` : e.allDay ? fL(s) + (same ? '' : '\n至 ' + fL(en)) + '\n全日' : same ? `${fL(s)}\n${fT(s)} – ${fT(en)}` : `${fL(s)} ${fT(s)}\n至 ${fL(en)} ${fT(en)}`), e.repeat ? it('🔁', `${repName(e.repeat)}（由 ${fD(e.start)} 開始）`) : null, e.reminder !== NO_REM ? it('🔔', remName(e)) : null, e.location ? it('📍', e.location) : null, hs.length ? it('🎌', hs.map(x => `${HOL[x.c][1]} ${HOL[x.c][0]}：${x.name}`).join('\n')) : null,
      e.notes ? [h('div', {class: 'sec'}, '備註'), h('div', {class: 'notes'}, linkify(e.notes))] : null, ph.length ? [h('div', {class: 'sec'}, `照片（${ph.length}）`), h('div', {class: 'phs'}, ph.map(a => h('div', {class: 'ph', onclick: () => view(a)}, img(a))))] : null, fs.length ? [h('div', {class: 'sec'}, `檔案（${fs.length}）`), fs.map(a => h('button', {class: 'file', onclick: () => view(a)}, icon(a), h('span', {class: 'fn'}, a.name), a.size ? h('small', {}, size(a.size)) : null))] : null,
      h('div', {class: 'note', style: 'padding-top:22px'}, `建立 ${fD(e.created)} ${fT(e.created)} · 修改 ${fD(e.updated)} ${fT(e.updated)}`)));
  re ? layout() : show('detail');
}
async function dup(e) { if (!await ask('複製此事項（連同備註和附件）？', '複製')) return; const atts = []; for (const a of e.atts) try { atts.push({...a, path: await addMedia(await attBlob(a), a.name)}); } catch { } const n = await saveEvent({...structuredClone(e), uid: newUid(), created: Date.now(), atts}); stack.length = 0; toast('已建立副本，可修改日期'); openEd(n.uid); }
async function view(a) {
  const m = a.mime || '', box = h('div', {class: 'vc'}, '載入中…'), v = h('div', {class: 'vw'}, h('div', {class: 'vb'}, h('button', {onclick: () => close()}, '✕ 關閉'), h('span', {}, a.name), h('button', {onclick: async () => { try { saveFile(await attBlob(a), a.name); } catch (e) { oops(e); } }}, '下載')), box), esc = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }, close = () => { v.remove(); document.removeEventListener('keydown', esc, true); };
  document.addEventListener('keydown', esc, true); document.body.append(v);
  attBlob.on = p => { if (!box.children.length) box.textContent = `下載中 ${p}%…`; };
  try { const u = await attUrl(a); box.replaceChildren(m.startsWith('image/') ? h('img', {src: u, alt: a.name}) : m.startsWith('video/') ? h('video', {src: u, controls: true}) : h('div', {}, h('div', {style: 'font-size:48px'}, icon(a)), a.name)); } catch (e) { box.textContent = navigator.onLine ? '這個附件還未同步過來，請稍後再試。' : '離線中，這個附件未下載到這台裝置。'; }
}
function saveFile(blob, name) { const u = URL.createObjectURL(blob); h('a', {href: u, download: name}).click(); setTimeout(() => URL.revokeObjectURL(u), 60000); toast('已下載 ' + name); }

/* ---------- 編輯 ---------- */
let ED = null;
function openEd(uid, day) {
  let e = uid && LOC.events.get(uid) ? structuredClone(LOC.events.get(uid)) : null; const isNew = !e;
  if (!e) { const n = new Date(), d = new Date(day || dayStart(n)); d.setHours(dayStart(d) === dayStart(n) ? Math.min(23, n.getHours() + 1) : 9, 0, 0, 0); e = {uid: newUid(), title: '', symbol: '', color: PREF.lastColor ?? 1, allDay: false, start: d.getTime(), end: d.getTime() + 3600000, location: '', notes: '', repeat: 0, reminder: NO_REM, created: Date.now(), atts: []}; }
  const pend = h('input', {type: 'checkbox', class: 'sw', id: 'epend', checked: isPending(e), onchange: () => e.pend = pend.checked}); e.pend = pend.checked;
  if (e.pend) { e.title = e.title.replace(PEND, '$1').trim(); if (e.symbol.startsWith('⏳')) e.symbol = ''; } // 編輯時以開關表示
  ED = {e, isNew, seen: isNew ? null : e.updated}; const id = {};
  const inp = (k, ph, o = {}) => id[k] = h(o.area ? 'textarea' : 'input', {class: 'inp', placeholder: ph, value: e[k], 'aria-label': ph, oninput: x => e[k] = x.target.value});
  const sym = h('button', {'aria-label': '符號', onclick: () => pickSym(e, drawSym)}), drawSym = () => { sym.className = 'sym' + (e.symbol ? '' : ' none'); sym.textContent = e.symbol || '☺＋'; };
  const cols = h('div', {class: 'colors'}), drawCols = () => cols.replaceChildren(...COLORS.map((c, i) => h('button', {class: 'cb' + (i === e.color ? ' on' : ''), 'aria-pressed': String(i === e.color), onclick: () => { e.color = i; drawCols(); }}, h('i', {style: `background:${c};color:${onCol(c)}`}, i === e.color ? '✓' : ''), h('span', {}, label(i)))));
  const all = h('input', {type: 'checkbox', class: 'sw', id: 'eall', checked: e.allDay}), sd = h('input', {type: 'date', class: 'chip', id: 'esd', 'aria-label': '開始日期'}), st = h('input', {type: 'time', class: 'chip time', id: 'est', 'aria-label': '開始時間'}), ed = h('input', {type: 'date', class: 'chip', id: 'eed', 'aria-label': '結束日期'}), et = h('input', {type: 'time', class: 'chip time', id: 'eet', 'aria-label': '結束時間'}), rem = h('select', {id: 'erem', 'aria-label': '提醒', onchange: () => e.reminder = +rem.value});
  const times = () => { if (e.allDay) { e.start = dayStart(e.start); e.end = Math.max(e.start, dayStart(e.end)); } else if (e.end < e.start) e.end = e.start + 3600000; sd.value = iso(e.start); ed.value = iso(e.end); st.value = fT(e.start); et.value = fT(e.end); st.hidden = et.hidden = e.allDay; };
  const rems = () => { const l = e.allDay ? REM_A : REM_T; rem.replaceChildren(...(l.some(x => x[0] === e.reminder) ? l : [...l, [e.reminder, remName(e)]]).map(([v, t]) => h('option', {value: v, selected: v === e.reminder}, t))); };
  const join = (d, t) => { const [y, m, x] = d.split('-').map(Number), [a, b] = t.split(':').map(Number); return new Date(y, m - 1, x, a, b).getTime(); };
  all.onchange = () => { e.allDay = all.checked; if (!e.allDay && dayStart(e.start) === e.start) { e.start += 9 * 3600000; e.end = Math.max(dayStart(e.end) + 10 * 3600000, e.start + 3600000); } if (e.reminder !== NO_REM) e.reminder = e.allDay ? -540 : 15; times(); rems(); };
  sd.onchange = st.onchange = () => { if (!sd.value || !st.value) return times(); const n = join(sd.value, st.value), dur = e.end - e.start; e.start = n; e.end = n + dur; times(); }; ed.onchange = et.onchange = () => { if (!ed.value || !et.value) return times(); e.end = join(ed.value, et.value); if (e.end < e.start) toast('結束不能早於開始'); times(); };
  const atts = h('div'), drawA = () => { const ph = e.atts.filter(a => !a.type), fs = e.atts.filter(a => a.type), rm = a => { e.atts = e.atts.filter(x => x !== a); drawA(); }; atts.replaceChildren(h('div', {class: 'sec'}, h('span', {}, '照片'), h('label', {class: 'pill'}, '＋相簿', h('input', {type: 'file', accept: 'image/*', multiple: true, onchange: x => add(x.target, 0)})), h('label', {class: 'pill'}, '＋拍照', h('input', {type: 'file', accept: 'image/*', capture: 'environment', onchange: x => add(x.target, 0)}))), h('div', {class: 'phs'}, ph.map(a => { const i = img(a); i.onclick = () => view(a); return h('div', {class: 'ph'}, i, h('button', {class: 'x', 'aria-label': '移除', onclick: () => rm(a)}, '✕')); })), h('div', {class: 'sec'}, h('span', {}, '檔案'), h('label', {class: 'pill'}, '＋檔案', h('input', {type: 'file', multiple: true, id: 'efile', onchange: x => add(x.target, 1)}))), ...fs.map(a => h('div', {class: 'file'}, icon(a), h('button', {class: 'fn', style: 'text-align:left', onclick: () => view(a)}, a.name), h('button', {class: 'rm', 'aria-label': '移除', onclick: () => rm(a)}, '✕')))); };
  const add = async (inp, type) => { for (const f of [...inp.files]) { if (f.size > MAX_ATT) { toast(f.name + ' 超過 1 GB，未加入'); continue; } let b = f, name = f.name || 'file'; if (!type && f.type && !/jpeg|png|gif|webp/.test(f.type)) try { const im = await createImageBitmap(f), c = h('canvas', {width: im.width, height: im.height}); c.getContext('2d').drawImage(im, 0, 0); b = await new Promise(r => c.toBlob(r, 'image/jpeg', .9)); name = name.replace(/\.[^.]*$/, '') + '.jpg'; } catch { } try { e.atts.push({type, name, path: await addMedia(b, name), mime: b.type || '', size: b.size}); } catch (x) { oops(x); } } inp.value = ''; drawA(); };
  scr('editor').replaceChildren(bar(isNew ? '新增事項' : '編輯事項', h('button', {id: 'esave', onclick: saveEd}, h('b', {}, '儲存'))), h('div', {class: 'scroll'}, h('div', {class: 'trow'}, sym, inp('title', '標題')), h('div', {class: 'sec'}, '顏色 / 標籤'), cols, h('div', {class: 'sec'}, '時間'), h('label', {class: 'f'}, h('span', {class: 'l'}, '日期待定', h('small', {class: 'note', style: 'display:block;padding:0'}, '不佔日期格，列在該月份的月曆下方')), pend), h('label', {class: 'f'}, h('span', {class: 'l'}, '全日'), all), h('div', {class: 'f'}, h('span', {class: 'k'}, '開始'), sd, st), h('div', {class: 'f'}, h('span', {class: 'k'}, '結束'), ed, et), h('div', {class: 'f'}, h('span', {class: 'k'}, '重複'), h('select', {id: 'erep', 'aria-label': '重複', onchange: x => e.repeat = +x.target.value}, REP.map(([v, t]) => h('option', {value: v, selected: v === e.repeat}, t)))), h('div', {class: 'f'}, h('span', {class: 'k'}, '提醒'), rem), h('div', {class: 'sec'}, '地點'), h('div', {class: 'pad'}, inp('location', '地點（可留空）')), h('div', {class: 'sec'}, '備註'), h('div', {class: 'pad'}, inp('notes', '輸入備註…', {area: 1})), atts, isNew ? null : h('button', {class: 'btn d', style: 'margin-top:30px', onclick: () => delEd(e)}, '刪除此事項')));
  drawSym(); drawCols(); times(); rems(); drawA(); ED.snap = JSON.stringify(e); show('editor'); if (isNew && desk.matches) id.title.focus();
}
async function saveEd() { if (!ED) return; const {e, isNew, seen} = ED; e.title = e.title.trim(); e.location = e.location.trim(); if (!e.title && !e.symbol) return toast('請輸入標題'); if (e.pend && e.repeat) return toast('重複事項不能設為日期待定');
  if (e.pend) e.title = '（待定）' + e.title.replace(PEND, '$1'); delete e.pend; try { await saveEvent(e, seen); } catch (x) { return oops(x); } setPref('lastColor', e.color); ED = null; if (isNew) { const d = new Date(e.start); S.y = d.getFullYear(); S.m = d.getMonth(); S.sel = dayStart(d); } toast('已儲存'); back(); render(); }
async function cancelEd() { if (ED && JSON.stringify(ED.e) !== ED.snap) { const c = await choose('要儲存變更嗎？', ['繼續編輯', 0], ['放棄', 1, 'dg'], ['儲存', 2, 'p']); if (c === 2) return saveEd(); if (c !== 1) return; } ED = null; back(); }
async function delEd(e) { if (!await ask(`刪除「${dispTitle(e)}」？${e.repeat ? '\n重複事項會一併刪除全部日期。' : ''}\n${TRASH_DAYS} 天內可以在「設定 → 最近刪除」還原。`, '刪除', true)) return; await removeEvent(e.uid); ED = null; stack.length = 0; render(); layout(); toast('已刪除'); }
function pickSym(e, cb) { modal(done => { const set = s => { e.symbol = s; cb(); done(); }; return [h('h3', {}, '選擇符號'), h('div', {class: 'sg'}, SYMBOLS.map(s => h('button', {class: s === e.symbol ? 'on' : '', onclick: () => set(s)}, s))), h('div', {class: 'acts'}, h('button', {onclick: () => set('')}, '移除符號'), h('button', {onclick: async () => { done(); const v = await askText('自訂符號', e.symbol, '任何 emoji 或 1–2 個字'); if (v != null) { e.symbol = [...v.trim()].slice(0, 4).join(''); cb(); } }}, '自訂…'), h('button', {onclick: () => done()}, '取消'))]; }); }

/* ---------- 搜尋 ---------- */
const Q = {q: '', c: new Set()};
function openSearch() { const i = h('input', {placeholder: '搜尋標題、備註、地點、檔名…', 'aria-label': '搜尋', value: Q.q, oninput: () => { Q.q = i.value; runSearch(); }}); scr('search').replaceChildren(h('div', {class: 'bar'}, h('button', {class: 'big', 'aria-label': '返回', onclick: back}, '‹'), i, h('button', {'aria-label': '清除', onclick: () => { i.value = Q.q = ''; runSearch(); i.focus(); }}, '✕')), h('div', {class: 'chips', id: 'chips'}), h('div', {class: 'note', id: 'cnt', style: 'padding-top:8px'}), h('div', {class: 'scroll', id: 'res'})); runSearch(); show('search'); i.focus(); }
function runSearch() {
  $('#chips').replaceChildren(...COLORS.map((c, i) => h('button', {'aria-pressed': String(Q.c.has(i)), style: `border-color:${c};` + (Q.c.has(i) ? `background:${c};color:${onCol(c)}` : ''), onclick: () => { Q.c.has(i) ? Q.c.delete(i) : Q.c.add(i); runSearch(); }}, label(i))));
  const w = Q.q.trim().toLowerCase().split(/\s+/).filter(Boolean), l = w.length || Q.c.size ? [...LOC.events.values()].filter(e => (!Q.c.size || Q.c.has(e.color)) && w.every(x => [e.title, e.notes, e.location, e.symbol, ...e.atts.map(a => a.name)].join('\n').toLowerCase().includes(x))).sort((a, b) => b.start - a.start) : null;
  $('#cnt').textContent = l ? `找到 ${l.length} 項${l.length > 300 ? '，顯示最近 300 項' : ''}` : '輸入關鍵字，或點選顏色標籤篩選'; $('#res').replaceChildren(...(l || []).slice(0, 300).map(e => row(e, isPending(e) ? '日期待定 · 預計' + pendMonth(e) : `${fD(e.start)}（${WEEK[new Date(e.start).getDay()]}）${e.allDay ? '全日' : fT(e.start)}${e.repeat ? ' · ' + repName(e.repeat) : ''}`, () => openDetail(e.uid))));
}

/* ---------- 匯出 ---------- */
const inRange = (e, r) => r === 'all' || (r === 'future' ? e.repeat || e.end >= dayStart(Date.now()) : e.color === +r);
async function openExport() { const n = LOC.events.size; const r = await modal(done => { const s = h('select', {class: 'chip', style: 'width:100%', 'aria-label': '範圍', 'data-f': 1}, h('option', {value: 'all'}, `全部（${n} 項）`), h('option', {value: 'future'}, '今天及以後'), COLORS.map((c, i) => { const k = [...LOC.events.values()].filter(e => e.color === i).length; return k ? h('option', {value: i}, `只限「${label(i)}」（${k} 項）`) : null; })); return [h('h3', {}, '匯出 .ics'), h('div', {class: 'f', style: 'padding:8px 18px'}, s), h('div', {class: 'msg'}, '可匯入 Google 日曆、Apple 行事曆和 Outlook。包括標題、時間、地點、備註、重複和提醒，不包括照片和檔案。'), h('div', {class: 'acts'}, h('button', {onclick: () => done()}, '取消'), h('button', {class: 'p', onclick: () => done(s.value)}, '匯出'))]; }); if (r == null) return; const l = [...LOC.events.values()].filter(e => inRange(e, r)).sort((a, b) => a.start - b.start); saveFile(new Blob([toICS(l, LOC.labels)], {type: 'text/calendar;charset=utf-8'}), `時記曆_${stamp()}.ics`); }
async function exportJSON() {
  toast('正在整理…'); const evs = [...LOC.events.values()].map(pub), files = {}; let miss = 0, tot = 0, big = false;
  for (const e of evs) for (const a of e.atts) if (!files[a.path]) try { const b = await attBlob(a); if ((tot += b.size) > 60 * 1048576) { big = true; miss++; continue; } files[a.path] = await b64(b); } catch { miss++; }
  const o = {app: 'timelog', version: 3, exported: Date.now(), source: 'web', labels: LOC.labels, labelsUpdated: LOC.labelsUpdated, events: evs, deleted: [...LOC.deleted.values()].map(d => ({uid: d.uid, at: d.at, event: d.event})), files};
  saveFile(new Blob([JSON.stringify(o)], {type: 'application/json'}), `時記曆備份_${stamp()}.json`); if (miss) info(`備份已匯出，但有 ${miss} 個附件沒有包括在內${big ? '（附件合計超過 60 MB 上限）' : '（未能讀取，請連線後再試）'}。`);
}

/* ---------- 匯入（先預覽） ---------- */
async function importFile(f) {
  try {
    let data = null, files = async () => null, warn = {}, items; const head = new Uint8Array(await f.slice(0, 4).arrayBuffer());
    if (head[0] === 0x50 && head[1] === 0x4b) { const z = await JSZip.loadAsync(f), dj = z.file('data.json'); if (!dj) throw new Error('這個 zip 不是時記曆的檔案'); data = JSON.parse(await dj.async('string')); files = async p => { const x = z.file('att/' + p); return x ? x.async('blob') : null; }; }
    else { const t = await f.text(); if (/^\s*\{/.test(t.replace(/^\uFEFF/, ''))) { data = JSON.parse(t.replace(/^\uFEFF/, '')); files = async (p, m) => data.files?.[p] ? unb64(data.files[p], m) : null; } else { const r = parseICS(t); items = r.items; warn = r.warn; } }
    if (data) { if (data.app !== 'timelog') throw new Error('不是時記曆的備份檔'); items = (data.events || []).map(normEvent); }
    if (!items.length) return info(warn.cancelled ? '檔案內只有已取消的事項，沒有可匯入的內容。' : '檔案內沒有可匯入的事項。');
    preview(f.name, classify(items, LOC.events, LOC.deleted), warn, files, data);
  } catch (e) { info('未能讀取「' + f.name + '」\n' + (e instanceof SyntaxError ? '檔案內容不完整或已損壞。' : e.message)); }
}
const TAG = {new: ['新增', ''], update: ['更新', ''], same: ['已有', 'g'], older: ['本機較新', 'g'], dup: ['疑似重複', 'w'], trash: ['曾刪除', 'w']};
async function preview(name, list, warn, files, data) {
  const need = list.some(x => x.e.color == null), cnt = s => list.filter(x => x.st === s).length; let color = PREF.lastColor ?? 1;
  const ok = await modal(done => {
    const btn = h('button', {class: 'p', id: 'iok', onclick: () => done(true)}), upd = () => { const n = list.filter(x => x.on).length; btn.textContent = `匯入 ${n} 項`; btn.disabled = !n; }, boxes = [];
    const order = {new: 0, update: 1, dup: 2, trash: 3, older: 4, same: 5}, rows = [...list].sort((a, b) => order[a.st] - order[b.st] || a.e.start - b.e.start).map(x => { const c = h('input', {type: 'checkbox', checked: x.on, disabled: x.st === 'same', onchange: () => { x.on = c.checked; upd(); }}); boxes.push([x, c]); return h('label', {}, c, h('div', {}, dispTitle(x.e), h('small', {}, `${fD(x.e.start)}（${WEEK[new Date(x.e.start).getDay()]}）${range(x.e, x.e.start, x.e.end)}${x.e.repeat ? ' · ' + repName(x.e.repeat) : ''}${x.e.atts.length ? ' · 📎' + x.e.atts.length : ''}`)), h('span', {class: 'tag ' + TAG[x.st][1]}, TAG[x.st][0])); }); upd();
    const w = [warn.expanded && `${warn.expanded} 個重複規則時記曆不能原樣表示，已展開成單次事項（最多兩年）。`, warn.cancelled && `${warn.cancelled} 個已取消的事項略過。`, warn.bad && `${warn.bad} 個沒有日期的項目略過。`].filter(Boolean).join('\n');
    return [h('h3', {}, '匯入預覽'), h('div', {class: 'note', style: 'padding:0 18px 8px;white-space:pre-line'}, `${name}：共 ${list.length} 項。${Object.keys(TAG).filter(cnt).map(s => `${TAG[s][0]} ${cnt(s)}`).join('、')}。` + (w ? '\n' + w : '')), need ? h('div', {class: 'f', style: 'padding:4px 18px'}, '匯入到標籤', h('select', {'aria-label': '標籤', onchange: x => color = +x.target.value}, COLORS.map((c, i) => h('option', {value: i, selected: i === color}, label(i))))) : null, h('div', {class: 'il'}, rows), h('div', {class: 'acts'}, h('button', {onclick: () => { const all = boxes.every(([x, c]) => c.disabled || c.checked); boxes.forEach(([x, c]) => { if (!c.disabled) x.on = c.checked = !all; }); upd(); }}, '全選／全不選'), h('button', {onclick: () => done()}, '取消'), btn)];
  }, true);
  if (!ok) return; let n = 0, miss = 0;
  for (const x of list.filter(x => x.on)) {
    const {category, series, ...e} = x.e, old = LOC.events.get(e.uid); if (e.color == null) e.color = old ? old.color : color; if (!data && old) e.atts = old.atts;
    if (data) for (const a of e.atts) if (!await idb('media', s => s.getKey(a.path))) { const b = await files(a.path, a.mime); if (b) await idb('media', s => s.put({b: new Blob([b], {type: a.mime || ''}), pending: 1}, a.path)); else miss++; }
    await saveEvent(e); n++;
  }
  if (data && Array.isArray(data.labels) && (data.labelsUpdated || 0) > LOC.labelsUpdated) await saveLabelsLocal(DEFAULT_LABELS.map((d, i) => String(data.labels[i] || d)));
  const f = list.filter(x => x.on).map(x => x.e.start).sort((a, b) => a - b), go = f.find(t => t >= dayStart(Date.now())) ?? f.at(-1); if (go) { S.sel = dayStart(go); S.y = new Date(go).getFullYear(); S.m = new Date(go).getMonth(); }
  stack.length = 0; render(); layout(); toast(`已匯入 ${n} 項`); if (miss) info(`已匯入 ${n} 項。有 ${miss} 個附件不在檔案內${SYNC.cfg().token ? '，如果雲端有會自動補上' : ''}。`);
}

/* ---------- 設定 ---------- */
function openSettings() {
  const c = SYNC.cfg(), sec = t => h('div', {class: 'sec'}, t), note = (...t) => h('div', {class: 'note'}, t), btn = (t, f, k = '') => h('button', {class: 'btn ' + k, onclick: f}, t), file = h('label', {class: 'btn'}, '匯入 .ics／.json／.zip', h('input', {type: 'file', id: 'imp', accept: '.ics,.json,.zip,text/calendar,application/json,application/zip', onchange: e => { const f = e.target.files[0]; e.target.value = ''; if (f) importFile(f); }}));
  const repo = h('input', {class: 'inp', id: 'srepo', value: c.repo || 'taoyuant3-clm/timelog-data', spellcheck: false, 'aria-label': '私人倉庫'}), tok = h('input', {class: 'inp', id: 'stok', type: 'password', autocomplete: 'off', placeholder: c.token ? '已設定，留空即不變' : 'github_pat_…', 'aria-label': '密鑰'}), err = h('div', {class: 'note err', id: 'serr', role: 'alert'});
  let sb = {}; try { sb = JSON.parse(localStorage.sbSync || '{}'); } catch { }
  const save = async t => {
    const r = repo.value.trim().replace(/^https:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, ''), token = t || tok.value.trim() || c.token; err.textContent = ''; if (!/^[\w.-]+\/[\w.-]+$/.test(r)) return err.textContent = '倉庫要寫成 帳戶/名稱。'; if (!token) return err.textContent = '請貼上密鑰。';
    try { const q = await fetch(SYNC.API + '/repos/' + r, {headers: {Authorization: 'Bearer ' + token}}); if (q.status === 401) throw '密鑰無效或已過期。'; if (q.status === 404) throw '找不到倉庫。請檢查名稱，以及這個密鑰有沒有勾選 ' + r + '。'; if (!q.ok) throw 'GitHub 回應錯誤 ' + q.status; const j = await q.json(); if (j.private === false) throw '這個倉庫是公開的，任何人都看得到你的行程。請先在 GitHub 改為 Private。'; SYNC.setCfg({repo: r, token, branch: j.default_branch}); openSettings(); SYNC.run(); } catch (x) { err.textContent = typeof x === 'string' ? x : '暫時連不上 GitHub。'; }
  };
  const holRow = i => { const d = h('button', {class: 'dot', style: 'background:' + holCol(i), 'aria-label': HOL[i][0] + '假期顏色', onclick: () => modal(done => [h('h3', {}, HOL[i][0] + '假期顏色'), h('div', {class: 'mg'}, COLORS.map((x, k) => h('button', {style: `background:${x};height:44px`, 'aria-label': '顏色 ' + (k + 1), onclick: () => { setPref('hc' + i, k); d.style.background = x; render(); done(); }})))])}); return h('div', {class: 'f'}, d, h('span', {class: 'l'}, `${HOL[i][1]}  ${HOL[i][0]}法定假期`), h('input', {type: 'checkbox', class: 'sw', checked: holOn(i), 'aria-label': HOL[i][0] + '假期', onchange: e => { setPref('hol' + i, e.target.checked); render(); }})); };
  const seg = h('div', {class: 'seg'}, ['星期日', '星期一'].map((t, i) => h('button', {class: (PREF.first || 0) === i ? 'on' : '', onclick: e => { setPref('first', i); [...seg.children].forEach((b, k) => b.classList.toggle('on', k === i)); render(); }}, t)));
  const trash = [...LOC.deleted.values()].filter(d => d.event && Date.now() - d.at < TRASH_DAYS * DAY).sort((a, b) => b.at - a.at);
  scr('settings').replaceChildren(bar('設定'), h('div', {class: 'scroll'},
    sec('與手機自動同步'), h('div', {class: 'note', id: 'sst'}), c.token ? null : h('ol', {class: 'st'}, h('li', {}, h('a', {href: 'https://github.com/new?name=timelog-data&visibility=private', target: '_blank', rel: 'noopener'}, '建立私人倉庫 timelog-data'), '，選 Private。'), h('li', {}, h('a', {href: 'https://github.com/settings/personal-access-tokens', target: '_blank', rel: 'noopener'}, '開啟密鑰頁'), '：編輯現有密鑰，在 Repository access 加勾 timelog-data（或另建一個，Contents 設 Read and write）。'), h('li', {}, '把密鑰貼在下面；手機「設定 → 雲端同步」也貼同一個。')),
    h('div', {class: 'pad'}, repo, tok), err, sb.token && !c.token ? btn('使用拾存在這台電腦的密鑰', () => save(sb.token), 'p') : null, btn(c.token ? '儲存並立即同步' : '儲存並同步', () => save(), sb.token && !c.token ? '' : 'p'),
    c.token ? btn('從這台裝置登出', async () => { const dirty = [...LOC.events.values()].filter(e => e.base !== e.updated).length; if (!await ask(`會移除這個瀏覽器內的密鑰和行程。雲端和手機不受影響。${dirty ? `\n\n注意：有 ${dirty} 項未同步，登出後會失去。` : ''}`, '登出', true)) return; localStorage.removeItem('tlSync'); for (const s of ['events', 'deleted', 'media', 'kv']) await idb(s, x => x.clear()); location.reload(); }, 'd') : null,
    sec('匯出／匯入'), note('匯入前會先讓你預覽，並按 UID 比對，已有的不會重複。也可以把檔案直接拖進這個頁面。'), btn('匯出 .ics（Google／Apple／Outlook）', openExport), btn('匯出 .json 完整備份（含附件）', exportJSON), file,
    sec(`最近刪除（${trash.length}）`), trash.length ? trash.slice(0, 50).map(d => { const e = normEvent(d.event); return h('div', {class: 'f'}, h('span', {class: 'st', style: 'width:5px;height:34px;border-radius:3px;background:' + col(e.color)}), h('span', {class: 'l', style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap'}, dispTitle(e), h('small', {class: 'note', style: 'display:block;padding:0'}, `${fD(e.start)} · ${fMD(d.at)} 刪除`)), h('button', {class: 'pill', onclick: async () => { await saveEvent(e); toast('已還原'); openSettings(); render(); }}, '還原')); }) : note(`刪除的事項會保留 ${TRASH_DAYS} 天。`),
    sec('提醒'), h('label', {class: 'f'}, h('span', {class: 'l'}, '網頁開著時彈出提醒'), h('input', {type: 'checkbox', class: 'sw', checked: !!PREF.notify && self.Notification?.permission === 'granted', onchange: async e => { if (e.target.checked) { const p = self.Notification ? await Notification.requestPermission() : 'denied'; if (p !== 'granted') { e.target.checked = false; toast('瀏覽器未允許通知'); } } setPref('notify', e.target.checked); planRem(); }})), note('網頁關閉後不會提醒，可靠的提醒請用手機版。'),
    sec('法定假期（點色點換顏色）'), [0, 1, 2].map(holRow), note('已內建 2026–2027 官方公佈假期，台灣包括補假。'), sec('每週開始於'), seg, sec('顏色標籤名稱'), COLORS.map((x, i) => h('div', {class: 'f'}, h('span', {class: 'dot', style: 'background:' + x}), h('input', {class: 'inp', value: label(i), placeholder: DEFAULT_LABELS[i], 'aria-label': `顏色 ${i + 1} 名稱`, onchange: e => { const l = [...LOC.labels]; l[i] = e.target.value.trim() || DEFAULT_LABELS[i]; e.target.value = l[i]; saveLabelsLocal(l); render(); }}))),
    note(h('span', {style: 'display:block;text-align:center;padding-top:20px'}, `時記曆 網頁版 ${VERSION}`))));
  syncUI(); show('settings');
}
function syncUI() { const c = SYNC.cfg(), b = $('#sy'); b.textContent = c.token ? SYNC.state || '同步中…' : '設定同步'; b.classList.toggle('bad', SYNC.bad); const s = $('#sst'); if (s) s.textContent = c.token ? `狀態：${SYNC.state}。${SYNC.state === '密鑰欠寫入權限' ? '請在 GitHub 編輯這個密鑰，把 Contents 設為 Read and write。' : ''}${SYNC.detail ? ' ' + SYNC.detail : ''}` : '手機和網頁共用你的 GitHub 私人倉庫，離線也能用，連線後自動合併。只需設定一次。'; }

/* ---------- 提醒（頁面開著時） ---------- */
let remT; function planRem() { clearTimeout(remT); if (!PREF.notify || self.Notification?.permission !== 'granted') return; const now = Date.now(); let best = null; for (const e of LOC.events.values()) { const r = nextReminder(e, now); if (r && (!best || r.at < best.at)) best = {...r, e}; } remT = setTimeout(async () => { if (best && Date.now() >= best.at - 500) { const e = LOC.events.get(best.e.uid); if (e) (await navigator.serviceWorker?.ready)?.showNotification(dispTitle(e), {body: `${fMD(best.s)} ${e.allDay ? '全日' : fT(best.s)}${e.location ? ' · ' + e.location : ''}`, icon: 'icon-192.png', tag: e.uid + best.s}); } planRem(); }, best ? Math.min(best.at - now, 3600000) : 3600000); }

/* ---------- 啟動 ---------- */
(async () => {
  buildMain(); $('#scrim').onclick = goBack;
  try { await loadLocal(); } catch (e) { $('#daylist').replaceChildren(h('div', {class: 'empty'}, '這個瀏覽器不允許儲存資料（可能是無痕模式），請用一般視窗開啟。')); render(); layout(); return; }
  render(); layout(); desk.addEventListener('change', () => { layout(); render(); });
  SYNC.onState = syncUI; SYNC.onData = () => { refresh(); planRem(); }; SYNC.onConflict = n => toast(`有 ${n} 項在兩邊都改過，已保留「衝突副本」`); syncUI(); SYNC.run(); planRem();
  setInterval(() => { if (!document.hidden) SYNC.run(); }, 20000); addEventListener('online', () => SYNC.run()); document.addEventListener('visibilitychange', () => { if (!document.hidden) { rereadLocal().then(() => SYNC.run()); render(); } });
  addEventListener('keydown', e => { if ($('.bg,.vw')) return; if (e.key === 'Escape') return goBack(); if (stack.length || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return; if (e.key === 'ArrowLeft') move(-1); if (e.key === 'ArrowRight') move(1); if (e.key === 'n') { e.preventDefault(); openEd(null, S.sel); } if (e.key === '/') { e.preventDefault(); openSearch(); } });
  addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f && !$('.bg') && stack.at(-1) !== 'editor') importFile(f); });
  if (new URLSearchParams(location.search).get('new')) { history.replaceState(null, '', './'); openEd(null, S.sel); }
  if ('launchQueue' in window) launchQueue.setConsumer(async p => { if (p.files?.length) importFile(await p.files[0].getFile()); });
  navigator.storage?.persist?.(); if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(e => console.warn(e));
})();
