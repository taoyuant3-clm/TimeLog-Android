/* 本機資料庫（IndexedDB）與 GitHub 私人倉庫同步。畫面只讀寫本機，離線照常使用；連線後自動合併。 */
const LOC = {events: new Map(), deleted: new Map(), labels: null, labelsUpdated: 0};
const DEFAULT_LABELS = ['重要', '工作', '會議', '私人', '家庭', '健康', '出差', '地盤', '旅行', '生日', '財務', '其他'];
let dbp;
const openDb = () => dbp ||= new Promise((ok, no) => { const r = indexedDB.open('timelog', 1); r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('events', {keyPath: 'uid'}); d.createObjectStore('deleted', {keyPath: 'uid'}); d.createObjectStore('media'); d.createObjectStore('kv'); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function idb(store, f) { const d = await openDb(); return new Promise((ok, no) => { const t = d.transaction(store, 'readwrite'), q = f(t.objectStore(store)); t.oncomplete = () => ok(q && 'result' in q ? q.result : undefined); t.onerror = t.onabort = () => no(t.error); }); }
async function loadLocal() {
  LOC.events = new Map((await idb('events', s => s.getAll())).map(e => [e.uid, e]));
  LOC.deleted = new Map((await idb('deleted', s => s.getAll())).map(d => [d.uid, d]));
  LOC.labels = await idb('kv', s => s.get('labels')) || [...DEFAULT_LABELS]; LOC.labelsUpdated = await idb('kv', s => s.get('labelsUpdated')) || 0;
}
/** 儲存一項。seen = 開始編輯時的 updated；期間若被同步改過，先把那個版本留作衝突副本。 */
async function saveEvent(e, seen) {
  const old = LOC.events.get(e.uid), now = Date.now();
  if (old && seen != null && old.updated !== seen && !sameContent(old, e)) { const c = conflictCopy(old); await putLocal(c); SYNC.onConflict(1); }
  const dead = LOC.deleted.get(e.uid);
  const n = {...normEvent(e), updated: Math.max(now, (old?.updated || dead?.at || 0) + 1), base: old ? old.base ?? null : dead?.base ?? null};
  if (dead) { LOC.deleted.delete(e.uid); await idb('deleted', s => s.delete(e.uid)); }
  await putLocal(n); SYNC.soon(); return n;
}
async function putLocal(e) { LOC.events.set(e.uid, e); await idb('events', s => s.put(e)); }
/** 軟刪除：內容留在「最近刪除」90 天 */
async function removeEvent(uid) {
  const e = LOC.events.get(uid); if (!e) return;
  const d = {uid, at: Math.max(Date.now(), e.updated + 1), base: e.base ?? null, event: pub(e)};
  LOC.events.delete(uid); LOC.deleted.set(uid, d);
  await idb('deleted', s => s.put(d)); await idb('events', s => s.delete(uid)); SYNC.soon();
}
async function saveLabelsLocal(l) { LOC.labels = l; LOC.labelsUpdated = Math.max(Date.now(), LOC.labelsUpdated + 1); await idb('kv', s => { s.put(l, 'labels'); s.put(LOC.labelsUpdated, 'labelsUpdated'); }); SYNC.soon(); }

const SYNC = {
  API: 'https://api.github.com', state: '', bad: false, detail: '', running: false, again: false, head: '', dirty: true, timer: 0, okAt: 0, sha: null,
  onState() { }, onData() { }, onConflict() { },
  cfg() { try { return JSON.parse(localStorage.tlSync || '{}'); } catch { return {}; } },
  setCfg(c) { localStorage.tlSync = JSON.stringify(c); this.head = ''; this.dirty = true; },
  set(t, bad) { this.state = t; this.bad = !!bad; this.onState(); },
  soon() { this.dirty = true; clearTimeout(this.timer); this.timer = setTimeout(() => this.run(), 1200); },
  async gh(m, path, body, raw) {
    const c = this.cfg(), r = await fetch(this.API + (path === '/graphql' ? path : '/repos/' + c.repo + path), {method: m, cache: 'no-store', headers: {Authorization: 'Bearer ' + c.token, Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(body ? {'Content-Type': 'application/json'} : {})}, body: body ? JSON.stringify(body) : undefined});
    if (!r.ok) { const e = new Error(await r.text().catch(() => '')); e.status = r.status; e.step = m + ' ' + path.split('?')[0]; throw e; }
    return r;
  },
  async getHead() {
    const c = this.cfg(); if (!c.branch) { c.branch = (await (await this.gh('GET', '')).json()).default_branch || 'main'; localStorage.tlSync = JSON.stringify(c); }
    for (let k = 0; ; k++) try { return (await (await this.gh('GET', '/git/ref/heads/' + c.branch)).json()).object.sha; } catch (e) {
      if (k > 3 || ![404, 409].includes(e.status)) throw e;
      if (k) { await sleep(1500); continue; }
      await this.gh('PUT', '/contents/README.md', {message: '建立時記曆同步倉庫', content: await b64(new Blob(['# 時記曆同步資料\n由時記曆 App、網頁版和 API 寫入。API 說明：https://github.com/taoyuant3-clm/TimeLog-Android/blob/main/api/README.md\n']))});
    }
  },
  async commit(head, msg, files) {
    try { return await this.gql(head, msg, files); } catch (e) { if (!([499, 408, 413].includes(e.status) || e.status >= 500)) throw e; }
    if (files.length > 1) { const m = files.length >> 1; return this.commit(await this.commit(head, msg, files.slice(0, m)), msg, files.slice(m)); }
    return this.putOne(head, msg, files[0]);
  },
  async putOne(head, msg, f) {
    try { const k = (await (await this.gh('PUT', '/contents/' + f.path, {message: msg, branch: this.cfg().branch, content: f.contents, ...(f.path === 'data.json' && this.sha ? {sha: this.sha} : {})})).json()).commit; if (k.parents?.[0]?.sha !== head) throw new Stale(); return k.sha; }
    catch (e) { if ([409, 422].includes(e.status)) throw new Stale(); throw e; }
  },
  async gql(head, msg, files) {
    const c = this.cfg(), r = await (await this.gh('POST', '/graphql', {query: 'mutation($i:CreateCommitOnBranchInput!){createCommitOnBranch(input:$i){commit{oid}}}', variables: {i: {branch: {repositoryNameWithOwner: c.repo, branchName: c.branch}, message: {headline: msg}, expectedHeadOid: head, fileChanges: {additions: files}}}})).json(), e = r.errors?.[0];
    if (e) { if (e.type === 'STALE_DATA' || /expectedHeadOid|Expected branch to point to/.test(e.message)) throw new Stale(); const x = new Error(e.message); x.step = 'commit'; x.status = {FORBIDDEN: 403, NOT_FOUND: 404, RATE_LIMITED: 429}[e.type] || 422; throw x; }
    return r.data.createCommitOnBranch.commit.oid;
  },
  async pushMedia(head) {
    const used = new Set(); for (const e of LOC.events.values()) for (const a of e.atts) used.add(a.path);
    const keys = []; await idb('media', s => { const q = s.openCursor(); q.onsuccess = () => { const c = q.result; if (c) { if (c.value.pending && used.has(c.key)) keys.push(c.key); c.continue(); } }; });
    if (!keys.length) return head;
    const have = new Set((await (await this.gh('GET', `/git/trees/${head}?recursive=1`)).json()).tree.map(t => t.path)); let batch = [], size = 0, n = 0;
    const clean = async ps => { for (const p of ps) { const m = await idb('media', s => s.get(p)); if (m) await idb('media', s => s.put({b: m.b}, p)); } };
    const flush = async () => { if (batch.length) { head = await this.commit(head, '同步附件（網頁）', batch); await clean(batch.map(f => f.path.slice(4))); batch = []; size = 0; } };
    for (const p of keys) {
      this.set(`上傳附件 ${++n}/${keys.length}`); if (have.has('att/' + p)) { await clean([p]); continue; }
      const m = await idb('media', s => s.get(p));
      if (m.b.size > PART) { // 大檔切塊，斷線或重開後由未傳的一塊繼續
        await flush(); const N = Math.ceil(m.b.size / PART);
        for (let i = 0; i < N; i++) { const path = partName(p, i + 1, N); if (have.has(path)) continue; if (this.dirty) throw new Stale(); this.set(`上傳附件 ${n}/${keys.length}（${Math.floor(100 * i / N)}%）`); const c = await b64(m.b.slice(i * PART, (i + 1) * PART)); try { head = await this.putOne(head, '同步附件（網頁）', {path, contents: c}); } finally { this.moved = true; } }
        await clean([p]); continue;
      }
      if (m.b.size > 2097152) { await flush(); head = await this.putOne(head, '同步附件（網頁）', {path: 'att/' + p, contents: await b64(m.b)}); await clean([p]); continue; }
      if (size + m.b.size > 614400) await flush(); batch.push({path: 'att/' + p, contents: await b64(m.b)}); size += m.b.size;
    }
    await flush(); return head;
  },
  async cycle() {
    for (let k = 0; k < 12; k++) try {
      let head = await this.getHead(); if (head === this.head && !this.dirty) return;
      this.set('同步中…'); this.dirty = false; this.sha = null; let r = {};
      try { const b = await (await this.gh('GET', '/contents/data.json?ref=' + head, null, true)).arrayBuffer(); this.sha = await blobSha(b); r = JSON.parse(new TextDecoder().decode(b)); } catch (e) { if (e.status !== 404) throw e; }
      if (r.version > 3) throw new Error('雲端資料版本較新，請重新整理網頁更新時記曆');
      const m = mergeSets(LOC, r), changed = m.put.length + m.del.length + m.copies.length;
      for (const c of m.copies) { LOC.events.set(c.uid, c); }
      for (const e of m.put) { LOC.events.set(e.uid, e); LOC.deleted.delete(e.uid); }
      for (const d of m.del) { LOC.deleted.set(d.uid, d); LOC.events.delete(d.uid); }
      if (changed) { await idb('events', s => { [...m.copies, ...m.put].forEach(e => s.put(e)); m.del.forEach(d => s.delete(d.uid)); }); await idb('deleted', s => { m.put.forEach(e => s.delete(e.uid)); m.del.forEach(d => s.put(d)); }); }
      const ru = r.labelsUpdated || 0; let push = m.push;
      if (Array.isArray(r.labels) && ru > LOC.labelsUpdated) { LOC.labels = DEFAULT_LABELS.map((d, i) => String(r.labels[i] || d)); LOC.labelsUpdated = ru; await idb('kv', s => { s.put(LOC.labels, 'labels'); s.put(ru, 'labelsUpdated'); }); this.onData(); }
      else if (ru < LOC.labelsUpdated || !r.labels) push = true;
      if (changed) this.onData(); if (m.copies.length) this.onConflict(m.copies.length);
      if (push) head = await this.commit(head, '同步行程（網頁）', [{path: 'data.json', contents: await b64(new Blob([serialize(m.events, m.deleted, LOC.labels, LOC.labelsUpdated)]))}]);
      const eb = [], dbx = []; // 已與雲端一致：記下 base
      for (const [u, t] of m.done) { const e = LOC.events.get(u), d = LOC.deleted.get(u); if (e && e.updated === t && e.base !== t) { const n = {...e, base: t}; LOC.events.set(u, n); eb.push(n); } else if (d && d.at === t && d.base !== t) { const n = {...d, base: t}; LOC.deleted.set(u, n); dbx.push(n); } }
      if (eb.length) await idb('events', s => eb.forEach(e => s.put(e))); if (dbx.length) await idb('deleted', s => dbx.forEach(d => s.put(d)));
      head = await this.pushMedia(head); if (this.head !== head && failed.size) { failed.clear(); this.onData(); }
      this.head = head; if (this.dirty) continue; return;
    } catch (e) { this.dirty = true; if (!(e instanceof Stale)) throw e; if (this.moved) { this.moved = false; k = 0; } await sleep(400 + Math.random() * 1200); }
    throw new Error('其他裝置正在同步，稍後再試');
  },
  async run() {
    if (!this.cfg().token) return this.set('設定同步'); if (this.running) { this.again = true; return; }
    this.running = true;
    try { await (navigator.locks ? navigator.locks.request('timelog-sync', async () => { await rereadLocal(); await this.cycle(); }) : this.cycle()); this.okAt = Date.now(); this.detail = ''; const d = new Date(this.okAt); this.set(`已同步 ${p2(d.getHours())}:${p2(d.getMinutes())}`); }
    catch (e) {
      let s = e.status, msg = e.message || ''; try { msg = JSON.parse(msg).message || msg; } catch { }
      if (s === 404 || s === 403 && /not accessible/.test(msg)) try { await this.gh('GET', ''); s = 'perm'; } catch (x) { s = x.status || s; }
      this.detail = e.status ? `GitHub 回應：${e.status} ${msg.slice(0, 140)}（${e.step || ''}）` : msg.slice(0, 160);
      const off = e instanceof TypeError; this.set(s === 401 ? '密鑰無效或過期' : s === 'perm' ? '密鑰欠寫入權限' : s === 404 ? '找不到倉庫' : s === 403 || s === 429 ? 'GitHub 限次' : off ? '離線' : '同步未完成', !off); if (!off) console.warn(e);
    }
    this.running = false; if (this.again) { this.again = false; this.run(); }
  }
};
class Stale extends Error { }
/* 超過 PART 的附件存成 att/<檔名>.parts/001of012 */
const PART = 8 << 20, MAX_ATT = 1024 * 1048576, partName = (p, i, n) => `att/${p}.parts/${String(i).padStart(3, '0')}of${String(n).padStart(3, '0')}`;
/* 同一瀏覽器開了兩個分頁時，先讀回另一個分頁存下的改動 */
async function rereadLocal() {
  let n = 0; const ev = await idb('events', s => s.getAll()), del = await idb('deleted', s => s.getAll());
  for (const d of del) { const e = LOC.events.get(d.uid), o = LOC.deleted.get(d.uid); if (e ? d.at > e.updated : !o || o.at < d.at || o.base !== d.base) { LOC.events.delete(d.uid); LOC.deleted.set(d.uid, d); n++; } }
  for (const e of ev) { const o = LOC.events.get(e.uid), d = LOC.deleted.get(e.uid); if (d ? e.updated > d.at : !o || o.updated < e.updated || o.updated === e.updated && o.base !== e.base) { LOC.events.set(e.uid, e); LOC.deleted.delete(e.uid); n++; } }
  if (n) SYNC.onData();
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const b64 = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = () => no(r.error); r.readAsDataURL(b); });
const unb64 = (s, type) => { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < u.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u], {type}); };
async function blobSha(b) { const d = new Uint8Array(await crypto.subtle.digest('SHA-1', await new Blob([`blob ${b.byteLength}\0`, b]).arrayBuffer())); return [...d].map(x => p2(x.toString(16))).join(''); }
/* ---------- 附件 ---------- */
const urls = new Map(), failed = new Set();
async function attBlob(a) {
  const m = await idb('media', s => s.get(a.path)); if (m) return m.b;
  if (!SYNC.cfg().token || !okPath(a.path)) throw new Error('附件還未同步到這台裝置');
  const get = async p => (await SYNC.gh('GET', '/contents/' + p, null, true)).blob(); let raw;
  try { raw = [await get('att/' + encodeURIComponent(a.path))]; } catch (e) {
    if (e.status !== 404) throw e;
    const l = (await (await SYNC.gh('GET', `/contents/att/${encodeURIComponent(a.path)}.parts`)).json()).map(x => x.name).filter(x => /^\d+of\d+$/.test(x)), N = +(l[0] || '').split('of')[1];
    if (!N || l.length < N) throw new Error('附件還在上傳中'); raw = [];
    for (let i = 1; i <= N; i++) { attBlob.on?.(Math.floor(100 * (i - 1) / N)); raw.push(await get(partName(a.path, i, N))); }
  }
  const b = new Blob(raw, {type: a.mime || ''});
  await idb('media', s => s.put({b}, a.path)); return b;
}
function attUrl(a) { if (!urls.has(a.path)) urls.set(a.path, attBlob(a).then(b => URL.createObjectURL(b)).catch(e => { urls.delete(a.path); failed.add(a.path); throw e; })); return urls.get(a.path); }
async function addMedia(blob, name) { const i = name.lastIndexOf('.'), x = i > 0 && /^[A-Za-z0-9]{1,7}$/.test(name.slice(i + 1)) ? name.slice(i).toLowerCase() : '', path = newUid() + x; await idb('media', s => s.put({b: blob, pending: 1}, path)); return path; }
