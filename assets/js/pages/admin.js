/* Trang Chơi thật (từ khi admin hoàn thành định hạng): cùng bố cục với trang Định hạng.
 * Thành viên xem trận hôm nay, kết quả, điểm sau khi chốt; chỉ admin nhập tỷ số, thêm trận, chốt / mở lại buổi.
 * Tab: Hôm nay (điểm danh, ghép trận, nhập tỷ số; cuối tab admin chốt / mở lại buổi) · Lịch trận (số trận mỗi người + các buổi trước).
 * Ghép trận: bấm nút thì máy ghép khoảng 2 trận mỗi người có mặt, lưu lên Sheet (trận chưa có tỷ số, trạng thái planned) để mọi máy thấy cùng danh sách.
 * Trận đã có tỷ số thì khoá: thành viên không sửa / xoá được; admin vẫn sửa được trước khi chốt buổi.
 * Đọc/ghi Google Sheet qua PB (assets/js); phần dùng chung với trang Định hạng ở assets/js/pb-match.js. */
let M = null, loadErr = '';
const BRAND = PB.ui.TOPBAR;
const isAdm = () => PB.adminView();
let tab = PB.ls.get('pb_off_tab') === 'plan' ? 'plan' : 'today';
let me = PB.me();
let SID = '', choices = [], T = null;          // T: trạng thái buổi đang xem / nhập
const { $, esc, toast } = PB.ui;
const { DOW, DOW_LONG } = PB.ui, { check, pk, dm, openSheet, closeSheet } = PB.match;
const fmt1 = (v) => PB.ui.signed(v, 1);
const nm = (p) => PB.match.nameHtml(p, me);
const isMine = (m) => PB.match.isMine(m, me);


/* ================= buổi đang nhập ================= */
const offSid = (sid) => M.P.phaseOf(sid) === 'official';
const sessClosed = (sid) => !!M.sessions[sid] && M.sessions[sid].status === 'closed';
const hasPlayed = (sid) => !!M.sessions[sid] && M.sessions[sid].matches.some((m) => m.played);
/* buổi chọn được: buổi đang tới (tới 2 giờ sau giờ kết thúc) + 3 buổi trước + mọi buổi chơi thật còn chưa chốt có trận */
function sessionChoices() {
  const cur = PB.nextSession(M.P, new Date(), 2), out = [cur.date], d = new Date(cur.date);
  while (out.length < 4) { d.setDate(d.getDate() - 1); if (M.P.days.includes(d.getDay())) out.push(new Date(d)); }
  Object.values(M.sessions).filter((s) => s.phase === 'official' && s.status !== 'closed' && hasPlayed(s.sid) && !out.some((x) => PB.sidOf(x) === s.sid)).forEach((s) => out.push(s.date));
  return out.filter((x) => offSid(PB.sidOf(x))).sort((a, b) => b - a);
}
/* buổi chơi thật có trận mà chưa chốt, trước buổi đang xem: phải chốt theo thứ tự ngày */
const unclosedBefore = (sid) => Object.values(M.sessions).filter((s) => s.phase === 'official' && s.status !== 'closed' && s.sid < sid && hasPlayed(s.sid)).map((s) => s.sid).sort();
const laterClosed = (sid) => Object.values(M.sessions).some((s) => s.phase === 'official' && s.status === 'closed' && s.sid > sid);
function loadSession(sid) {
  SID = sid;
  T = PB.match.loadState(M, sid, 'pb_off_' + sid.replace(/-/g, ''), sessClosed(sid));
}
const persist = () => PB.match.persist(T);
const saver = PB.match.saver({ state: () => T, sid: () => SID, phase: 'official', saved: () => softRefresh(true), lostAdmin: () => { PB.setAdmin(false); render(); } });
const saveResults = saver.queue, pushNow = saver.push, showSync = saver.show;

