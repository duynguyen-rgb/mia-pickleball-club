/* Trang Ghi thử (thành viên đăng nhập để xem; admin mới được ghi): ngân hàng trận ghép sẵn, nhập kết quả không theo thứ tự, thành viên + bậc, hoàn thành giai đoạn ghi thử.
 * Đọc/ghi Google Sheet qua PB (assets/js). Kết quả nhập xong tự lưu lên hệ thống sau 1,5 giây. */
let M = null, loadErr = '';
const BRAND = '<div class="brand"><img src="assets/logo-chu.svg" alt="MIA.vn"><span>PICKLEBALL CLUB</span></div>';
const isAdm = () => PB.adminView();
let tab = PB.ls.get('pb_trial_tab') || 'today';
let me = PB.me(), picking = false, mineOnly = PB.ls.get('pb_thu_mine') === '1';
let PRIV = null;   // tên đầy đủ + giới tính + trạng thái mã: chỉ admin tải, không lưu trên máy
const genderOf = (p) => (PRIV && PRIV[p] && PRIV[p].gender) || (M && M.byName[p] && M.byName[p].gender) || '';
async function loadPrivate() {
  if (!isAdm()) return;
  try { const r = await PB.post({ action: 'members_private' }); PRIV = {}; r.members.forEach((m) => { PRIV[m.nickname] = { full_name: m.full_name || '', gender: m.gender || '', has_pin: !!m.has_pin, is_admin: !!m.is_admin }; }); if (tab === 'members') render(); }
  catch (e) { if (/admin/i.test(String(e.message))) { PB.setAdmin(false); render(); } }
}
const isMine = (m) => !!me && (m.A.includes(me) || m.B.includes(me));
const nm = (p) => (p === me ? `<span class="meN">${esc(p)}</span>` : esc(p));
let SID = '', choices = [], T = null;          // T: trạng thái buổi đang nhập
let sync = { st: 'idle', msg: '' }, saveTimer = 0, saving = null, preview = null;

const W_PT = 40, W_OT = 6, W_BAL = 0.4, W_CNT = 25;
/* Ghi thử cần cả trận ngang tài lẫn trận lệch để đo hệ số C: khoảng 30% trận cố ý lệch 1 bậc mỗi đội (tổng 2 đội chênh ~200 điểm) */
const UNEVEN_SHARE = 0.3, UNEVEN_GAP = 200, UNEVEN_MIN = 150, W_UNEV = 0.6;
const TIERP = { A: 1050, B: 1000, C: 900, D: 800, E: 700 };
const { $, esc } = PB.ui;
const store = PB.ls, pad = PB.pad;
const DOW = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const DOW_LONG = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const pk = (a, b) => (a < b ? a + '|' + b : b + '|' + a);
const dm = (sid) => sid.slice(8, 10) + '/' + sid.slice(5, 7);
const fmt1 = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1).replace('.', ',');
function check(sa, sb) {
  if (sa === '' || sb === '') return { s: 'todo' };
  const a = +sa, b = +sb;
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0) return { s: 'bad', why: 'điểm phải là số' };
  if (a === b) return { s: 'bad', why: 'không có hòa' };
  const w = Math.max(a, b), l = Math.min(a, b);
  if (w < 11) return { s: 'bad', why: 'chưa đội nào chạm 11' };
  if (w === 11 && l > 9) return { s: 'bad', why: `${w}–${l}: phải hơn 2 điểm` };
  if (w > 11 && w - l !== 2) return { s: 'bad', why: `${w}–${l}: quá 11 thì phải cách đúng 2 điểm` };
  return { s: 'ok' };
}

/* ================= dữ liệu buổi đang nhập ================= */
function sessionChoices() {
  const cur = PB.nextSession(M.P, new Date(), 2), out = [cur.date], d = new Date(cur.date);
  while (out.length < 4) { d.setDate(d.getDate() - 1); if (M.P.days.includes(d.getDay())) out.push(new Date(d)); }
  return out.filter((x) => M.P.phaseOf(PB.sidOf(x)) === 'trial');
}
function loadSession(sid) {
  SID = sid;
  const key = 'pb_trial_' + sid.replace(/-/g, '');
  const s = M.sessions[sid];
  const srv = (s ? s.matches : []).map((m) => ({ id: m.id, A: m.A.slice(), B: m.B.slice(), sa: m.sa === null ? '' : String(m.sa), sb: m.sb === null ? '' : String(m.sb) }));
  const going = s ? Object.entries(s.attendance).filter(([, v]) => v === 'going' || v === 'present').map(([n]) => n) : [];
  let local = null;
  try { local = JSON.parse(store.get(key)); } catch (e) {}
  T = { key, closed: !!M.trial.closedAt, present: [], live: [], done: srv, dirty: false, base: Object.fromEntries(srv.map((m) => [m.id, sigOf(m)])) };
  if (local) {
    T.present = local.present || [];
    T.order = local.order || [];
    if (local.dirty && !T.closed) { T.done = local.done; T.dirty = true; T.base = local.base || {}; }
  }
  const played = new Set(T.done.flatMap((m) => [...m.A, ...m.B]));
  T.present = M.names.filter((n) => T.present.includes(n) || (!local && going.includes(n)) || played.has(n) || (local && going.includes(n) && !(local.removed || []).includes(n)));
  T.removed = (local && local.removed) || [];
  if (!T.order) T.order = [];
  persist();
}
const sigOf = (m) => [m.A.join('+'), m.B.join('+'), m.sa, m.sb].join('|');
const persist = () => store.set(T.key, JSON.stringify(T));
const saveResults = () => {
  T.dirty = true; persist(); sync = { st: 'pending', msg: '' }; showSync();
  clearTimeout(saveTimer); saveTimer = setTimeout(pushNow, 1500);
};
async function pushNow() {
  clearTimeout(saveTimer);
  if (!T || !T.dirty) return true;
  if (saving) { await saving.catch(() => {}); if (!T.dirty) return true; }
  sync = { st: 'saving', msg: '' }; showSync();
  const snap = JSON.stringify(T.done);
  /* chỉ gửi trận mình vừa thêm/sửa/xoá: nhiều admin nhập cùng lúc không ghi đè nhau */
  const base = T.base || {}, sent = T.done.map((m, i) => ({ m, i })).filter((x) => base[x.m.id] !== sigOf(x.m));
  const gone = Object.keys(base).filter((id) => !T.done.some((m) => m.id === id));
  const body = { action: 'save_matches', merge: true, remove: gone, session: { session_id: SID, phase: 'trial', courts: '' },
    matches: sent.map(({ m, i }) => ({ match_id: m.id, round_no: i + 1, court_no: '', a1: m.A[0], a2: m.A[1], b1: m.B[0], b2: m.B[1],
      score_a: check(m.sa, m.sb).s === 'ok' ? +m.sa : '', score_b: check(m.sa, m.sb).s === 'ok' ? +m.sb : '', status: check(m.sa, m.sb).s === 'ok' ? 'played' : 'planned' })) };
  saving = PB.post(body);
  try {
    await saving;
    T.base = T.base || {}; sent.forEach(({ m }) => { T.base[m.id] = sigOf(JSON.parse(snap).find((x) => x.id === m.id) || m); }); gone.forEach((id) => { delete T.base[id]; });
    if (JSON.stringify(T.done) === snap) { T.dirty = false; persist(); softRefresh(true); } else persist();
    sync = { st: T.dirty ? 'pending' : 'saved', msg: '' }; showSync();
    if (T.dirty) saveTimer = setTimeout(pushNow, 800);
    return !T.dirty;
  } catch (e) {
    const msg = String(e.message || e);
    if (/admin/i.test(msg)) { PB.setAdmin(false); render(); }
    sync = { st: 'error', msg }; showSync();
    return false;
  } finally { saving = null; }
}
function showSync() {
  const el = $('#sync'); if (!el) return;
  const t = sync.st === 'error' ? 'Chưa lưu được lên hệ thống: ' + sync.msg : '';   // chỉ báo khi lỗi
  el.textContent = t;
  el.style.color = sync.st === 'saved' ? 'var(--ok)' : sync.st === 'error' ? 'var(--bad)' : 'var(--sub)';
  if (sync.st === 'error') {
    el.innerHTML = esc(t) + ' · <button type="button" id="retry" style="border:0;background:none;color:inherit;text-decoration:underline;font:inherit;padding:4px">thử lại</button>';
    $('#retry').onclick = () => { T.dirty = true; pushNow(); };
  }
}
addEventListener('beforeunload', (e) => { if (T && T.dirty) { pushNow(); e.preventDefault(); e.returnValue = ''; } });

