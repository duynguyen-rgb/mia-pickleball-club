/* Trang Định hạng (thành viên đăng nhập để xem; admin mới được ghi): ngân hàng trận ghép sẵn, nhập kết quả không theo thứ tự, thành viên + bậc, hoàn thành giai đoạn định hạng.
 * Đọc/ghi Google Sheet qua PB (assets/js). Kết quả nhập xong tự lưu lên hệ thống sau 1,5 giây. */
let M = null, loadErr = '';
const BRAND = PB.ui.TOPBAR;
const isAdm = () => PB.adminView();
let tab = PB.ls.get('pb_trial_tab') || 'today';
let me = PB.me(), picking = false, who = PB.ls.get('pb_thu_who') || '';   // who: đang lọc trận theo ai ('' = tất cả)
let PRIV = null;   // tên đầy đủ + giới tính + trạng thái mã: chỉ admin tải, không lưu trên máy
const genderOf = (p) => (PRIV && PRIV[p] && PRIV[p].gender) || (M && M.byName[p] && M.byName[p].gender) || '';
async function loadPrivate() {
  if (!isAdm()) return;
  try { const r = await PB.post({ action: 'members_private' }); PRIV = {}; r.members.forEach((m) => { PRIV[m.nickname] = { full_name: m.full_name || '', gender: m.gender || '', has_pin: !!m.has_pin, is_admin: !!m.is_admin }; }); if (tab === 'members') render(); }
  catch (e) { if (/admin/i.test(String(e.message))) { PB.setAdmin(false); render(); } }
}
const isMine = (m) => PB.match.isMine(m, me);
const ofWho = (m) => !who || m.A.includes(who) || m.B.includes(who);
/* nút lọc trận theo 1 người bất kỳ (dùng chung mục Hôm nay và Lịch trận) */
const whoBtn = () => `<button class="minebtn${who ? ' on' : ''}" type="button" id="whoBtn">${who ? '✓ Trận của ' + esc(who) : 'Xem trận của ai?'} ▾</button>`;
function bindWho() {
  const b = $('#whoBtn'); if (!b) return;
  b.onclick = () => {
    const pres = new Set(T ? T.present : []), names = M.names.slice().sort((a, c) => (pres.has(c) - pres.has(a)));
    openSheet(`<h2>Xem trận của ai?</h2><p>Chọn một người để chỉ hiện các trận có người đó.</p>
      <div class="people p0 whopick"><button class="minebtn${who ? '' : ' on'}" type="button" data-who="">Tất cả</button>${names.map((n) => `<button class="minebtn${n === who ? ' on' : ''}" type="button" data-who="${esc(n)}">${esc(n)}${n === me ? ' (tôi)' : ''}</button>`).join('')}</div>`);
    document.querySelectorAll('[data-who]').forEach((x) => { x.onclick = () => { who = x.dataset.who; PB.ls.set('pb_thu_who', who); closeSheet(); render(); }; });
  };
}
const nmT = (p) => PB.match.nameHtml(p, me);   // tên trơn (dùng trong nút đổi người)
/* tên bấm được: mở trang chi tiết thành viên, giống trang Thành viên */
const plink = (p, inner) => `<a class="pl" href="thanhvien.html#tv-${encodeURIComponent(p)}">${inner || esc(p)}</a>`;
const nm = (p) => plink(p, nmT(p));
let SID = '', choices = [], T = null;          // T: trạng thái buổi đang nhập
let preview = null;