/* ================= trận gợi ý ================= */
const ratingOf = (p) => (M.players[p] ? M.players[p].exact : 1000);
const teamPts = (t) => (ratingOf(t[0]) + ratingOf(t[1])) / 2;
const doneOk = () => T.done.filter((m) => check(m.sa, m.sb).s === 'ok');
/* trận đã ghép mà chưa có tỷ số (còn chờ đánh) */
const planned = () => T.done.filter((m) => check(m.sa, m.sb).s === 'todo');
/* điểm tạm tính trong buổi chưa chốt: cùng công thức máy chủ dùng lúc chốt (MIA Rating), tính trên máy theo thứ tự trận,
   không ghi vào Sheet. Điểm chính thức vẫn chỉ có khi chốt buổi (admin bấm hoặc máy chủ tự chốt 23:00). */
function provisional() {
  const P = M.P, out = { byMatch: new Map(), total: {} };
  if (!isFinite(P.C) || T.closed) return out;
  const R = {}, G = {}, get = (p) => (R[p] !== undefined ? R[p] : ratingOf(p)), games = (p) => (G[p] !== undefined ? G[p] : (M.players[p] || {}).games || 0);
  doneOk().forEach((m) => {
    const sa = +m.sa, sb = +m.sb, ra = (get(m.A[0]) + get(m.A[1])) / 2, rb = (get(m.B[0]) + get(m.B[1])) / 2;
    let d = PB.core(ra, rb, sa, sb, P.C);
    if (sa > sb && d < 0) d = 0;
    if (sb > sa && d > 0) d = 0;
    const ch = {};
    m.A.forEach((p) => { ch[p] = (games(p) < P.nNew ? P.kNew : P.kStd) * d; });
    m.B.forEach((p) => { ch[p] = -(games(p) < P.nNew ? P.kNew : P.kStd) * d; });
    Object.keys(ch).forEach((p) => { R[p] = get(p) + ch[p]; G[p] = games(p) + 1; out.total[p] = (out.total[p] || 0) + ch[p]; });
    out.byMatch.set(m.id, ch);
  });
  return out;
}
/* dòng điểm tạm tính dưới trận: 2 người cùng đội cùng mức thì gọn thành "đội trên / đội dưới", khác mức (người mới hệ số cao hơn) thì ghi từng người */
const pv = (v) => `<b style="color:${PB.ui.dcol(v)}">${fmt1(v)}</b>`;
function provLine(m, ch) {
  if (!ch) return '';
  const same = (t) => Math.abs(ch[t[0]] - ch[t[1]]) < 0.05;
  return `<small class="prov">Tạm tính: ${same(m.A) && same(m.B) ? `${pv(ch[m.A[0]])} / ${pv(ch[m.B[0]])} mỗi người`
    : [...m.A, ...m.B].map((p) => `${esc(p)} ${pv(ch[p])}`).join(' · ')}</small>`;
}
const PER_HEAD = 2;   // mỗi lần bấm Ghép trận: khoảng 2 trận mỗi người có mặt
const batchSize = () => Math.ceil(T.present.length * PER_HEAD / 4);
const ptsTag = (m) => `<small class="wholog">${Math.round(teamPts(m.A))} gặp ${Math.round(teamPts(m.B))} điểm</small>`;

