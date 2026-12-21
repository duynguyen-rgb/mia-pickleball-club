/* Trang Chơi thật (từ khi admin hoàn thành định hạng): cùng bố cục với trang Định hạng.
 * Thành viên xem trận hôm nay, kết quả, điểm sau khi chốt; chỉ admin nhập tỷ số, thêm trận, chốt / mở lại buổi.
 * Tab: Hôm nay (điểm danh, trận gợi ý tiếp theo, trận đã đánh) · Lịch trận (toàn bộ trận gợi ý + các buổi trước) · Chốt buổi.
 * Trận gợi ý không lưu: mọi máy tự tính giống nhau từ người có mặt, trận đã đánh và điểm hiện tại.
 * Đọc/ghi Google Sheet qua PB (assets/js); phần dùng chung với trang Định hạng ở assets/js/pb-match.js. */
let M = null, loadErr = '';
const BRAND = PB.ui.TOPBAR;
const isAdm = () => PB.adminView();
let tab = PB.ls.get('pb_off_tab') || 'today';
let me = PB.me();
let SID = '', choices = [], T = null;          // T: trạng thái buổi đang xem / nhập
const { $, esc, toast } = PB.ui;
const { DOW, DOW_LONG } = PB.ui, { check, pk, dm, openSheet, closeSheet } = PB.match;
const fmt1 = (v) => PB.ui.signed(v, 1);
const nm = (p) => PB.match.nameHtml(p, me);
const isMine = (m) => PB.match.isMine(m, me);