const W_PT = 40, W_OT = 6, W_BAL = 0.4, W_CNT = 25;
/* Định hạng cần cả trận ngang tài lẫn trận lệch để đo hệ số C: khoảng 30% trận cố ý lệch 1 bậc mỗi đội (tổng 2 đội chênh ~200 điểm) */
const UNEVEN_SHARE = 0.3, UNEVEN_GAP = 200, UNEVEN_MIN = 150, W_UNEV = 0.6;
const TIERP = { A: 1050, B: 1000, C: 900, D: 800, E: 700 };
const { $, esc, toast } = PB.ui;
const store = PB.ls, pad = PB.pad;
const { DOW, DOW_LONG } = PB.ui;
const { check, sigOf, pk, dm, rand, combos, openSheet, closeSheet } = PB.match;
const fmt1 = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1).replace('.', ',');
/* ================= dữ liệu buổi đang nhập ================= */
function sessionChoices() {
  const cur = PB.nextSession(M.P, new Date(), 2), out = [cur.date], d = new Date(cur.date);
  while (out.length < 4) { d.setDate(d.getDate() - 1); if (M.P.days.includes(d.getDay())) out.push(new Date(d)); }
  return out.filter((x) => M.P.phaseOf(PB.sidOf(x)) === 'trial');
}
function loadSession(sid) {
  SID = sid;
  T = PB.match.loadState(M, sid, 'pb_trial_' + sid.replace(/-/g, ''), !!M.trial.closedAt);
}
const persist = () => PB.match.persist(T);
const saver = PB.match.saver({ state: () => T, sid: () => SID, phase: 'trial', saved: () => softRefresh(true), lostAdmin: () => { PB.setAdmin(false); render(); } });
const saveResults = saver.queue, pushNow = saver.push, showSync = saver.show;