/* ================= vẽ ================= */
function render() {
  if (!M) {
    $('#app').innerHTML = `${BRAND}<div class="empty load">${loadErr ? 'Chưa tải được dữ liệu. Kiểm tra mạng rồi tải lại trang.' : 'Đang tải dữ liệu…'}</div>`;
    $('#dock').style.display = 'none'; return;
  }
  $('#dock').style.display = 'none';
  const d = SID ? PB.dateOf(SID) : null;
  $('#app').innerHTML = `
    ${BRAND}
    ${d ? `<header><div>${SID > M.today ? '<div class="kick">Buổi tới</div>' : ''}<div class="dtitle">${DOW_LONG[d.getDay()]}, ${dm(SID)}${T && T.closed ? ' · <b class="c-ok">Đã chốt</b>' : ''}</div></div></header>` : ''}
    <div class="tabs4" role="group" aria-label="Mục">
      ${[['today', SID && SID > M.today ? 'Buổi tới' : 'Hôm nay'], ['plan', 'Lịch trận']].map(([k, l]) => `<button type="button" data-tab="${k}" aria-pressed="${tab === k}">${l}</button>`).join('')}
    </div>
    <div class="meta syncm" id="sync"></div>
    <div class="sec" id="body"></div>`;
  document.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { tab = b.dataset.tab; PB.ls.set('pb_off_tab', tab); render(); }; });
  if (!M.P.trialClosedAt) { $('#body').innerHTML = '<div class="empty">Đang ở giai đoạn định hạng. Chơi thật bắt đầu sau khi admin hoàn thành định hạng.</div><a class="addm btnlink" href="ghithu.html">Mở trang Định hạng ›</a>'; return; }
  if (!SID) { $('#body').innerHTML = `<div class="empty">Chưa có buổi chơi thật nào. Buổi đầu tiên: ${PB.dateOf(M.P.officialStart).toLocaleDateString('vi-VN')}.</div>`; return; }
  ({ today: renderToday, plan: renderPlan }[tab] || renderToday)();
  showSync();
}
/* tab Hôm nay luôn là buổi hôm nay (buổi đang tới). Admin mở buổi cũ để sửa / chốt (từ nhắc nhở hoặc tab Lịch trận) thì hiện 1 dòng báo + nút về hôm nay */
const curSid = () => (choices[0] ? PB.sidOf(choices[0]) : SID);
function otherDay() {
  const cur = curSid();
  if (SID === cur) return '';
  return `<div class="warn" style="margin:12px 0 0">Đang mở buổi ${DOW[PB.dateOf(SID).getDay()]} ${dm(SID)} để sửa hoặc chốt. <button type="button" class="ghost" data-day="${cur}" style="margin-left:6px">Về buổi hôm nay</button></div>`;
}
function remind() {
  const ub = unclosedBefore(SID);
  if (!ub.length) return '';
  return `<div class="warn" style="margin:12px 0 0">Buổi ${ub.map(dm).join(', ')} chưa chốt nên chưa tính điểm. Phải chốt theo thứ tự ngày.${isAdm() ? ` <button type="button" class="ghost" data-day="${ub[0]}" style="margin-left:6px">Mở buổi ${dm(ub[0])}</button>` : ''}</div>`;
}
function bindDays() {
  document.querySelectorAll('[data-day]').forEach((b) => {
    b.onclick = async () => {
      const sid = b.dataset.day; if (sid === SID) return;
      if (T && T.dirty) await pushNow();
      if (!choices.some((d) => PB.sidOf(d) === sid)) choices.push(PB.dateOf(sid));
      loadSession(sid); render();
    };
  });
}