/* ================= số liệu ghi thử (gồm cả kết quả vừa nhập chưa tải lại) ================= */
function trialStats() {
  const games = {}, partners = {}, opp = {}, pc = {};
  M.names.forEach((n) => { games[n] = 0; partners[n] = new Set(); });
  const list = M.trial.played.filter((m) => m.sid !== SID).map((m) => ({ A: m.A, B: m.B }))
    .concat((T ? T.done : []).filter((m) => check(m.sa, m.sb).s === 'ok'));
  list.forEach((m) => {
    [m.A, m.B].forEach((t) => t.forEach((p, i) => { if (games[p] === undefined) return; games[p]++; partners[p].add(t[1 - i]); }));
    pc[pk(...m.A)] = (pc[pk(...m.A)] || 0) + 1; pc[pk(...m.B)] = (pc[pk(...m.B)] || 0) + 1;
    m.A.forEach((x) => m.B.forEach((y) => { opp[pk(x, y)] = (opp[pk(x, y)] || 0) + 1; }));
  });
  const P = M.P, target = Math.max(P.trialTarget, 2 * M.names.length);
  const ok = M.names.filter((n) => games[n] >= P.trialMinMatches && partners[n].size >= P.trialMinPartners);
  const need = Math.ceil(P.trialShare * M.names.length);
  return { list, games, partners, pc, opp, total: list.length, target, ok: ok.length, need, done: list.length >= target && ok.length >= need };
}
const usedIds = () => new Set([...M.trial.played.map((m) => m.id), ...(T ? T.done.map((m) => m.id) : [])]);