const SHOW_NEXT = 6;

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
/* trận gợi ý: thuật toán dùng chung ở pb-match (Trang chủ cũng dùng để báo "trận tiếp theo của bạn") */
const suggest = (n) => PB.match.suggest(M, SID, T.present, T.done, n);
/* số trận gợi ý cho cả buổi: mỗi người có mặt khoảng 4 trận, trừ phần đã đánh */
const planSize = () => Math.max(0, Math.ceil(T.present.length * 4 / 4) - doneOk().length);
const busySet = () => new Set(T.live.flatMap((m) => [...m.A, ...m.B]));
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
    <header><div><h1>Chơi thật</h1>${d ? `<div class="meta">${DOW_LONG[d.getDay()]} ${dm(SID)}${T && T.closed ? ' · <b class="c-ok">Đã chốt</b>' : ''}</div>` : ''}</div></header>
    <div class="tabs4" role="group" aria-label="Mục">
      ${[['today', 'Hôm nay'], ['plan', 'Lịch trận'], ['close', 'Chốt buổi']].map(([k, l]) => `<button type="button" data-tab="${k}" aria-pressed="${tab === k}">${l}</button>`).join('')}
    </div>
    <div class="meta syncm" id="sync"></div>
    <div class="sec" id="body"></div>`;
  document.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { tab = b.dataset.tab; PB.ls.set('pb_off_tab', tab); render(); }; });
  if (!M.P.trialClosedAt) { $('#body').innerHTML = '<div class="empty">Đang ở giai đoạn định hạng. Chơi thật bắt đầu sau khi admin hoàn thành định hạng.</div><a class="addm btnlink" href="ghithu.html">Mở trang Định hạng ›</a>'; return; }
  if (!SID) { $('#body').innerHTML = `<div class="empty">Chưa có buổi chơi thật nào. Buổi đầu tiên: ${PB.dateOf(M.P.officialStart).toLocaleDateString('vi-VN')}.</div>`; return; }
  ({ today: renderToday, plan: renderPlan, close: renderClose }[tab] || renderToday)();
  showSync();
}
/* chọn buổi (chỉ admin) + nhắc buổi trước chưa chốt */
function dayPicker() {
  if (!isAdm() || choices.length < 2) return '';
  return `<div class="opts" style="margin:6px 0 0;flex-wrap:wrap">Buổi <span class="grp">${choices.map((d) => `<button type="button" class="${PB.sidOf(d) === SID ? 'on' : ''}" data-day="${PB.sidOf(d)}">${DOW[d.getDay()]} ${dm(PB.sidOf(d))}</button>`).join('')}</span></div>`;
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

/* ---- tab Hôm nay ---- */
let justSaved = '';
const draft = {};   // tỷ số đang gõ dở ở từng trận gợi ý, dùng chung 2 tab
function doneRows(list, canEdit) {
  return list.map((m) => { const c = check(m.sa, m.sb), aw = c.s === 'ok' && +m.sa > +m.sb, i = T.done.indexOf(m);
    return `<div class="mrow played${m.id === justSaved ? ' justsaved' : ''}${isMine(m) ? ' mine' : ''}"><div class="t"><div class="a" style="${aw ? '' : 'color:var(--sub);font-weight:500'}">${m.A.map(nm).join(' + ')}</div><div class="b" style="${aw ? 'color:var(--sub);font-weight:500' : ''}">${m.B.map(nm).join(' + ')}</div>${PB.match.whoLog(M, m.id, isAdm())}</div>
      <span class="res" style="color:${c.s === 'ok' ? 'var(--text)' : 'var(--bad)'}">${esc(m.sa)}–${esc(m.sb)}</span>${canEdit ? `<button class="ghost" type="button" data-edit="${i}">Sửa</button>` : ''}</div>`; }).join('');
}
function renderToday() {
  const adm = isAdm(), open = !T.closed, busy = busySet(), canIn = PB.match.canEnter(T);
  const next = suggest(Math.max(planSize(), SHOW_NEXT)).filter((m) => ![...m.A, ...m.B].some((p) => busy.has(p))).slice(0, SHOW_NEXT);
  const done = T.done.slice().reverse();
  $('#body').innerHTML = `
    ${dayPicker()}${remind()}
    ${T.closed ? `<div class="card"><h3>Buổi đã chốt<small>${doneOk().length} trận</small></h3><div class="note">Điểm đã tính. Xem điểm từng người ở mục <b>Chốt buổi</b>.</div></div>` : PB.match.presenceHtml(M, T)}
    ${open ? `<div class="card"><h3>Trận tiếp theo<small>${T.present.length < 4 ? 'cần ít nhất 4 người có mặt' : 'gợi ý theo người có mặt'}</small></h3>
      ${next.length ? next.map((m) => canIn ? `<div class="row ${PB.match.rowState(draft, m)}${isMine(m) ? ' mine' : ''} g6" data-open="${esc(m.id)}">${teamsT(m)}${PB.match.scoreCells(draft, m)}</div>`
        : `<div class="mrow${isMine(m) ? ' mine' : ''}">${teamsT(m)}<span class="res c-sub fs12">gợi ý</span></div>`).join('') + (canIn ? '<div class="err mt6" id="nextErr"></div>' : '')
        : `<div class="note">${T.present.length < 4 ? 'Chạm tên người có mặt ở trên để máy gợi ý trận.' : 'Hết trận gợi ý.'}</div>`}
      ${adm ? '<button class="addm" type="button" id="addBtn">+ Thêm trận tự chọn</button>' : ''}</div>` : ''}
    <div class="card"><h3>Đã đánh buổi này<small>${doneOk().length} trận</small></h3>
      ${done.length ? doneRows(done, adm && open) : '<div class="note">Chưa có trận nào.</div>'}</div>`;
  bindDays();
  PB.match.bindPresence(M, T, SID, adm, renderToday, toast);
  bindEnter(next, '#nextErr');
  document.querySelectorAll('[data-edit]').forEach((b) => { b.onclick = () => editDone(+b.dataset.edit); });
  const ab = $('#addBtn'); if (ab) ab.onclick = openAdd;
  const js = renderToday.scroll && document.querySelector('.justsaved');
  if (js) { renderToday.scroll = false; js.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
}

/* ---- nhập / sửa / thêm trận ---- */
function needAdmin(after) {
  if (isAdm()) return false;
  PB.match.askAdmin(me, () => { render(); toast('Tài khoản ' + me + ' đã có quyền admin'); if (T && T.dirty) pushNow(); if (typeof after === 'function') after(); }, 'Ghi tỷ số, thêm trận và chốt buổi');
  return true;
}
function saveOne(m, sa, sb) {
  T.done.push({ id: m.id, A: m.A.slice(), B: m.B.slice(), sa, sb });
  [...m.A, ...m.B].forEach((p) => { if (!T.present.includes(p)) T.present.push(p); });
  T.present = M.names.filter((x) => T.present.includes(x));
  delete draft[m.id];
  justSaved = m.id; renderToday.scroll = true;
  saveResults();
}
const teamsT = (m) => `<div class="t"><div class="a">${m.A.map(nm).join(' + ')}</div><div class="b">${m.B.map(nm).join(' + ')}</div>${ptsTag(m)}</div>`;
/* ô nhập tỷ số ngay trên dòng trận gợi ý (giống trang Định hạng) */
function bindEnter(list, errSel) {
  PB.match.bindScoreRows(list, draft, () => $(errSel), (m) => `${m.A.join(' + ')} gặp ${m.B.join(' + ')}`, (m, sa, sb) => {
    if (T.closed) return toast('Buổi đã chốt. Mở lại ở mục Chốt buổi rồi mới sửa');
    if (!PB.match.canEnter(T) && needAdmin(() => {})) return;
    if (T.done.some((x) => x.id === m.id)) return;
    saveOne(m, sa, sb); render(); toast(`Đã ghi ${sa}–${sb} vào buổi ${dm(SID)}`);
  });
}
function editDone(i) {
  if (needAdmin(() => editDone(i))) return;
  const m = T.done[i]; if (!m) return;
  PB.match.scoreSheet({ match: m, title: 'Sửa kết quả', intro: `${m.A.map(esc).join(' + ')} gặp ${m.B.map(esc).join(' + ')}`, sa: m.sa, sb: m.sb, saveText: 'Lưu',
    onSave: (sa, sb) => { m.sa = sa; m.sb = sb; closeSheet(); saveResults(); render(); toast('Đã sửa kết quả'); },
    delText: 'Xoá trận này',
    onDelete: async () => { if (!await PB.ask({ t: 'Xoá trận này?', d: 'Tỷ số đã nhập sẽ mất.', ok: 'Xoá trận', danger: true, icon: 'trash' })) return; T.done.splice(i, 1); closeSheet(); saveResults(); render(); toast('Đã xoá trận'); } });
}
/* trận anh em tự chọn đội: chạm 2 người đội A, 2 người đội B rồi nhập tỷ số */
function openAdd() {
  if (needAdmin(openAdd)) return;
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
      <button class="primary" id="saveM" type="button" disabled>Lưu trận</button>`);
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
    sv.onclick = () => { saveOne({ id: 'O' + SID.replace(/-/g, '') + '-c' + Date.now().toString(36), A: sel.A, B: sel.B }, sa, sb); closeSheet(); render(); toast('Đã ghi trận'); };
    if (full) iA.focus();
  };
  draw();
}