/* ---- tab Hôm nay: điểm danh · 1 danh sách trận (đã đánh giữ chỗ, hiện tỷ số; chờ đánh có ô nhập) · nút ghép / thêm trận ---- */
let justSaved = '';
const draft = {};   // tỷ số đang gõ dở ở từng trận, dùng chung 2 tab
const rowT = (m, n) => `<span class="num">${n}</span><div class="t"><div class="a">${m.A.map(nm).join(' + ')}</div><div class="b">${m.B.map(nm).join(' + ')}</div>${ptsTag(m)}</div>`;
function matchList(canIn, adm) {
  const prov = provisional();
  return T.done.map((m, i) => {
    const c = check(m.sa, m.sb), n = i + 1;
    if (c.s === 'todo') return canIn
      ? `<div class="row todo${isMine(m) ? ' mine' : ''} g6" data-open="${esc(m.id)}">${rowT(m, n)}${PB.match.scoreCells(draft, m)}<button class="del" type="button" data-rm="${i}" aria-label="Bỏ trận chưa đánh">✕</button></div>`
      : `<div class="mrow${isMine(m) ? ' mine' : ''}">${rowT(m, n)}<span class="res c-sub fs12">chờ đánh</span></div>`;
    const aw = c.s === 'ok' && +m.sa > +m.sb;
    return `<div class="mrow played${m.id === justSaved ? ' justsaved' : ''}${isMine(m) ? ' mine' : ''}"><span class="num">${n}</span><div class="t"><div class="a" style="${aw ? '' : 'color:var(--sub);font-weight:500'}">${m.A.map(nm).join(' + ')}</div><div class="b" style="${aw ? 'color:var(--sub);font-weight:500' : ''}">${m.B.map(nm).join(' + ')}</div>${provLine(m, prov.byMatch.get(m.id))}${PB.match.whoLog(M, m.id, adm)}</div>
      <span class="res" style="color:${c.s === 'ok' ? 'var(--text)' : 'var(--bad)'}">${esc(m.sa)}–${esc(m.sb)}</span>${adm && !T.closed ? `<button class="ghost" type="button" data-edit="${i}">Sửa</button>` : '<span class="lk" aria-label="Đã khoá">🔒</span>'}</div>`;
  }).join('');
}
function renderToday() {
  const adm = isAdm(), open = !T.closed, canIn = PB.match.canEnter(T), wait = planned().length, nOk = doneOk().length;
  const genLbl = wait ? 'Ghép lại phần chưa đánh' : nOk ? `Ghép thêm · ${PER_HEAD} trận mỗi người` : `Ghép trận · ${PER_HEAD} trận mỗi người`;
  $('#body').innerHTML = `
    ${otherDay()}${remind()}
    ${T.closed ? `<div class="card"><h3>Buổi đã chốt<small>${nOk} trận</small></h3><div class="note">Điểm đã tính. Xem điểm từng người ở <a href="buoi.html#buoi-${SID.replace(/-/g, '')}" style="color:var(--lime)">chi tiết buổi ›</a></div></div>` : PB.match.presenceHtml(M, T)}
    <div class="card"><h3>${SID > M.today ? 'Trận buổi này' : 'Trận hôm nay'}<small>${nOk} đã đánh · ${wait} chờ đánh</small></h3>
      ${T.done.length ? matchList(canIn && open, adm) + (canIn ? '<div class="err mt6" id="todayErr"></div>' : '')
        : `<div class="note">${T.closed ? 'Buổi này không có trận.' : T.present.length < 4 ? 'Cần ít nhất 4 người có mặt. Chạm tên ở trên để điểm danh.' : canIn ? 'Điểm danh xong thì bấm <b>Ghép trận</b>.' : 'Chưa ghép trận.'}</div>`}
      ${open && canIn ? `<button class="primary wfull mt10" type="button" id="genBtn" ${T.present.length < 4 ? 'disabled' : ''}>${genLbl}</button>
        <button class="addm" type="button" id="addBtn">+ Thêm trận tự chọn</button>` : ''}
      ${open && nOk ? '<div class="note mt8">Trận đã có tỷ số được khoá. Nhập sai thì báo admin sửa trước khi chốt buổi.</div>' : ''}</div>
    ${closeBox()}`;
  bindDays();
  bindClose();
  PB.match.bindPresence(M, T, SID, adm, renderToday, toast);
  bindEnter(planned(), '#todayErr');
  document.querySelectorAll('[data-edit]').forEach((b) => { b.onclick = () => editDone(+b.dataset.edit); });
  document.querySelectorAll('[data-rm]').forEach((b) => { b.onclick = () => dropPlanned(+b.dataset.rm); });
  const gb = $('#genBtn'); if (gb) gb.onclick = genMatches;
  const ab = $('#addBtn'); if (ab) ab.onclick = openAdd;
  const js = renderToday.scroll && document.querySelector('.justsaved');
  if (js) { renderToday.scroll = false; js.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
}
/* ghép trận: khoảng 2 trận mỗi người có mặt, tính tiếp từ các trận đã đánh; trận chưa đánh cũ bị thay */
async function genMatches() {
  if (T.closed || !PB.match.canEnter(T)) return;
  if (T.present.length < 4) return toast('Cần ít nhất 4 người có mặt');
  const old = planned(), n = batchSize();
  if (!await PB.ask({ t: old.length ? `Ghép lại ${n} trận?` : `Ghép ${n} trận?`,
    d: `${T.present.length} người có mặt, mỗi người khoảng ${PER_HEAD} trận. Máy ưu tiên người đánh ít, đổi đồng đội, hai đội gần điểm nhau.` + (old.length ? `\nBỏ ${old.length} trận chưa đánh, giữ các trận đã có tỷ số.` : ''),
    ok: old.length ? 'Ghép lại' : 'Ghép trận', icon: 'check' })) return;
  T.done = T.done.filter((m) => !old.includes(m));
  const ids = new Set(T.done.map((m) => m.id));
  PB.match.suggest(M, SID, T.present, doneOk(), n).forEach((m) => {
    let id = m.id; while (ids.has(id)) id += 'x';
    ids.add(id); T.done.push({ id, A: m.A, B: m.B, sa: '', sb: '' });
  });
  old.forEach((m) => { delete draft[m.id]; });
  saveResults(); render(); toast(`Đã ghép ${n} trận`);
}
async function dropPlanned(i) {
  const m = T.done[i]; if (!m || check(m.sa, m.sb).s !== 'todo' || !PB.match.canEnter(T)) return;
  if (!await PB.ask({ t: 'Bỏ trận chưa đánh này?', d: `${m.A.join(' + ')} gặp ${m.B.join(' + ')}`, ok: 'Bỏ trận', danger: true, icon: 'trash' })) return;
  T.done.splice(i, 1); delete draft[m.id]; saveResults(); render();
}

/* ---- nhập / sửa / thêm trận ---- */
function needAdmin(after) {
  if (isAdm()) return false;
  PB.match.askAdmin(me, () => { render(); toast('Tài khoản ' + me + ' đã có quyền admin'); if (T && T.dirty) pushNow(); if (typeof after === 'function') after(); }, 'Ghi tỷ số, thêm trận và chốt buổi');
  return true;
}
function saveOne(m, sa, sb) {
  const cur = T.done.find((x) => x.id === m.id);
  if (cur) { cur.sa = sa; cur.sb = sb; } else T.done.push({ id: m.id, A: m.A.slice(), B: m.B.slice(), sa, sb });
  [...m.A, ...m.B].forEach((p) => { if (!T.present.includes(p)) T.present.push(p); });
  T.present = M.names.filter((x) => T.present.includes(x));
  delete draft[m.id];
  justSaved = m.id; renderToday.scroll = true;
  saveResults();
}
/* ô nhập tỷ số ngay trên dòng trận gợi ý (giống trang Định hạng) */
function bindEnter(list, errSel) {
  PB.match.bindScoreRows(list, draft, () => $(errSel), (m) => `${m.A.join(' + ')} gặp ${m.B.join(' + ')}`, (m, sa, sb) => {
    if (T.closed) return toast('Buổi đã chốt. Admin mở lại buổi (cuối mục Hôm nay) rồi mới sửa');
    if (!PB.match.canEnter(T) && needAdmin(() => {})) return;
    if (T.done.some((x) => x.id === m.id && check(x.sa, x.sb).s !== 'todo')) return toast('Trận này đã có tỷ số');
    saveOne(m, sa, sb); render(); toast(`Đã ghi ${sa}–${sb} vào buổi ${dm(SID)}`);
  });
}
/* sửa / xoá trận đã có tỷ số: chỉ admin, trước khi chốt buổi */
function editDone(i) {
  if (T.closed) return toast('Buổi đã chốt. Admin mở lại buổi (cuối mục Hôm nay) rồi mới sửa');
  if (needAdmin(() => editDone(i))) return;
  const m = T.done[i]; if (!m) return;
  PB.match.scoreSheet({ match: m, title: 'Sửa kết quả', intro: `${m.A.map(esc).join(' + ')} gặp ${m.B.map(esc).join(' + ')}`, sa: m.sa, sb: m.sb, saveText: 'Lưu',
    onSave: (sa, sb) => { m.sa = sa; m.sb = sb; closeSheet(); saveResults(); render(); toast('Đã sửa kết quả'); },
    delText: 'Xoá trận này',
    onDelete: async () => { if (!await PB.ask({ t: 'Xoá trận này?', d: 'Tỷ số đã nhập sẽ mất.', ok: 'Xoá trận', danger: true, icon: 'trash' })) return; T.done.splice(i, 1); closeSheet(); saveResults(); render(); toast('Đã xoá trận'); } });
}
/* trận anh em tự chọn đội: chạm 2 người đội A, 2 người đội B rồi nhập tỷ số */
function openAdd() {
  if (!PB.match.canEnter(T) && needAdmin(openAdd)) return;
  const sel = { A: [], B: [] }, pool = T.present.length >= 4 ? T.present : M.names;
  let sa = '', sb = '';
  const draw = () => {
    const full = sel.A.length === 2 && sel.B.length === 2;
    openSheet(`<h2>Thêm trận tự chọn</h2><p>Chạm 2 người đội A rồi 2 người đội B, sau đó nhập tỷ số.</p>
      <div class="slots"><div class="slot${sel.A.length < 2 ? ' on' : ''}"><small>ĐỘI A</small><div>${sel.A.map(esc).join(' + ') || '—'}</div></div>
        <div class="slot${sel.A.length === 2 && sel.B.length < 2 ? ' on' : ''}"><small>ĐỘI B</small><div>${sel.B.map(esc).join(' + ') || '—'}</div></div></div>
      <div class="pick">${pool.map((n) => `<button type="button" data-s="${esc(n)}" class="${sel.A.includes(n) ? 'A' : sel.B.includes(n) ? 'B' : ''}">${esc(n)}</button>`).join('')}</div>
      <div class="scorebox"><input class="sc" id="sA" inputmode="numeric" maxlength="2" placeholder="A" aria-label="Điểm đội A" value="${esc(sa)}" ${full ? '' : 'disabled'}><b>–</b><input class="sc" id="sB" inputmode="numeric" maxlength="2" placeholder="B" aria-label="Điểm đội B" value="${esc(sb)}" ${full ? '' : 'disabled'}></div>
      <div class="err tc" id="sErr"></div>
      <button class="primary" id="saveM" type="button" disabled>Lưu trận</button>
      <button class="addm" id="planM" type="button" ${full ? '' : 'disabled'}>Chưa đánh · thêm vào danh sách chờ</button>`);
    document.querySelectorAll('[data-s]').forEach((b) => {
      b.onclick = () => {
        const n = b.dataset.s;
        if (sel.A.includes(n)) sel.A = sel.A.filter((x) => x !== n);
        else if (sel.B.includes(n)) sel.B = sel.B.filter((x) => x !== n);
        else if (sel.A.length < 2) sel.A.push(n);
        else if (sel.B.length < 2) sel.B.push(n);
        draw();
      };
    });
    const iA = $('#sA'), iB = $('#sB'), sv = $('#saveM'), er = $('#sErr');
    const upd = () => {
      iA.value = iA.value.replace(/\D/g, ''); iB.value = iB.value.replace(/\D/g, ''); sa = iA.value; sb = iB.value;
      const c = check(sa, sb); sv.disabled = !full || c.s !== 'ok'; er.textContent = c.s === 'bad' ? c.why : '';
      if (iA.value.length === 2 && document.activeElement === iA) iB.focus();
    };
    iA.oninput = upd; iB.oninput = upd; upd();
    $('#planM').onclick = () => { if (!full) return; T.done.push({ id: 'O' + SID.replace(/-/g, '') + '-c' + Date.now().toString(36), A: sel.A.slice(), B: sel.B.slice(), sa: '', sb: '' }); closeSheet(); saveResults(); render(); toast('Đã thêm vào danh sách chờ'); };
    sv.onclick = () => { saveOne({ id: 'O' + SID.replace(/-/g, '') + '-c' + Date.now().toString(36), A: sel.A, B: sel.B }, sa, sb); closeSheet(); render(); toast('Đã ghi trận'); };
    if (full) iA.focus();
  };
  draw();
}

/* ---- tab Lịch trận: các buổi đã đánh (cả định hạng), mới nhất trước; chạm để xem chi tiết (tỷ số, ngôi sao buổi, điểm +/-) ---- */
let pastAll = false;
const PAST_N = 8;
function renderPlan() {
  const adm = isAdm();
  const past = Object.values(M.sessions).filter((s) => s.sid !== SID && hasPlayed(s.sid)).sort((a, b) => (a.sid < b.sid ? 1 : -1));
  const shown = pastAll ? past : past.slice(0, PAST_N);
  const row = (s) => {
    const pl = s.matches.filter((m) => m.played), people = new Set(pl.flatMap((m) => [...m.A, ...m.B]));
    const mine = me ? pl.filter((m) => m.A.includes(me) || m.B.includes(me)) : [];
    const w = mine.filter((m) => (m.A.includes(me) ? m.sa > m.sb : m.sb > m.sa)).length;
    const r = me && s.status === 'closed' && (M.rowsBySid[s.sid] || {})[me];
    const tag = s.phase === 'trial' ? '<span class="pl">Định hạng</span>' : s.status !== 'closed' ? '<span class="pl wait">Chờ chốt</span>' : '';
    return `<a class="sessr" href="buoi.html#buoi-${s.sid.replace(/-/g, '')}"><span class="db"><small>${DOW[s.date.getDay()]}</small><b>${dm(s.sid)}</b></span>
      <span class="sm"><b>${people.size} người · ${pl.length} trận</b><small>${!me ? '' : mine.length ? `Bạn ${w}T–${mine.length - w}B` + (r && s.phase === 'official' ? ` · <b style="color:${PB.ui.dcol(r.delta)}">${fmt1(r.delta)}</b>` : '') : 'Bạn không đánh'}</small></span>${tag}<span class="cv">›</span></a>
      ${adm && s.phase === 'official' && s.status !== 'closed' ? `<button class="ghost" type="button" data-day="${s.sid}" style="width:100%;margin:-2px 0 8px;height:38px">Mở buổi ${dm(s.sid)} để sửa hoặc chốt</button>` : ''}`;
  };
  $('#body').innerHTML = `
    <div class="sessl">${shown.length ? shown.map(row).join('') : '<div class="note">Chưa có buổi nào có kết quả.</div>'}</div>
    ${past.length > PAST_N ? `<button class="addm" type="button" id="pastMore">${pastAll ? 'Thu gọn' : `Xem thêm ${past.length - PAST_N} buổi`}</button>` : ''}`;
  bindDays();
  const pm = $('#pastMore'); if (pm) pm.onclick = () => { pastAll = !pastAll; renderPlan(); };
}

/* ---- chốt / mở lại buổi: cuối tab Hôm nay, chỉ admin thấy ---- */
function closeBox() {
  if (!isAdm()) return '';
  const ok = doneOk(), bad = T.done.filter((m) => check(m.sa, m.sb).s === 'bad'), ub = unclosedBefore(SID);
  if (T.closed) return laterClosed(SID) ? '<div class="note mt10">Đã có buổi sau được chốt nên không mở lại được buổi này.</div>'
    : '<button class="ghost" type="button" id="reopenS" style="width:100%;height:44px;margin-top:12px">Mở lại buổi để sửa</button>';
  return `<div class="card"><h3>Chốt buổi ${dm(SID)}<small>${ok.length} trận hợp lệ</small></h3>
    <div class="note">Chốt xong máy chủ tính điểm chính thức theo luật MIA Rating, bảng xếp hạng cập nhật. Không ai bấm thì 23:00 máy chủ tự chốt (nếu không còn trận sai luật). Cần sửa thì mở lại buổi.</div>
    <button class="primary wfull mt10" type="button" id="closeS" ${!ok.length || bad.length || ub.length ? 'disabled' : ''}>Chốt buổi · ${ok.length} trận</button>
    <div class="err tc">${bad.length ? 'Còn trận sai luật: bấm Sửa ở danh sách trên.' : ub.length ? `Chốt buổi ${ub.map(dm).join(', ')} trước.` : !ok.length ? 'Buổi chưa có trận nào có tỷ số.' : ''}</div></div>`;
}
function bindClose() {
  const ok = doneOk(), people = new Set(ok.flatMap((m) => [...m.A, ...m.B]));
  const cs = $('#closeS');
  if (cs) cs.onclick = async () => {
    if (needAdmin()) return;
    const left = planned();
    if (!await PB.ask({ t: `Chốt buổi ${dm(SID)}?`, d: `Tính điểm cho ${people.size} người từ ${ok.length} trận. Cần sửa thì mở lại buổi.` + (left.length ? `\nBỏ ${left.length} trận chưa đánh.` : ''), ok: 'Chốt buổi', icon: 'check' })) return;
    cs.disabled = true; cs.textContent = 'Đang lưu và chốt…';
    if (left.length) { T.done = T.done.filter((m) => !left.includes(m)); T.dirty = true; }
    if (T.dirty && !await pushNow()) { toast('Chưa lưu được nên chưa chốt. ' + saver.msg); render(); return; }
    try { await PB.post({ action: 'close_session', session_id: SID }); }
    catch (e) { toast('Chưa chốt được: ' + (e.message || e)); render(); return; }
    T.closed = true; persist(); toast('Đã chốt buổi, điểm đã cập nhật'); refresh();
  };
  const ro = $('#reopenS');
  if (ro) ro.onclick = async () => {
    if (needAdmin()) return;
    if (!await PB.ask({ t: `Mở lại buổi ${dm(SID)}?`, d: 'Điểm của buổi sẽ được gỡ. Sửa xong chốt lại thì máy tính lại.', ok: 'Mở lại', icon: 'edit' })) return;
    ro.disabled = true; ro.textContent = 'Đang mở lại…';
    try { await PB.post({ action: 'reopen_session', session_id: SID }); T.closed = false; persist(); toast('Đã mở lại buổi'); refresh(); }
    catch (e) { toast('Chưa mở lại được: ' + (e.message || e)); render(); }
  };
}

/* ================= tải dữ liệu ================= */
/* dấu của phần đang hiện (dữ liệu máy chủ + trạng thái buổi + lựa chọn trang), để bỏ qua lần vẽ lại không đổi gì */
const sigNow = () => PB.match.viewSig(M, SID, T, [tab, me, isAdm()]);
function apply(model) {
  const oldT = T, oldSig = M && T ? sigNow() : '';
  M = model; me = PB.me(); loadErr = '';
  choices = M.P.trialClosedAt ? sessionChoices() : [];
  if (!T || !T.dirty) {
    const want = SID && (choices.some((d) => PB.sidOf(d) === SID) || M.sessions[SID]) ? SID : (choices[0] ? PB.sidOf(choices[0]) : '');
    if (want) loadSession(want); else { SID = ''; T = null; }
  } else if (sessClosed(SID)) T.closed = true;
  /* dữ liệu mới về mà phần đang hiện y như cũ (thường gặp ngay sau khi admin điểm danh): giữ nguyên, khỏi vẽ lại */
  if (oldSig && sigNow() === oldSig) { T = oldT; return; }
  const focus = document.activeElement && document.activeElement.tagName === 'INPUT';
  if (!focus) render();
}
/* tự tải lại: khi mở lại màn hình và mỗi 45 giây, trừ lúc đang nhập dở */
const auto = PB.match.autoRefresh({ apply: (m) => apply(m), model: () => M, state: () => T });
const refresh = auto.refresh, softRefresh = auto.soft;
addEventListener('pb:members', () => refresh());
render();
PB.load((m) => { apply(m); },
  (e, hadCache) => { loadErr = String(e.message || e); if (!hadCache) render(); else toast('Chưa tải được bản mới, đang dùng bản lưu trên máy'); });