/* ================= ghép trận (ngân hàng trận ghép sẵn) ================= */
function rand(seed) { return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function combos(arr, k) { const out = []; const go = (s, acc) => { if (acc.length === k) { out.push(acc.slice()); return; } for (let i = s; i < arr.length; i++) { acc.push(arr[i]); go(i + 1, acc); acc.pop(); } }; go(0, []); return out; }
/* Ghép n trận cho nhóm người `pool` (mặc định cả CLB), tính tiếp từ lịch sử + các trận ghép sẵn còn giữ lại. */
function generate(n, pool, keep) {
  const st = trialStats(), r = rand(Date.now() & 0xffffff);
  const cnt = {}, pc = Object.assign({}, st.pc), opp = Object.assign({}, st.opp), part = {};
  M.names.forEach((p) => { cnt[p] = st.games[p]; part[p] = new Set(st.partners[p]); });
  (keep || []).forEach((m) => {
    [...m.A, ...m.B].forEach((p) => { if (cnt[p] !== undefined) cnt[p]++; });
    pc[pk(...m.A)] = (pc[pk(...m.A)] || 0) + 1; pc[pk(...m.B)] = (pc[pk(...m.B)] || 0) + 1;
    m.A.forEach((x) => m.B.forEach((y) => { opp[pk(x, y)] = (opp[pk(x, y)] || 0) + 1; }));
    [m.A, m.B].forEach((t) => { part[t[0]] && part[t[0]].add(t[1]); part[t[1]] && part[t[1]].add(t[0]); });
  });
  const people = (pool || M.names).filter((p) => cnt[p] !== undefined);
  if (people.length < 4) return [];
  const tier = (p) => (M.P.tier || TIERP)[M.byName[p].tier] || TIERP[M.byName[p].tier] || 1000;
  const gapOf = (A, B) => Math.abs(tier(A[0]) + tier(A[1]) - tier(B[0]) - tier(B[1]));
  const known = (m) => [...m.A, ...m.B].every((p) => M.byName[p]);
  let unevenN = 0, totalN = 0;
  M.matches.filter((m) => m.played && M.sessions[m.sid] && M.sessions[m.sid].phase === 'trial').concat(keep || []).filter(known)
    .forEach((m) => { totalN++; if (gapOf(m.A, m.B) >= UNEVEN_MIN) unevenN++; });
  const stamp = Date.now().toString(36), out = [];
  for (let k = 0; k < n; k++) {
    const order = people.slice().sort((a, b) => cnt[a] - cnt[b] || r() - 0.5);
    const cand = order.slice(0, Math.min(order.length, 8)), lo = cnt[order[0]];
    const wantUneven = unevenN < UNEVEN_SHARE * (totalN + 1);
    let best = null, bestC = Infinity;
    combos(cand, 4).forEach((q) => {
      const base = q.reduce((t, p) => t + W_CNT * (cnt[p] - lo), 0);
      [[[q[0], q[1]], [q[2], q[3]]], [[q[0], q[2]], [q[1], q[3]]], [[q[0], q[3]], [q[1], q[2]]]].forEach(([A, B]) => {
        let c = base + W_PT * ((pc[pk(...A)] || 0) + (pc[pk(...B)] || 0));
        A.forEach((x) => B.forEach((y) => { c += W_OT * (opp[pk(x, y)] || 0); }));
        c += wantUneven ? W_UNEV * Math.abs(gapOf(A, B) - UNEVEN_GAP) / 2 : W_BAL * gapOf(A, B) / 2;
        if ([...A, ...B].every((p) => genderOf(p))) { const f = (t) => t.filter((p) => genderOf(p) === 'Nữ').length; c += 30 * Math.abs(f(A) - f(B)); }
        [A, B].forEach((t) => { if (part[t[0]].size < M.P.trialMinPartners && !part[t[0]].has(t[1])) c -= 8; if (part[t[1]].size < M.P.trialMinPartners && !part[t[1]].has(t[0])) c -= 8; });
        c += r() * 1e-3;
        if (c < bestC) { bestC = c; best = [A, B]; }
      });
    });
    const [A, B] = best;
    totalN++; if (gapOf(A, B) >= UNEVEN_MIN) unevenN++;
    [...A, ...B].forEach((p) => cnt[p]++);
    pc[pk(...A)] = (pc[pk(...A)] || 0) + 1; pc[pk(...B)] = (pc[pk(...B)] || 0) + 1;
    A.forEach((x) => B.forEach((y) => { opp[pk(x, y)] = (opp[pk(x, y)] || 0) + 1; }));
    [A, B].forEach((t) => { part[t[0]].add(t[1]); part[t[1]].add(t[0]); });
    out.push({ id: `P${stamp}-${k + 1}`, A: A.slice(), B: B.slice() });
  }
  return out;
}
/* số trận cố định = vị trí trong danh sách ghép sẵn, dùng chung cho mọi mục */
const numOf = (id) => { const i = M.trial.pool.findIndex((x) => x.id === id); return i >= 0 ? i + 1 : 0; };
const numTag = (id) => { const n = numOf(id); return `<span class="num">${n ? '#' + n : '–'}</span>`; };
const liveTag = (id) => (T && T.live.some((x) => x.id === id) ? '<span class="livetag">Đang đánh</span>' : '');
/* nhật ký: ai nhập trận, lúc nào (chỉ admin thấy) */
function whoLog(id) {
  if (!isAdm()) return '';
  const x = M.matches.find((y) => y.id === id); if (!x || !x.by) return '';
  const t = /^\d{4}-\d{2}-\d{2}T(\d{2}:\d{2})/.exec(x.at || '');
  return `<small class="wholog">${esc(x.by)} nhập${t ? ' · ' + t[1] + ' ' + x.at.slice(8, 10) + '/' + x.at.slice(5, 7) : ''}</small>`;
}
function openPool() { const used = usedIds(); return M.trial.pool.filter((x) => !used.has(x.id) && [...x.A, ...x.B].every((p) => M.byName[p])); }
function neededMore() {
  const st = trialStats(), P = M.P;
  const lack = M.names.reduce((t, p) => t + Math.max(0, P.trialMinMatches - st.games[p]), 0);
  return Math.max(st.target - st.total, Math.ceil(lack / 4), 0);
}
async function savePool(list, msg) {
  if (!isAdm()) return askPin(() => savePool(list, msg));
  const used = usedIds(), byId = new Map(list.map((x) => [x.id, x]));
  const played = M.trial.pool.filter((x) => used.has(x.id));
  /* giữ nguyên thứ tự cũ để số trận không nhảy; trận mới thêm vào cuối */
  const all = M.trial.pool.filter((x) => used.has(x.id) || byId.has(x.id)).map((x) => byId.get(x.id) || x)
    .concat(list.filter((x) => !M.trial.pool.some((y) => y.id === x.id)));
  try {
    await PB.post({ action: 'save_pool', pool: all.map((x) => ({ pool_id: x.id, a1: x.A[0], a2: x.A[1], b1: x.B[0], b2: x.B[1] })) });
    M.trial.pool = all.map((x) => ({ ...x, played: played.includes(x) }));
    toast(msg || 'Đã lưu trận ghép sẵn'); render(); refresh();
  } catch (e) { toast('Chưa lưu được: ' + (e.message || e)); }
}

/* ================= ô "của tôi" ================= */
function myCard(st) {
  if (!M.names.length || M.trial.closedAt) return '';
  if (me && !M.byName[me]) me = '';
  if (!me || picking) return `<div class="mycard"><div class="h"><b>Bạn là ai?</b>${me ? '<button class="chg" type="button" id="cancelPick">Thôi</button>' : ''}</div>
    <div class="note" style="margin:4px 0 8px">Chạm tên để xem tiến độ và trận của bạn. Chỉ lưu trên máy này.</div>
    <div class="people" style="padding:0">${M.names.map((n) => `<button class="pchip" type="button" data-me="${esc(n)}">${esc(n)}</button>`).join('')}</div></div>`;
  const P = M.P, g = st.games[me], pt = st.partners[me].size, ok = g >= P.trialMinMatches && pt >= P.trialMinPartners;
  const used = usedIds(), wait = M.trial.pool.filter((x) => !used.has(x.id) && isMine(x)).length;
  return `<div class="mycard"><div class="h"><b>${esc(me)}</b><span class="tagx">Bậc ${M.byName[me].tier}</span>${ok ? '<span class="tagx ok">✓ Đủ điều kiện</span>' : ''}</div>
    <div class="my3"><div><b style="color:${g >= P.trialMinMatches ? 'var(--ok)' : 'inherit'}">${g}/${P.trialMinMatches}</b><small>trận đã đánh</small></div>
      <div><b style="color:${pt >= P.trialMinPartners ? 'var(--ok)' : 'inherit'}">${pt}/${P.trialMinPartners}</b><small>đồng đội</small></div>
      <div><b>${wait}</b><small>trận đang chờ</small></div></div></div>`;
}

/* ================= vẽ ================= */
function render() {
  if (!M) {
    $('#app').innerHTML = `${BRAND}<div class="empty" style="margin:18px 16px">${loadErr ? 'Chưa tải được dữ liệu. Kiểm tra mạng rồi tải lại trang.' : 'Đang tải dữ liệu…'}</div>`;
    $('#dock').style.display = 'none'; return;
  }
  const st = trialStats(), closedAt = M.trial.closedAt;
  if (tab === 'members' && M.names.length) tab = 'today';
  if (!M.names.length) tab = 'members';
  $('#app').innerHTML = `
    ${BRAND}
    <header><div><h1>Ghi thử</h1></div></header>
    ${tab === 'today' ? myCard(st) : ''}
    <div class="tabs4" role="group" aria-label="Mục">
      ${[['today', 'Hôm nay'], ['pool', 'Lịch trận'], ['close', 'Tiến độ']].map(([k, l]) => `<button type="button" data-tab="${k}" aria-pressed="${tab === k}">${l}</button>`).join('')}
    </div>
    <div class="meta" id="sync" style="margin:6px 16px 0"></div>
    <div class="sec" id="body"></div>`;
  document.querySelectorAll('[data-me]').forEach((b) => { b.onclick = () => { me = b.dataset.me; PB.setMe(me); picking = false; render(); }; });
  const cp = $('#cancelPick'); if (cp) cp.onclick = () => { picking = false; render(); };
  document.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { tab = b.dataset.tab; store.set('pb_trial_tab', tab); if (tab === 'today' && choices[0] && SID !== PB.sidOf(choices[0]) && !(T && T.dirty)) loadSession(PB.sidOf(choices[0])); render(); scrollTo(0, 0); }; });
  if (tab === 'history') tab = 'pool';
  ({ today: renderToday, pool: renderPool, members: renderMembers, close: renderClose }[tab] || renderToday)();
  showSync();
}