/* ---- tab Lịch trận: toàn bộ trận gợi ý của buổi + các buổi chơi thật trước ---- */
function renderPlan() {
  const adm = isAdm(), list = T.closed ? [] : suggest(planSize()), busy = busySet(), canIn = PB.match.canEnter(T);
  const per = {}; T.present.forEach((p) => { per[p] = 0; }); doneOk().forEach((m) => [...m.A, ...m.B].forEach((p) => { if (per[p] !== undefined) per[p]++; }));
  const plan = Object.assign({}, per); list.forEach((m) => [...m.A, ...m.B].forEach((p) => { if (plan[p] !== undefined) plan[p]++; }));
  const past = Object.values(M.sessions).filter((s) => s.phase === 'official' && s.sid !== SID && hasPlayed(s.sid)).sort((a, b) => (a.sid < b.sid ? 1 : -1)).slice(0, 6);
  $('#body').innerHTML = `
    ${dayPicker()}
    ${T.closed ? '' : `<div class="card"><h3>Lịch gợi ý buổi ${dm(SID)}<small>${list.length} trận · ${T.present.length} người</small></h3>
      ${list.length ? list.map((m, i) => canIn && ![...m.A, ...m.B].some((p) => busy.has(p)) ? `<div class="row ${PB.match.rowState(draft, m)}${isMine(m) ? ' mine' : ''} g6" data-open="${esc(m.id)}"><span class="num">${i + 1}</span>${teamsT(m)}${PB.match.scoreCells(draft, m)}</div>`
        : `<div class="mrow${isMine(m) ? ' mine' : ''}"><span class="num">${i + 1}</span>${teamsT(m)}</div>`).join('') + (canIn ? '<div class="err mt6" id="planErr"></div>' : '')
        : `<div class="note">${T.present.length < 4 ? 'Cần ít nhất 4 người có mặt. Điểm danh ở mục Hôm nay.' : 'Mỗi người đã đủ khoảng 4 trận.'}</div>`}
      ${T.present.length ? `<details class="mt8"><summary class="note" style="cursor:pointer">Số trận mỗi người (đã đánh + gợi ý)</summary>
        ${T.present.map((p) => `<div class="srow" style="min-height:36px"><span class="n">${esc(p)} <small style="display:inline">· ${Math.round(ratingOf(p))} điểm</small></span><span class="d" style="font-size:16px">${per[p]} + ${plan[p] - per[p]}</span></div>`).join('')}</details>` : ''}
      <div class="note mt8">Máy gợi ý để mỗi người đánh khoảng 4 trận, ưu tiên người đánh ít, đổi đồng đội, hai đội gần điểm nhau. Đánh khác lịch cũng được: admin bấm <b>+ Thêm trận tự chọn</b> ở mục Hôm nay.</div></div>`}
    ${past.map((s) => `<div class="card"><h3>${DOW_LONG[s.date.getDay()]} ${dm(s.sid)}<small>${s.matches.filter((m) => m.played).length} trận · ${s.status === 'closed' ? 'đã chốt' : '<span style="color:var(--orange)">chưa chốt</span>'}</small></h3>
      ${s.matches.filter((m) => m.played).map((m) => { const aw = m.sa > m.sb; return `<div class="mrow${isMine(m) ? ' mine' : ''}"><div class="t"><div class="a" style="${aw ? '' : 'color:var(--sub);font-weight:500'}">${m.A.map(nm).join(' + ')}</div><div class="b" style="${aw ? 'color:var(--sub);font-weight:500' : ''}">${m.B.map(nm).join(' + ')}</div></div><span class="res">${m.sa}–${m.sb}</span></div>`; }).join('')}
      ${adm && s.status !== 'closed' ? `<button class="ghost" type="button" data-day="${s.sid}" style="width:100%;margin-top:8px;height:40px">Mở buổi này để sửa hoặc chốt</button>` : ''}</div>`).join('')}`;
  bindDays();
  bindEnter(list, '#planErr');
}