/* ================= số liệu định hạng (gồm cả kết quả vừa nhập chưa tải lại) ================= */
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
const numTag = (id) => { const n = numOf(id); return n ? `<span class="num">#${n}</span>` : ''; };   // trận ngoài lịch ghép sẵn: không hiện số
const liveTag = (id) => (T && T.live.some((x) => x.id === id) ? '<span class="livetag">Đang đánh</span>' : '');
const whoLog = (id) => PB.match.whoLog(M, id, isAdm());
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
    <div class="people p0">${M.names.map((n) => `<button class="pchip" type="button" data-me="${esc(n)}">${esc(n)}</button>`).join('')}</div></div>`;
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
    $('#app').innerHTML = `${BRAND}<div class="empty load">${loadErr ? 'Chưa tải được dữ liệu. Kiểm tra mạng rồi tải lại trang.' : 'Đang tải dữ liệu…'}</div>`;
    $('#dock').style.display = 'none'; return;
  }
  const st = trialStats(), closedAt = M.trial.closedAt;
  if (tab === 'members' && M.names.length) tab = 'today';
  if (!M.names.length) tab = 'members';
  $('#app').innerHTML = `
    ${BRAND}
    <header><div><h1>Định hạng</h1></div></header>
    ${tab === 'today' ? myCard(st) : ''}
    <div class="tabs4" role="group" aria-label="Mục">
      ${[['today', 'Hôm nay'], ['pool', 'Lịch trận'], ['close', 'Tiến độ']].map(([k, l]) => `<button type="button" data-tab="${k}" aria-pressed="${tab === k}">${l}</button>`).join('')}
    </div>
    <div class="meta syncm" id="sync"></div>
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
  if (M.trial.closedAt) { $('#body').innerHTML = '<div class="empty">Giai đoạn định hạng đã hoàn thành. Từ giờ trận và tỷ số ở trang Chơi thật.</div><a class="addm btnlink" href="admin.html">Mở trang Chơi thật ›</a>'; dock.style.display = 'none'; return; }
  if (!SID) { $('#body').innerHTML = '<div class="empty">Không có buổi định hạng nào để nhập.</div>'; dock.style.display = 'none'; return; }
  const st = trialStats(), busy = new Set(T.live.flatMap((m) => [...m.A, ...m.B]));
  const present = new Set(T.present);
  const all = openPool().filter((x) => !T.live.some((l) => l.id === x.id));
  const playable = all.filter((x) => [...x.A, ...x.B].every((p) => present.has(p)));
  const free = playable.filter((x) => ![...x.A, ...x.B].some((p) => busy.has(p)));
  const lack = (p) => Math.max(0, M.P.trialMinMatches - st.games[p]) * 3 + Math.max(0, M.P.trialMinPartners - st.partners[p].size);
  free.sort((a, b) => [...b.A, ...b.B].reduce((t, p) => t + lack(p), 0) - [...a.A, ...a.B].reduce((t, p) => t + lack(p), 0));
  /* Một danh sách: trận đã đánh giữ nguyên vị trí, hiện tỷ số tại chỗ; trận chờ đánh nối theo thứ tự ưu tiên */
  const freeIds = new Set(free.map((m) => m.id)), doneIdx = new Map(T.done.map((m, i) => [m.id, i]));
  T.order = T.order.filter((id) => doneIdx.has(id) || freeIds.has(id));
  T.done.forEach((m) => { if (!T.order.includes(m.id)) T.order.push(m.id); });
  const waiting = free.filter((m) => !T.order.includes(m.id));
  let shownWait = T.order.filter((id) => freeIds.has(id)).length;
  const cap = Infinity;   // hiện hết, dài thì cuộn
  waiting.forEach((m) => { if (shownWait < cap) { T.order.push(m.id); shownWait++; } });
  const list = T.order.map((id) => doneIdx.has(id) ? { d: T.done[doneIdx.get(id)], i: doneIdx.get(id) } : { m: free.find((x) => x.id === id) });
  persist();
  const canEnter = PB.match.canEnter(T);
  const rowT = (m) => `${numTag(m.id)}<div class="t"><div class="a">${m.A.map(nm).join(' + ')}</div><div class="b">${m.B.map(nm).join(' + ')}</div></div>`;
  $('#body').innerHTML = `
    ${PB.match.presenceHtml(M, T)}

    <div class="card"><h3>Trận hôm nay<small>${T.done.length} đã đánh · ${free.length} chờ đánh</small></h3>
      ${whoBtn()}
      ${list.length ? list.filter((x) => ofWho(x.d || x.m)).map((x) => x.d ? (() => { const m = x.d, c = check(m.sa, m.sb); return `<div class="mrow played${m.id === justSaved ? ' justsaved' : ''}${isMine(m) ? ' mine' : ''}">${rowT(m)}<span class="res" style="color:${c.s === 'ok' ? 'var(--text)' : 'var(--bad)'}">${esc(m.sa || '–')}–${esc(m.sb || '–')}</span>
        ${T.closed || !isAdm() ? '' : `<button class="ghost" type="button" data-edit="${x.i}">Sửa</button>`}</div>`; })()
        : canEnter ? `<div class="row ${PB.match.rowState(draft, x.m)}${isMine(x.m) ? ' mine' : ''} g6" data-open="${esc(x.m.id)}">${rowT(x.m)}${PB.match.scoreCells(draft, x.m)}</div>`
        : `<div class="mrow${isMine(x.m) ? ' mine' : ''}">${rowT(x.m)}<span class="res c-sub fs12">chờ đánh</span></div>`).join('')
        + (canEnter ? '<div class="err mt6" id="todayErr"></div>' : '')
        : `<div class="note">${T.closed ? 'Định hạng đã hoàn thành.' : !M.trial.pool.length ? 'Chưa có trận ghép sẵn. Vào mục <b>Lịch trận</b> để tạo.' : T.present.length < 4 ? 'Chưa đủ 4 người có mặt. Mọi người chơi giao lưu tự do, không ghi điểm.' : 'Lịch trận không còn trận nào đủ cả 4 người đang có mặt. Mọi người chơi giao lưu tự do, không ghi điểm.'}</div>`}
</div>`;

  document.querySelectorAll('[data-day]').forEach((b) => {
    b.onclick = async () => {
      if (b.dataset.day === SID) return;
      if (T.dirty) await pushNow();
      loadSession(b.dataset.day); render();
    };
  });
  PB.match.bindPresence(M, T, SID, isAdm(), renderToday, toast);
  bindWho();
  PB.match.bindScoreRows(free, draft, () => $('#todayErr'), (m) => 'Trận ' + (numOf(m.id) ? '#' + numOf(m.id) : ''), (m, sa, sb) => {
    const go = () => { if (T.done.some((x) => x.id === m.id)) return; saveOne(m, sa, sb); render(); toast('Đã ghi kết quả'); };
    if (!PB.match.canEnter(T)) return askPin(go);
    go();
  });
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

  dock.style.display = 'none';
  const js = renderToday.scroll && document.querySelector('.justsaved');
  if (js) { renderToday.scroll = false; js.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
}
function editDone(i) {
  if (!isAdm()) return askPin(() => editDone(i));
  const m = T.done[i];
  PB.match.scoreSheet({ match: m, title: 'Sửa kết quả', intro: `${m.A.map(esc).join(' + ')} gặp ${m.B.map(esc).join(' + ')}`, sa: m.sa, sb: m.sb, saveText: 'Lưu',
    onSave: (sa, sb) => { m.sa = sa; m.sb = sb; closeSheet(); saveResults(); render(); toast('Đã sửa kết quả'); },
    delText: 'Xoá trận này (trả về trận ghép sẵn)',
    onDelete: async () => { if (!await PB.ask({ t: 'Xoá kết quả trận này?', d: 'Tỷ số đã nhập sẽ mất.', ok: 'Xoá trận', danger: true, icon: 'trash' })) return; T.done.splice(i, 1); closeSheet(); saveResults(); render(); toast('Đã xoá trận'); } });
}
/* ---- trận đã đánh theo buổi (tab Lịch trận) ---- */
function histCard(sid, list, ro, dd) {
  const shown = list.filter(ofWho);
  const bys = new Set(shown.map((m) => { const x = M.matches.find((y) => y.id === m.id); return x ? x.by + '|' + (x.at || '').slice(0, 16) : ''; }));
  const one = bys.size === 1 && isAdm() && shown.length ? whoLog(shown[0].id).replace('class="wholog"', 'class="wholog" style="margin:-4px 0 6px"') : '';
  const log = (m) => (one ? '' : whoLog(m.id));
  const edit = (m, label) => (ro ? '' : `<button class="ghost" type="button" data-hedit="${sid}" data-id="${esc(m.id)}">${label || 'Sửa'}</button>`);
  const team = (t, win) => `<div class="${win ? 'w' : 'l'}">${t.map(nm).join(' + ')}</div>`;   // đội thắng chữ trắng đậm, đội thua mờ
  const rows = shown.map((m) => { const aw = +m.sa > +m.sb; return `<div class="mrow hA${isMine(m) ? ' mine' : ''}">${numTag(m.id)}<div class="t">${team(m.A, aw)}${team(m.B, !aw)}${log(m)}</div>
      <span class="res"><span class="${aw ? 'w' : ''}">${esc(m.sa)}</span>–<span class="${aw ? '' : 'w'}">${esc(m.sb)}</span></span>${edit(m)}</div>`; }).join('');
  return `<div class="card"><h3>Đã đánh · ${DOW_LONG[dd.getDay()]} ${dm(sid)}<small>${list.length} trận</small></h3>${one}${rows}</div>`;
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
  const adm = isAdm(), canEnter = !closedAt && SID && PB.match.canEnter(T);
  const by = {};
  M.trial.played.forEach((m) => { if (m.sid !== SID) (by[m.sid] ||= []).push({ id: m.id, A: m.A, B: m.B, sa: String(m.sa), sb: String(m.sb) }); });
  if (T && T.done.length) by[SID] = T.done.slice();
  const sids = Object.keys(by).sort().reverse();
  const teams = (m, i, swap) => `<div class="t">
      <div class="a">${liveTag(m.id)}${m.A.map((p, j) => swap ? `<button class="pn" type="button" data-sw="${i}|A|${j}">${nmT(p)}</button>` : nm(p)).join(' + ')}</div>
      <div class="b">${m.B.map((p, j) => swap ? `<button class="pn" type="button" data-sw="${i}|B|${j}">${nmT(p)}</button>` : nm(p)).join(' + ')}</div></div>`;
  $('#body').innerHTML = `
    <div class="card"><h3>Tổng quan<small>${M.names.length} thành viên</small></h3>
      <div class="big3 m0"><div><b>${st.total}</b><small>đã đánh</small></div><div><b>${open.length}</b><small>chưa đánh</small></div><div><b>${st.target}</b><small>mục tiêu</small></div></div>
      ${closedAt || !adm ? '' : `<button class="btn" type="button" id="genBtn" style="width:100%;margin-top:10px" ${M.names.length < 4 ? 'disabled' : ''}>${open.length ? 'Ghép lại phần chưa đánh' : 'Tạo trận ghép sẵn'} · ${Math.max(more, 4)} trận</button>`}
</div>

    <div class="card"><h3>Chưa đánh<small>${open.length} trận${adm ? " · chạm tên để đổi người" : ""}</small></h3>
      ${whoBtn()}
      ${open.length ? open.map((m, i) => { if (!ofWho(m)) return ''; return `<div class="row ${PB.match.rowState(draft, m)}${isMine(m) ? ' mine' : ''} g6" data-open="${esc(m.id)}">
        ${numTag(m.id)}${teams(m, i, !closedAt && adm)}
        ${canEnter ? PB.match.scoreCells(draft, m) : ''}
        ${closedAt || !adm ? '' : `<button class="del" type="button" data-rm="${i}" aria-label="Xoá trận ghép sẵn" style="width:26px">✕</button>`}</div>`; }).join('')
        + (canEnter ? '<div class="err mt6" id="openErr"></div>' : '')
        : `<div class="note">${closedAt ? 'Định hạng đã hoàn thành.' : 'Chưa có. Bấm nút ở trên để máy ghép.'}</div>`}</div>

    ${sids.length ? sids.map((sid) => {
      const s = M.sessions[sid], closed = sid === SID ? T.closed : !!s && s.status === 'closed', dd = PB.dateOf(sid), list = by[sid];
      return histCard(sid, list, closed || closedAt || !adm, dd);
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
  bindWho();
  PB.match.bindScoreRows(open, draft, () => $('#openErr'), (m) => 'Trận ' + (numOf(m.id) ? '#' + numOf(m.id) : ''), (m, sa, sb) => {
    const go = () => { if (T.done.some((x) => x.id === m.id)) return; saveOne(m, sa, sb); render(); toast(`Đã ghi ${sa}–${sb} vào buổi ${dm(SID)}`); };
    if (!PB.match.canEnter(T)) return askPin(go);
    go();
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
      const sid = b.dataset.hedit, id = b.dataset.id;
      if (sid !== SID) { if (T.dirty) await pushNow(); if (!choices.some((d) => PB.sidOf(d) === sid)) choices.push(PB.dateOf(sid)); loadSession(sid); }
      const i = T.done.findIndex((m) => m.id === id);
      if (i >= 0) editDone(i);
    };
  });
}

/* ---- tab Thành viên ---- */
/* Quản lý thành viên đã chuyển sang trang Thành viên (thanhvien.html). Định hạng chỉ còn chỉ đường khi CLB chưa có ai. */
function renderMembers() {
  $('#dock').style.display = 'none';
  $('#body').innerHTML = `<div class="card"><h3>Chưa có thành viên</h3><div class="note">Admin thêm thành viên ở trang Thành viên. Người mới tự bấm "Xin vào CLB" ở trang chọn tên.</div>
    <a class="addm" href="thanhvien.html" style="display:grid;place-items:center;text-decoration:none">Mở trang Thành viên ›</a></div>`;
}

/* ---- tab Tiến độ: điều kiện + hoàn thành giai đoạn định hạng ---- */
function trialReady(st) { return st.total >= st.target && st.ok >= st.need; }
function renderClose() {
  $('#dock').style.display = 'none';
  const st = trialStats(), P = M.P, closedAt = M.trial.closedAt;
  const rows = M.names.map((p) => ({ p, g: st.games[p], pt: st.partners[p].size })).sort((a, b) => a.g - b.g || a.pt - b.pt);
  const trialRows = Object.values(M.rowsBySid).flatMap((o) => Object.values(o)).filter((r) => r.phase === 'trial').sort((a, b) => b.after - a.after);
  $('#body').innerHTML = `
    <div class="card"><h3>Điều kiện kết thúc<small>phải đạt cả hai</small></h3>
      <div class="big3 m0"><div><b style="color:${st.total >= st.target ? 'var(--ok)' : 'inherit'}">${st.total}/${st.target}</b><small>trận hợp lệ</small></div>
        <div><b style="color:${st.ok >= st.need ? 'var(--ok)' : 'inherit'}">${st.ok}/${st.need}</b><small>người đủ điều kiện</small></div>
        <div><b>${M.trial.sessions}</b><small>buổi đã ghi</small></div></div>
      ${!closedAt && isAdm() ? (trialReady(st)
        ? `<button class="primary" type="button" id="pvBtn" style="width:100%;margin-top:12px">Hoàn thành giai đoạn định hạng</button>`
        : `<div class="note" style="margin-top:12px">Chưa đủ điều kiện theo luật. Admin vẫn xem trước được điểm khởi đầu và hoàn thành sớm nếu CLB đồng ý (phải xác nhận 2 lần).</div>
           <button class="danger" type="button" id="pvBtn" style="width:100%;margin-top:10px">Xem trước để hoàn thành sớm</button>`) + '<div id="pv"></div>' : ''}</div>
    <div class="card"><h3>Từng người<small>thiếu nhiều nhất lên đầu</small></h3>
      ${rows.map((r) => { const ok = r.g >= P.trialMinMatches && r.pt >= P.trialMinPartners; return `<div class="srow" style="min-height:40px"><span class="n">${ok ? '<span class="okk">✓</span> ' : ''}${plink(r.p)}</span>
        <span class="prog" style="width:68%;white-space:nowrap"><span class="bar"><span style="width:${Math.min(100, r.g / P.trialMinMatches * 100)}%"></span></span>${r.g}/${P.trialMinMatches} trận · ${r.pt}/${P.trialMinPartners} đồng đội</span></div>`; }).join('')}</div>
    ${closedAt ? `<div class="card"><h3>Đã hoàn thành định hạng<small>${esc(closedAt)}</small></h3>
        <div class="note">Hệ số C = <b>${isFinite(P.C) ? P.C.toFixed(2).replace('.', ',') : '–'}</b>. Điểm khởi đầu bên dưới dùng cho chơi thật từ ${PB.dateOf(P.officialStart).toLocaleDateString('vi-VN')}.</div>
        <div class="sum">${trialRows.map((r) => `<div class="srow"><span class="n">${plink(r.name)}<small>bậc ${M.byName[r.name] ? M.byName[r.name].tier : '–'} · ${r.gamesTotal} trận định hạng</small></span><span class="d">${Math.round(r.after)}</span></div>`).join('')}</div></div>`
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
    ${r.c_at_bound ? '<div class="warn mb10">Hệ số C chạm biên (0,2 hoặc 1,0): dữ liệu chưa đủ để đo C. Đặc tả yêu cầu xem lại trước khi khoá, nên đánh thêm.</div>' : ''}
    ${r.problems.length ? `<div class="warn mb10">${r.problems.map((x) => '• ' + esc(x)).join('<br>')}</div>` : ''}
    <div class="sum">${r.players.map((p) => `<div class="srow"><span class="n">${esc(p.nickname)}<small>bậc ${p.prior} · ${p.games} trận · ${p.partners} đồng đội</small></span>
      <span class="d" style="color:${p.start - p.prior > 0.5 ? 'var(--ok)' : p.start - p.prior < -0.5 ? 'var(--bad)' : 'var(--sub)'}">${Math.round(p.start)}<small style="font:600 12px 'Be Vietnam Pro';margin-left:6px;color:var(--sub)">${fmt1(p.start - p.prior)}</small></span></div>`).join('')}</div>
    <button class="${ready ? 'primary' : 'danger'}" type="button" id="ctBtn">${ready ? 'Xác nhận hoàn thành' : 'Hoàn thành dù chưa đủ điều kiện'}</button>`;
  $('#ctBtn').onclick = async () => {
    if (!isAdm()) return askPin(() => $('#ctBtn') && $('#ctBtn').click());
    const ok1 = ready ? await PB.ask({ t: 'Hoàn thành giai đoạn định hạng?', d: 'Điểm khởi đầu sẽ được chốt, không sửa trận định hạng được nữa, menu chuyển sang Xếp hạng.', ok: 'Hoàn thành', icon: 'check' })
      : await PB.ask({ t: 'Chưa đủ điều kiện theo luật', d: 'Hoàn thành bây giờ thì điểm khởi đầu kém chính xác. Vẫn hoàn thành?', ok: 'Vẫn hoàn thành', danger: true });
    if (!ok1) return;
    if (!ready && !await PB.ask({ t: 'Xác nhận lần 2', d: 'Hoàn thành định hạng khi chưa đủ điều kiện? Không quay lại được.', ok: 'Hoàn thành', danger: true })) return;
    const b = $('#ctBtn'); b.disabled = true; b.textContent = 'Đang hoàn thành…';
    try { await PB.post({ action: 'close_trial', force: !ready }); preview = null; toast('Đã hoàn thành giai đoạn định hạng'); refresh(); }
    catch (e) { toast('Chưa hoàn thành được: ' + (e.message || e)); b.disabled = false; b.textContent = 'Xác nhận hoàn thành'; }
  };
}

/* ================= khung chung ================= */
/* Không phải admin: báo và cho nhận quyền admin bằng mã quản trị (chỉ admin CLB biết). */
function askPin(after) {
  PB.match.askAdmin(me, () => {
    render(); toast('Tài khoản ' + me + ' đã có quyền admin'); loadPrivate();
    if (T && T.dirty) pushNow();
    if (typeof after === 'function') after();
  }, 'Ghi tỷ số, ghép trận, sửa thành viên và hoàn thành định hạng');
}

/* dấu của phần đang hiện (dữ liệu máy chủ + trạng thái buổi + lựa chọn trang), để bỏ qua lần vẽ lại không đổi gì */
const sigNow = () => PB.match.viewSig(M, SID, T, [tab, me, isAdm(), who, picking]);
function apply(model) {
  const oldT = T, oldSig = M && T ? sigNow() : '';
  M = model; me = PB.me(); loadErr = '';
  if (isAdm() && !PRIV) loadPrivate();
  choices = sessionChoices();
  if (!T || !T.dirty) {
    const want = SID && choices.some((d) => PB.sidOf(d) === SID) ? SID : (choices[0] ? PB.sidOf(choices[0]) : '');
    if (want) loadSession(want); else { SID = ''; T = null; }
  }
  /* dữ liệu mới về mà phần đang hiện y như cũ (thường gặp ngay sau khi admin điểm danh): giữ nguyên, khỏi vẽ lại */
  if (oldSig && sigNow() === oldSig) { T = oldT; return; }
  const focus = document.activeElement && document.activeElement.tagName === 'INPUT';
  if (!focus) render();
}
/* tự tải lại: khi mở lại màn hình và mỗi 45 giây, trừ lúc đang nhập dở */
const auto = PB.match.autoRefresh({ apply: (m) => apply(m), model: () => M, state: () => T });
const refresh = auto.refresh, softRefresh = auto.soft;
addEventListener('pb:members', () => { PRIV = null; refresh(); });
render();
PB.load((m) => { apply(m); },
  (e, hadCache) => { loadErr = String(e.message || e); if (!hadCache) render(); else toast('Chưa tải được bản mới, đang dùng bản lưu trên máy'); });