/* ---- tab Hôm nay ---- */
function renderToday() {
  const dock = $('#dock');
  if (M.trial.closedAt) { $('#body').innerHTML = '<div class="empty">Giai đoạn ghi thử đã hoàn thành. Từ giờ nhập trận ở trang admin chơi thật.</div><a class="addm" style="display:flex;align-items:center;justify-content:center;text-decoration:none" href="admin.html">Mở trang admin chơi thật ›</a>'; dock.style.display = 'none'; return; }
  if (!SID) { $('#body').innerHTML = '<div class="empty">Không có buổi ghi thử nào để nhập.</div>'; dock.style.display = 'none'; return; }
  const st = trialStats(), busy = new Set(T.live.flatMap((m) => [...m.A, ...m.B]));
  const present = new Set(T.present);
  const all = openPool().filter((x) => !T.live.some((l) => l.id === x.id));
  const playable = all.filter((x) => [...x.A, ...x.B].every((p) => present.has(p)));
  const free = playable.filter((x) => ![...x.A, ...x.B].some((p) => busy.has(p)));
  const lack = (p) => Math.max(0, M.P.trialMinMatches - st.games[p]) * 3 + Math.max(0, M.P.trialMinPartners - st.partners[p].size);
  free.sort((a, b) => [...b.A, ...b.B].reduce((t, p) => t + lack(p), 0) - [...a.A, ...a.B].reduce((t, p) => t + lack(p), 0));
  const showAll = renderToday.all;
  /* Một danh sách: trận đã đánh giữ nguyên vị trí, hiện tỷ số tại chỗ; trận chờ đánh nối theo thứ tự ưu tiên */
  const freeIds = new Set(free.map((m) => m.id)), doneIdx = new Map(T.done.map((m, i) => [m.id, i]));
  T.order = T.order.filter((id) => doneIdx.has(id) || freeIds.has(id));
  T.done.forEach((m) => { if (!T.order.includes(m.id)) T.order.push(m.id); });
  const waiting = free.filter((m) => !T.order.includes(m.id));
  let shownWait = T.order.filter((id) => freeIds.has(id)).length;
  const cap = showAll ? Infinity : 8;
  waiting.forEach((m) => { if (shownWait < cap) { T.order.push(m.id); shownWait++; } });
  const hidden = free.length - T.order.filter((id) => freeIds.has(id)).length;
  const list = T.order.map((id) => doneIdx.has(id) ? { d: T.done[doneIdx.get(id)], i: doneIdx.get(id) } : { m: free.find((x) => x.id === id) });
  persist();
  const rowT = (m) => `${numTag(m.id)}<div class="t"><div class="a">${m.A.map(nm).join(' + ')}</div><div class="b">${m.B.map(nm).join(' + ')}</div></div>`;
  $('#body').innerHTML = `
    <div class="lbl" style="margin:18px 0 8px"><span>Có mặt (<b>${T.present.length}</b>) · chạm để bật/tắt</span></div>
    <div class="people" style="padding:0">${M.names.map((n) => `<button class="pchip${present.has(n) ? '' : ' off'}" type="button" data-p="${esc(n)}" aria-pressed="${present.has(n)}" ${T.closed ? 'disabled' : ''}>${esc(n)}</button>`).join('')}</div>

    <div class="card"><h3>Trận hôm nay<small>${T.done.length} đã đánh · ${free.length} chờ đánh</small></h3>
      ${list.length ? list.map((x) => x.d ? (() => { const m = x.d, c = check(m.sa, m.sb); return `<div class="mrow played${m.id === justSaved ? ' justsaved' : ''}${isMine(m) ? ' mine' : ''}">${rowT(m)}<span class="res" style="color:${c.s === 'ok' ? 'var(--text)' : 'var(--bad)'}">${esc(m.sa || '–')}–${esc(m.sb || '–')}</span>
        ${T.closed || !isAdm() ? '' : `<button class="ghost" type="button" data-edit="${x.i}">Sửa</button>`}</div>`; })()
        : `<div class="mrow${isMine(x.m) ? ' mine' : ''}">${rowT(x.m)}${isAdm() ? `<button class="go" type="button" data-enter="${esc(x.m.id)}">Nhập tỷ số</button>` : '<span class="res" style="color:var(--sub);font-size:12px">chờ đánh</span>'}</div>`).join('')
        + (hidden > 0 ? `<button class="ghost" type="button" id="moreBtn" style="width:100%;margin-top:8px">Xem thêm ${hidden} trận</button>` : '')
        : `<div class="note">${T.closed ? 'Ghi thử đã hoàn thành.' : !M.trial.pool.length ? 'Chưa có trận ghép sẵn. Vào mục <b>Lịch trận</b> để tạo.' : T.present.length < 4 ? 'Chưa đủ 4 người có mặt. Mọi người chơi giao lưu tự do, không ghi điểm.' : 'Lịch trận không còn trận nào đủ cả 4 người đang có mặt. Mọi người chơi giao lưu tự do, không ghi điểm.'}</div>`}
</div>`;

  document.querySelectorAll('[data-day]').forEach((b) => {
    b.onclick = async () => {
      if (b.dataset.day === SID) return;
      if (T.dirty) await pushNow();
      loadSession(b.dataset.day); render();
    };
  });
  document.querySelectorAll('[data-p]').forEach((b) => {
    b.onclick = () => {
      const n = b.dataset.p;
      if (T.live.some((m) => [...m.A, ...m.B].includes(n))) return toast(`${n} đang ở trên sân`);
      T.present = T.present.includes(n) ? T.present.filter((x) => x !== n) : M.names.filter((x) => x === n || T.present.includes(x));
      T.removed = T.present.includes(n) ? T.removed.filter((x) => x !== n) : Array.from(new Set([...T.removed, n]));
      persist(); renderToday();
      /* admin chạm tên = đăng ký hộ: lưu lên hệ thống để mọi máy cùng thấy */
      if (isAdm() && !T.closed) PB.post({ action: 'going', session_id: SID, nickname: n, going: T.present.includes(n) }).catch((e) => toast('Chưa lưu được điểm danh: ' + (e.message || e)));
    };
  });
  document.querySelectorAll('[data-enter]').forEach((b) => { b.onclick = () => enterPool(all.find((x) => x.id === b.dataset.enter)); });
  document.querySelectorAll('[data-unlive]').forEach((b) => { b.onclick = () => { T.live.splice(+b.dataset.unlive, 1); persist(); renderToday(); }; });
  document.querySelectorAll('[data-live]').forEach((el) => {
    const m = T.live[+el.dataset.live];
    el.querySelectorAll('input').forEach((inp) => {
      inp.oninput = () => {
        inp.value = inp.value.replace(/\D/g, ''); m[inp.dataset.side] = inp.value; persist();
        const c = check(m.sa, m.sb), sv = el.querySelector('[data-save]');
        el.classList.remove('ok', 'bad', 'todo'); el.classList.add(c.s);
        sv.disabled = c.s !== 'ok'; sv.style.opacity = c.s === 'ok' ? '' : '.4';
        $('#liveErr').textContent = c.s === 'bad' ? c.why : '';
        if (inp.dataset.side === 'sa' && inp.value.length === 2) inp.nextElementSibling.focus();
      };
    });
  });
  document.querySelectorAll('[data-save]').forEach((b) => {
    b.onclick = () => {
      const m = T.live[+b.dataset.save];
      if (!m || check(m.sa, m.sb).s !== 'ok') return;
      const go = () => { const i = T.live.indexOf(m); if (i < 0) return; T.live.splice(i, 1); T.done.push(m); justSaved = m.id; renderToday.scroll = true; saveResults(); render(); toast('Đã ghi kết quả'); };
      if (!isAdm()) return askPin(go);
      go();
    };
  });
  document.querySelectorAll('[data-edit]').forEach((b) => { b.onclick = () => editDone(+b.dataset.edit); });
  const mb = $('#moreBtn'); if (mb) mb.onclick = () => { renderToday.all = true; renderToday(); };

  dock.style.display = 'none';
  const js = renderToday.scroll && document.querySelector('.justsaved');
  if (js) { renderToday.scroll = false; js.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
}
function editDone(i) {
  if (!isAdm()) return askPin(() => editDone(i));
  const m = T.done[i];
  openSheet(`<h2>Sửa kết quả</h2><p>${m.A.map(esc).join(' + ')} gặp ${m.B.map(esc).join(' + ')}</p>
    <div class="scorebox"><input class="sc" id="eA" inputmode="numeric" maxlength="2" value="${esc(m.sa)}" aria-label="Điểm đội A"><b>–</b><input class="sc" id="eB" inputmode="numeric" maxlength="2" value="${esc(m.sb)}" aria-label="Điểm đội B"></div>
    <div class="err" id="eErr" style="text-align:center"></div>
    <button class="primary" id="eSave" type="button">Lưu</button>
    <button class="danger" id="eDel" type="button">Xoá trận này (trả về trận ghép sẵn)</button>`);
  const a = $('#eA'), b = $('#eB'), sv = $('#eSave'), er = $('#eErr');
  const upd = () => { a.value = a.value.replace(/\D/g, ''); b.value = b.value.replace(/\D/g, ''); const c = check(a.value, b.value); sv.disabled = c.s !== 'ok'; er.textContent = c.s === 'bad' ? c.why : ''; };
  a.oninput = upd; b.oninput = upd; upd();
  sv.onclick = () => { m.sa = a.value; m.sb = b.value; closeSheet(); saveResults(); render(); toast('Đã sửa kết quả'); };
  $('#eDel').onclick = async () => { if (!await PB.ask({ t: 'Xoá kết quả trận này?', d: 'Tỷ số đã nhập sẽ mất.', ok: 'Xoá trận', danger: true, icon: 'trash' })) return; T.done.splice(i, 1); closeSheet(); saveResults(); render(); toast('Đã xoá trận'); };
}
/* ---- tab Lịch trận: trận ghép sẵn chưa đánh (nhập tỷ số ngay tại chỗ) + trận đã đánh theo buổi ---- */
const draft = {};   // tỷ số đang gõ dở ở từng trận chưa đánh
let justSaved = '';  // trận vừa lưu: tô sáng trong Kết quả buổi này
function saveOne(m, sa, sb) {
  T.live = T.live.filter((x) => x.id !== m.id);
  T.done.push({ id: m.id, A: m.A.slice(), B: m.B.slice(), sa, sb });
  [...m.A, ...m.B].forEach((p) => { if (!T.present.includes(p)) T.present.push(p); });
  T.present = M.names.filter((x) => T.present.includes(x));
  delete draft[m.id];
  justSaved = m.id; renderToday.scroll = true;
  saveResults();
}
function renderPool() {
  $('#dock').style.display = 'none';
  const st = trialStats(), open = openPool(), more = neededMore(), closedAt = M.trial.closedAt;
  const adm = isAdm(), canEnter = adm && !closedAt && SID && !T.closed;
  const plan = {}; M.names.forEach((p) => { plan[p] = 0; }); open.forEach((m) => [...m.A, ...m.B].forEach((p) => { if (plan[p] !== undefined) plan[p]++; }));
  const by = {};
  M.trial.played.forEach((m) => { if (m.sid !== SID) (by[m.sid] ||= []).push({ id: m.id, A: m.A, B: m.B, sa: String(m.sa), sb: String(m.sb) }); });
  if (T && T.done.length) by[SID] = T.done.slice();
  const sids = Object.keys(by).sort().reverse();
  const teams = (m, i, swap) => `<div class="t">
      <div class="a">${liveTag(m.id)}${m.A.map((p, j) => swap ? `<button class="pn" type="button" data-sw="${i}|A|${j}">${nm(p)}</button>` : nm(p)).join(' + ')}</div>
      <div class="b">${m.B.map((p, j) => swap ? `<button class="pn" type="button" data-sw="${i}|B|${j}">${nm(p)}</button>` : nm(p)).join(' + ')}</div></div>`;
  $('#body').innerHTML = `
    ${canEnter ? `<div class="opts" style="margin:6px 0 0;flex-wrap:wrap">Ghi vào buổi <span class="grp">${choices.map((d) => `<button type="button" class="${PB.sidOf(d) === SID ? 'on' : ''}" data-day="${PB.sidOf(d)}">${DOW[d.getDay()]} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}</button>`).join('')}</span></div>` : ''}
    <div class="card"><h3>Tổng quan<small>${M.names.length} thành viên</small></h3>
      <div class="big3" style="margin:0"><div><b>${st.total}</b><small>đã đánh</small></div><div><b>${open.length}</b><small>chưa đánh</small></div><div><b>${st.target}</b><small>mục tiêu</small></div></div>
      ${closedAt || !adm ? '' : `<button class="btn" type="button" id="genBtn" style="width:100%;margin-top:10px" ${M.names.length < 4 ? 'disabled' : ''}>${open.length ? 'Ghép lại phần chưa đánh' : 'Tạo trận ghép sẵn'} · ${Math.max(more, 4)} trận</button>`}
      <details style="margin-top:8px"><summary class="note" style="cursor:pointer">Số trận dự kiến mỗi người (đã đánh + chưa đánh)</summary>
        ${M.names.map((p) => `<div class="srow" style="min-height:36px"><span class="n">${esc(p)} <small style="display:inline">· bậc ${M.byName[p].tier}</small></span><span class="prog" style="width:52%"><span class="bar"><span style="width:${Math.min(100, (st.games[p] + plan[p]) / Math.max(1, M.P.trialMinMatches) * 100)}%"></span></span>${st.games[p]} + ${plan[p]}</span></div>`).join('')}
        <div class="note">Mục tiêu = số lớn hơn giữa ${M.P.trialTarget} và 2 × số thành viên. Trước mỗi buổi nên bấm ghép lại: máy ưu tiên ghép cho người đã đăng ký đi buổi đó (mục Hôm nay), phần còn lại chia cho cả CLB. Trận đã đánh giữ nguyên.</div></details></div>

    <div class="card"><h3>Chưa đánh<small>${open.length} trận${adm ? " · chạm tên để đổi người" : ""}</small></h3>
      ${me ? `<button class="minebtn${mineOnly ? ' on' : ''}" type="button" id="mineBtn">${mineOnly ? '✓ ' : ''}Chỉ trận của ${esc(me)}</button>` : ''}
      ${open.length ? open.map((m, i) => { if (mineOnly && !isMine(m)) return ''; const d = draft[m.id] || { sa: '', sb: '' }, c = check(d.sa, d.sb); return `<div class="row ${c.s}${isMine(m) ? ' mine' : ''}" data-open="${i}" style="gap:6px">
        ${numTag(m.id)}${teams(m, i, !closedAt && adm)}
        ${canEnter ? `<input class="sc" inputmode="numeric" maxlength="2" placeholder="–" aria-label="Điểm ${esc(m.A.join(' và '))}" value="${esc(d.sa)}" data-side="sa">
        <input class="sc" inputmode="numeric" maxlength="2" placeholder="–" aria-label="Điểm ${esc(m.B.join(' và '))}" value="${esc(d.sb)}" data-side="sb">
        <button class="go" type="button" data-ok="${i}" ${c.s === 'ok' ? '' : 'disabled style="opacity:.35"'}>Lưu</button>` : ''}
        ${closedAt || !adm ? '' : `<button class="del" type="button" data-rm="${i}" aria-label="Xoá trận ghép sẵn" style="width:26px">✕</button>`}</div>`; }).join('')
        + (canEnter ? '<div class="err" id="openErr" style="margin:6px 0 0"></div>' : '')
        : `<div class="note">${closedAt ? 'Ghi thử đã hoàn thành.' : 'Chưa có. Bấm nút ở trên để máy ghép.'}</div>`}</div>

    ${sids.length ? sids.map((sid) => {
      const s = M.sessions[sid], closed = sid === SID ? T.closed : !!s && s.status === 'closed', dd = PB.dateOf(sid), list = by[sid];
      return `<div class="card"><h3>Đã đánh · ${DOW_LONG[dd.getDay()]} ${dm(sid)}<small>${list.length} trận</small></h3>
        ${list.filter((m) => !mineOnly || isMine(m)).map((m) => { const aw = +m.sa > +m.sb; return `<div class="mrow${isMine(m) ? ' mine' : ''}">${numTag(m.id)}<div class="t"><div class="a" style="${aw ? '' : 'color:var(--sub);font-weight:500'}">${m.A.map(nm).join(' + ')}</div><div class="b" style="${aw ? '' : 'color:var(--text);font-weight:600'}">${m.B.map(nm).join(' + ')}</div>${whoLog(m.id)}</div>
          <span class="res">${esc(m.sa)}–${esc(m.sb)}</span>${closed || closedAt || !adm ? '' : `<button class="ghost" type="button" data-hedit="${sid}" data-key="${esc([...m.A, ...m.B].join('~'))}">Sửa</button>`}</div>`; }).join('')}</div>`;
    }).join('') : ''}`;

  document.querySelectorAll('[data-day]').forEach((b) => {
    b.onclick = async () => { if (b.dataset.day === SID) return; if (T.dirty) await pushNow(); loadSession(b.dataset.day); render(); };
  });
  const g = $('#genBtn');
  if (g) g.onclick = async () => {
    const n = Math.max(more, 4), reg = T ? T.present.filter((p) => M.byName[p]) : [];
    const n1 = reg.length >= 4 ? Math.min(n, reg.length) : 0;
    const how = n1 ? `${n1} trận đầu ưu tiên cho ${reg.length} người đã đăng ký buổi ${dm(SID)}, ${n - n1} trận còn lại chia cho cả CLB.` : 'Chưa đủ 4 người đăng ký buổi tới nên ghép cho cả CLB.';
    if (!await PB.ask({ t: open.length ? `Ghép lại ${n} trận mới?` : `Ghép ${n} trận?`, d: (open.length ? `Bỏ ${open.length} trận chưa đánh, giữ các trận đã đánh.\n` : '') + how, ok: open.length ? 'Ghép lại' : 'Ghép trận', icon: 'swap' })) return;
    const first = n1 ? generate(n1, reg) : [];
    const rest = (n - n1 > 0 ? generate(n - n1, null, first) : []).map((x) => ({ ...x, id: x.id + 'b' }));
    savePool(first.concat(rest), `Đã ghép ${n} trận`);
  };
  const mbt = $('#mineBtn'); if (mbt) mbt.onclick = () => { mineOnly = !mineOnly; PB.ls.set('pb_thu_mine', mineOnly ? '1' : '0'); render(); };
  document.querySelectorAll('[data-open]').forEach((el) => {
    const m = open[+el.dataset.open];
    el.querySelectorAll('input').forEach((inp) => {
      inp.oninput = () => {
        inp.value = inp.value.replace(/\D/g, '');
        const d = (draft[m.id] ||= { sa: '', sb: '' }); d[inp.dataset.side] = inp.value;
        const c = check(d.sa, d.sb), ok = el.querySelector('[data-ok]');
        el.classList.remove('ok', 'bad', 'todo'); el.classList.add(c.s);
        ok.disabled = c.s !== 'ok'; ok.style.opacity = c.s === 'ok' ? '' : '.35';
        $('#openErr').textContent = c.s === 'bad' ? `Trận ${+el.dataset.open + 1}: ${c.why}` : '';
        if (inp.dataset.side === 'sa' && inp.value.length === 2) inp.nextElementSibling.focus();
      };
      inp.onkeydown = (e) => { if (e.key === 'Enter') el.querySelector('[data-ok]').click(); };
    });
  });
  document.querySelectorAll('[data-ok]').forEach((b) => {
    b.onclick = () => {
      const m = open[+b.dataset.ok], d = draft[m.id];
      if (!d || check(d.sa, d.sb).s !== 'ok') return;
      const go = () => { if (T.done.some((x) => x.id === m.id)) return; saveOne(m, d.sa, d.sb); render(); toast(`Đã ghi ${d.sa}–${d.sb} vào buổi ${dm(SID)}`); };
      if (!isAdm()) return askPin(go);
      go();
    };
  });
  document.querySelectorAll('[data-rm]').forEach((b) => { b.onclick = async () => { const list = open.slice(); const m = list.splice(+b.dataset.rm, 1)[0]; if (!await PB.ask({ t: 'Bỏ trận ghép sẵn này?', d: `${m.A.join(' + ')} gặp ${m.B.join(' + ')}`, ok: 'Bỏ trận', danger: true, icon: 'trash' })) return; savePool(list, 'Đã xoá trận ghép sẵn'); }; });
  document.querySelectorAll('[data-sw]').forEach((b) => {
    b.onclick = () => {
      const [i, side, j] = b.dataset.sw.split('|'), m = open[+i], who = m[side][+j], inM = [...m.A, ...m.B];
      openSheet(`<h2>Đổi ${esc(who)}</h2><p>Chọn người thay vào trận này.</p>
        <div class="pick">${M.names.filter((p) => !inM.includes(p)).map((p) => `<button type="button" data-to="${esc(p)}">${esc(p)} · ${M.byName[p].tier}</button>`).join('')}</div>`);
      document.querySelectorAll('[data-to]').forEach((x) => {
        x.onclick = () => { const list = open.map((y) => ({ ...y, A: y.A.slice(), B: y.B.slice() })); list[+i][side][+j] = x.dataset.to; closeSheet(); savePool(list, `Đã đổi ${who} → ${x.dataset.to}`); };
      });
    };
  });
  document.querySelectorAll('[data-hedit]').forEach((b) => {
    b.onclick = async () => {
      const sid = b.dataset.hedit, key = b.dataset.key;
      if (sid !== SID) { if (T.dirty) await pushNow(); if (!choices.some((d) => PB.sidOf(d) === sid)) choices.push(PB.dateOf(sid)); loadSession(sid); }
      const i = T.done.findIndex((m) => [...m.A, ...m.B].join('~') === key);
      if (i >= 0) editDone(i);
    };
  });
}

/* ---- nhập tỷ số cho 1 trận ghép sẵn (từ mục Hôm nay) ---- */
function enterPool(m) {
  if (!m) return;
  if (!isAdm()) return askPin(() => enterPool(m));
  if (T.closed) return toast('Ghi thử đã hoàn thành');
  const d = PB.dateOf(SID);
  openSheet(`<h2>Nhập tỷ số</h2><p>${m.A.map(esc).join(' + ')} <b>gặp</b> ${m.B.map(esc).join(' + ')}<br>Ghi vào buổi ${DOW_LONG[d.getDay()]} ${dm(SID)}</p>
    <div class="slots"><div class="slot"><small>ĐỘI A</small><div>${m.A.map(esc).join(' + ')}</div></div><div class="slot"><small>ĐỘI B</small><div>${m.B.map(esc).join(' + ')}</div></div></div>
    <div class="scorebox"><input class="sc" id="eA" inputmode="numeric" maxlength="2" placeholder="A" aria-label="Điểm đội A"><b>–</b><input class="sc" id="eB" inputmode="numeric" maxlength="2" placeholder="B" aria-label="Điểm đội B"></div>
    <div class="err" id="eErr" style="text-align:center"></div>
    <button class="primary" id="eSave" type="button" disabled>Lưu kết quả</button>`);
  const a = $('#eA'), b = $('#eB'), sv = $('#eSave'), er = $('#eErr');
  const upd = () => { a.value = a.value.replace(/\D/g, ''); b.value = b.value.replace(/\D/g, ''); const c = check(a.value, b.value); sv.disabled = c.s !== 'ok'; er.textContent = c.s === 'bad' ? c.why : ''; if (a.value.length === 2 && document.activeElement === a) b.focus(); };
  a.oninput = upd; b.oninput = upd; a.focus();
  sv.onclick = () => { saveOne(m, a.value, b.value); closeSheet(); render(); toast('Đã ghi kết quả'); };
}

/* ---- tab Thành viên ---- */
/* Quản lý thành viên đã chuyển sang trang Thành viên (thanhvien.html). Ghi thử chỉ còn chỉ đường khi CLB chưa có ai. */
function renderMembers() {
  $('#dock').style.display = 'none';
  $('#body').innerHTML = `<div class="card"><h3>Chưa có thành viên</h3><div class="note">Admin thêm thành viên ở trang Thành viên. Người mới tự bấm "Xin vào CLB" ở trang chọn tên.</div>
    <a class="addm" href="thanhvien.html" style="display:grid;place-items:center;text-decoration:none">Mở trang Thành viên ›</a></div>`;
}

/* ---- tab Tiến độ: điều kiện + hoàn thành giai đoạn ghi thử ---- */
function trialReady(st) { return st.total >= st.target && st.ok >= st.need; }
function renderClose() {
  $('#dock').style.display = 'none';
  const st = trialStats(), P = M.P, closedAt = M.trial.closedAt;
  const rows = M.names.map((p) => ({ p, g: st.games[p], pt: st.partners[p].size })).sort((a, b) => a.g - b.g || a.pt - b.pt);
  const trialRows = Object.values(M.rowsBySid).flatMap((o) => Object.values(o)).filter((r) => r.phase === 'trial').sort((a, b) => b.after - a.after);
  $('#body').innerHTML = `
    <div class="card"><h3>Điều kiện kết thúc<small>phải đạt cả hai</small></h3>
      <div class="big3" style="margin:0"><div><b style="color:${st.total >= st.target ? 'var(--ok)' : 'inherit'}">${st.total}/${st.target}</b><small>trận hợp lệ</small></div>
        <div><b style="color:${st.ok >= st.need ? 'var(--ok)' : 'inherit'}">${st.ok}/${st.need}</b><small>người đủ điều kiện</small></div>
        <div><b>${M.trial.sessions}</b><small>buổi đã ghi</small></div></div>
      ${!closedAt && trialReady(st) && isAdm() ? `<button class="primary" type="button" id="pvBtn" style="width:100%;margin-top:12px">Hoàn thành giai đoạn ghi thử</button><div id="pv"></div>` : ''}</div>
    <div class="card"><h3>Từng người<small>thiếu nhiều nhất lên đầu</small></h3>
      ${rows.map((r) => { const ok = r.g >= P.trialMinMatches && r.pt >= P.trialMinPartners; return `<div class="srow" style="min-height:40px"><span class="n">${ok ? '<span class="okk">✓</span> ' : ''}${esc(r.p)}</span>
        <span class="prog" style="width:68%;white-space:nowrap"><span class="bar"><span style="width:${Math.min(100, r.g / P.trialMinMatches * 100)}%"></span></span>${r.g}/${P.trialMinMatches} trận · ${r.pt}/${P.trialMinPartners} đồng đội</span></div>`; }).join('')}</div>
    ${closedAt ? `<div class="card"><h3>Đã hoàn thành ghi thử<small>${esc(closedAt)}</small></h3>
        <div class="note">Hệ số C = <b>${isFinite(P.C) ? P.C.toFixed(2).replace('.', ',') : '–'}</b>. Điểm khởi đầu bên dưới dùng cho chơi thật từ ${PB.dateOf(P.officialStart).toLocaleDateString('vi-VN')}.</div>
        <div class="sum">${trialRows.map((r) => `<div class="srow"><span class="n">${esc(r.name)}<small>bậc ${M.byName[r.name] ? M.byName[r.name].tier : '–'} · ${r.gamesTotal} trận ghi thử</small></span><span class="d">${Math.round(r.after)}</span></div>`).join('')}</div></div>`
    : ''}`;
  const pv = $('#pvBtn');
  if (pv) pv.onclick = async () => {
    if (!isAdm()) return askPin(() => { const x = $('#pvBtn'); if (x) x.click(); });
    if (T && T.dirty) await pushNow();
    pv.disabled = true; pv.textContent = 'Đang tính…';
    try { preview = await PB.post({ action: 'close_trial', dry_run: true }); showPreview(); }
    catch (e) { toast('Chưa tính được: ' + (e.message || e)); }
    pv.disabled = false; pv.textContent = 'Tính lại bản xem trước';
  };
  if (preview && pv) showPreview();
}
function showPreview() {
  const r = preview, el = $('#pv'); if (!el) return;
  const ready = !r.problems.length;
  el.innerHTML = `
    <div class="big3" style="margin-top:12px"><div><b>${r.matches}</b><small>trận dùng để tính</small></div><div><b>${r.C.toFixed(2).replace('.', ',')}</b><small>hệ số C</small></div><div><b>${r.ok_members}/${r.need_members}</b><small>người đủ</small></div></div>
    ${r.c_at_bound ? '<div class="warn" style="margin:0 0 10px">Hệ số C chạm biên (0,2 hoặc 1,0): dữ liệu chưa đủ để đo C. Đặc tả yêu cầu xem lại trước khi khoá, nên đánh thêm.</div>' : ''}
    ${r.problems.length ? `<div class="warn" style="margin:0 0 10px">${r.problems.map((x) => '• ' + esc(x)).join('<br>')}</div>` : ''}
    <div class="sum">${r.players.map((p) => `<div class="srow"><span class="n">${esc(p.nickname)}<small>bậc ${p.prior} · ${p.games} trận · ${p.partners} đồng đội</small></span>
      <span class="d" style="color:${p.start - p.prior > 0.5 ? 'var(--ok)' : p.start - p.prior < -0.5 ? 'var(--bad)' : 'var(--sub)'}">${Math.round(p.start)}<small style="font:600 12px 'Be Vietnam Pro';margin-left:6px;color:var(--sub)">${fmt1(p.start - p.prior)}</small></span></div>`).join('')}</div>
    <button class="${ready ? 'primary' : 'danger'}" type="button" id="ctBtn">${ready ? 'Xác nhận hoàn thành' : 'Hoàn thành dù chưa đủ điều kiện'}</button>`;
  $('#ctBtn').onclick = async () => {
    if (!isAdm()) return askPin(() => $('#ctBtn') && $('#ctBtn').click());
    const ok1 = ready ? await PB.ask({ t: 'Hoàn thành giai đoạn ghi thử?', d: 'Điểm khởi đầu sẽ được chốt, không sửa trận ghi thử được nữa, menu chuyển sang Xếp hạng.', ok: 'Hoàn thành', icon: 'check' })
      : await PB.ask({ t: 'Chưa đủ điều kiện theo luật', d: 'Hoàn thành bây giờ thì điểm khởi đầu kém chính xác. Vẫn hoàn thành?', ok: 'Vẫn hoàn thành', danger: true });
    if (!ok1) return;
    if (!ready && !await PB.ask({ t: 'Xác nhận lần 2', d: 'Hoàn thành ghi thử khi chưa đủ điều kiện? Không quay lại được.', ok: 'Hoàn thành', danger: true })) return;
    const b = $('#ctBtn'); b.disabled = true; b.textContent = 'Đang hoàn thành…';
    try { await PB.post({ action: 'close_trial', force: !ready }); preview = null; toast('Đã hoàn thành giai đoạn ghi thử'); refresh(); }
    catch (e) { toast('Chưa hoàn thành được: ' + (e.message || e)); b.disabled = false; b.textContent = 'Xác nhận hoàn thành'; }
  };
}

/* ================= khung chung ================= */
let locked = false;
function openSheet(html, lock) { locked = !!lock; $('#sheet').innerHTML = '<div class="grab"></div>' + html; $('#shade').classList.add('open'); }
function closeSheet(force) { if (locked && force !== true) return; locked = false; $('#shade').classList.remove('open'); }
$('#shade').onclick = (e) => { if (e.target.id === 'shade') closeSheet(); };
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });
/* Không phải admin: báo và cho nhận quyền admin bằng mã quản trị (chỉ admin CLB biết). */
function askPin(after) {
  if (PB.memberView() && (PB.session() || {}).admin) { toast('Đang xem như thành viên. Vào hồ sơ, chọn giao diện Admin để làm việc này'); return; }
  openSheet(`<h2>Cần quyền admin</h2><p>Ghi tỷ số, ghép trận, sửa thành viên và hoàn thành ghi thử chỉ admin CLB làm được. Nếu bạn là admin, nhập <b>mã quản trị</b> một lần để nhận quyền cho tài khoản <b>${esc(me)}</b>.</p>
    <input class="sc" id="pinIn" type="password" inputmode="numeric" autocomplete="off" aria-label="Mã quản trị" style="width:100%;height:52px;font-size:24px;letter-spacing:.3em;text-align:center;margin-bottom:8px">
    <div class="err" id="pinErr" style="text-align:center"></div>
    <button class="primary" id="pinGo" type="button">Nhận quyền admin</button>
    <button class="ghost" id="pinNo" type="button" style="width:100%;margin-top:8px;height:44px">Để sau, chỉ xem</button>`);
  const inp = $('#pinIn'), go = $('#pinGo'), er = $('#pinErr');
  inp.focus();
  $('#pinNo').onclick = () => closeSheet(true);
  const run = async () => {
    if (!inp.value.trim()) return;
    go.disabled = true; go.textContent = 'Đang kiểm tra…'; er.textContent = '';
    try {
      await PB.post({ action: 'claim_admin', admin_pin: inp.value.trim() });
      PB.setAdmin(true); closeSheet(true); render(); toast('Tài khoản ' + me + ' đã có quyền admin'); loadPrivate();
      if (T && T.dirty) pushNow();
      if (typeof after === 'function') after();
    } catch (e) { er.textContent = String(e.message || e); go.disabled = false; go.textContent = 'Nhận quyền admin'; }
  };
  go.onclick = run; inp.onkeydown = (e) => { if (e.key === 'Enter') run(); };
}
function toast(msg) { PB.ui.toast(msg, 2200); }