/* ---- tab Chốt buổi ---- */
function renderClose() {
  const adm = isAdm(), ok = doneOk(), bad = T.done.filter((m) => check(m.sa, m.sb).s === 'bad'), ub = unclosedBefore(SID);
  const people = new Set(ok.flatMap((m) => [...m.A, ...m.B]));
  const rows = Object.values(M.rowsBySid[SID] || {}).sort((a, b) => b.delta - a.delta);
  const canReopen = adm && T.closed && !laterClosed(SID);
  $('#body').innerHTML = `
    ${dayPicker()}${remind()}
    <div class="card"><h3>Buổi ${dm(SID)}<small>${T.closed ? '<b class="c-ok">đã chốt</b>' : 'chưa chốt'}</small></h3>
      <div class="big3 m0"><div><b>${ok.length}</b><small>trận hợp lệ</small></div><div><b>${people.size}</b><small>người đánh</small></div><div><b style="color:${bad.length ? 'var(--bad)' : 'inherit'}">${bad.length}</b><small>trận sai</small></div></div>
      ${!T.closed ? `<div class="note" style="margin-top:10px">Chốt xong thì máy chủ tính điểm của buổi theo luật MIA Rating, bảng xếp hạng cập nhật. Cần sửa thì mở lại buổi.</div>
        ${adm ? `<button class="primary wfull mt10" type="button" id="closeS" ${!ok.length || bad.length || ub.length ? 'disabled' : ''}>Chốt buổi · ${ok.length} trận</button>
        <div class="err tc">${bad.length ? 'Còn trận sai luật: sửa ở mục Hôm nay.' : ub.length ? `Chốt buổi ${ub.map(dm).join(', ')} trước.` : !ok.length ? 'Buổi chưa có trận nào.' : ''}</div>` : ''}` : ''}</div>
    ${T.closed ? `<div class="card"><h3>Điểm sau buổi<small>${rows.length} người</small></h3>
      ${rows.length ? `<div class="sum">${rows.map((r, i) => `<div class="srow"><span class="n">${i === 0 && r.delta > 0.05 ? '⭐ ' : ''}${nm(r.name)}<small>${Math.round(r.before)} → ${Math.round(r.after)}</small></span><span class="d" style="color:${PB.ui.dcol(r.delta)}">${fmt1(r.delta)}</span></div>`).join('')}</div>` : '<div class="note">Đang tải điểm…</div>'}
      ${canReopen ? '<button class="ghost" type="button" id="reopenS" style="width:100%;height:44px">Mở lại buổi để sửa</button>' : adm && T.closed ? '<div class="note">Đã có buổi sau được chốt nên không mở lại được buổi này.</div>' : ''}</div>` : ''}`;
  bindDays();
  const cs = $('#closeS');
  if (cs) cs.onclick = async () => {
    if (needAdmin()) return;
    if (!await PB.ask({ t: `Chốt buổi ${dm(SID)}?`, d: `Tính điểm cho ${people.size} người từ ${ok.length} trận. Cần sửa thì mở lại buổi.`, ok: 'Chốt buổi', icon: 'check' })) return;
    cs.disabled = true; cs.textContent = 'Đang lưu và chốt…';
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
    try { await PB.post({ action: 'reopen_session', session_id: SID }); T.closed = false; persist(); toast('Đã mở lại buổi'); tab = 'today'; PB.ls.set('pb_off_tab', tab); refresh(); }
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