function apply(model) {
  M = model; me = PB.me(); loadErr = '';
  if (isAdm() && !PRIV) loadPrivate();
  choices = sessionChoices();
  if (!T || !T.dirty) {
    const want = SID && choices.some((d) => PB.sidOf(d) === SID) ? SID : (choices[0] ? PB.sidOf(choices[0]) : '');
    if (want) loadSession(want); else { SID = ''; T = null; }
  }
  const focus = document.activeElement && document.activeElement.tagName === 'INPUT';
  if (!focus) render();
}
function refresh() { PB.load(apply, (e) => toast('Chưa tải lại được: ' + (e.message || e))); }
addEventListener('pb:members', () => { PRIV = null; refresh(); });
/* tự cập nhật: khi mở lại màn hình và mỗi 45 giây, trừ lúc đang nhập dở */
function softRefresh(force) {
  if (document.hidden || !M || (T && T.dirty) || (!force && $('#shade').classList.contains('open'))) return;
  PB.load(apply, () => {});
}
document.addEventListener('visibilitychange', () => softRefresh());
setInterval(softRefresh, 45000);
render();
PB.load((m) => { apply(m); },
  (e, hadCache) => { loadErr = String(e.message || e); if (!hadCache) render(); else toast('Chưa tải được bản mới, đang dùng bản lưu trên máy'); });
