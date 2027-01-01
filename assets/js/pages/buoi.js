/* Trang Buổi chơi: buổi kế tiếp (ai đi, báo đi / nghỉ), các buổi gần đây và chi tiết từng buổi.
 * Dữ liệu thật qua PB (assets/js). Đăng ký đi / nghỉ dùng chung PB.attend với Trang chủ. */
let M = null, loadErr = '', picking = false, busy = false, me = PB.me();
const pending = {};   // lựa chọn đi / nghỉ vừa bấm, chờ máy chủ xác nhận
const { $, esc, dshort, hhmm, dcol, toast, DOW, DOW_LONG } = PB.ui;
const av = (n) => PB.ui.avatar(M, n);
const fmt = (v) => PB.ui.signed(v, 1);
const header = PB.ui.TOPBAR;

/* ---- tóm tắt 1 buổi ---- */
function summary(s) {
  const played = s.matches.filter((m) => m.played);
  const closed = s.status === 'closed', rows = M.rowsBySid[s.sid] || {};
  const sum = {};
  played.forEach((m) => {
    const aw = m.sa > m.sb;
    m.A.forEach((p) => { (sum[p] ||= { w: 0, l: 0 }); aw ? sum[p].w++ : sum[p].l++; });
    m.B.forEach((p) => { (sum[p] ||= { w: 0, l: 0 }); aw ? sum[p].l++ : sum[p].w++; });
  });
  const scored = s.phase === 'official' && closed;
  Object.keys(sum).forEach((p) => { sum[p].d = scored && rows[p] ? rows[p].delta : null; });
  const going = Object.entries(s.attendance).filter(([, v]) => v === 'going' || v === 'present').map(([n]) => n);
  const players = Array.from(new Set([...going, ...played.flatMap((m) => [...m.A, ...m.B])]));
  return { played, sum, scored, closed, players };
}
function pill(s) {
  if (s.phase === 'trial') return '<span class="pill done">Định hạng</span>';
  if (s.status !== 'closed') return '<span class="pill wait">Chờ chốt</span>';
  return '';
}

/* ---- trang danh sách ---- */
const goingList = (sid) => PB.attend.going(M, sid, pending);
let showAll = false;
const inMatch = (m, p) => m.A.includes(p) || m.B.includes(p);
const RECENT = 5;

/* Từ khi hoàn thành định hạng, tab Buổi chơi mở thẳng trang admin.html (Hôm nay · Lịch trận).
   Trang này chỉ còn dùng cho chi tiết 1 buổi (buoi.html#buoi-YYYYMMDD, mở từ Lịch trận); trước đó vẫn là danh sách buổi như cũ. */
const LIVE_AFTER_H = 1;
function liveNow(P) {
  const nx = PB.nextSession(P, null, LIVE_AFTER_H), now = new Date(), h = now.getHours() + now.getMinutes() / 60;
  return nx.today && h >= P.start && h < P.end + LIVE_AFTER_H;
}
function renderList() {
  if (!M) {
    $('#app').innerHTML = `${header}<h1>Buổi chơi</h1><p class="sched">${loadErr ? 'Chưa tải được dữ liệu. Kiểm tra mạng rồi tải lại trang.' : 'Đang tải…'}</p>`;
    return;
  }
  if (me && !M.byName[me]) me = '';
  if (M.P.trialClosedAt) { location.replace('admin.html'); return; }
  const P = M.P, nx = PB.nextSession(P, null, LIVE_AFTER_H), next = nx.date;
  if (liveNow(P)) nx.live = true;
  const list = goingList(nx.sid);
  const courts = Math.min(3, Math.floor(list.length / 4));
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((next - today) / 864e5);
  const label = diff === 0 ? 'Hôm nay' : diff === 1 ? 'Ngày mai' : DOW_LONG[next.getDay()];
  const nextSess = M.sessions[nx.sid], closedNext = nextSess && nextSess.status === 'closed';
  const past = Object.values(M.sessions).filter((s) => s.sid <= M.today && (s.matches.length || s.status === 'closed') && !(s.sid === nx.sid && s.status !== 'closed' && !s.matches.some((m) => m.played)))
    .sort((a, b) => (a.sid < b.sid ? 1 : -1)).slice(0, 12);
  const shown = showAll ? past : past.slice(0, RECENT);
  const days = P.days.slice().sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => DOW_LONG[d]).join(' · ');

  let action;
  if (!M.names.length) action = `<div class="hint">Chưa có danh sách thành viên. Admin CLB thêm vào Google Sheet trước.</div>`;
  else if (closedNext) action = `<div class="hint">Buổi này đã chốt.</div>`;
  else if (!me || picking) action = `<div class="hint" style="margin-top:14px;text-align:left">Bạn là ai? Chạm tên để đăng ký (chỉ lưu trên máy này)</div>
      <div class="who mt8">${M.names.map((n) => `<button class="chip" type="button" data-me="${esc(n)}" style="border:0;cursor:pointer"><span class="av">${av(n)}</span>${esc(n)}</button>`).join('')}</div>
      ${me ? '<button class="going off" id="cancelPick" type="button">Thôi, giữ tên cũ</button>' : ''}`;
  else action = (busy ? '<button class="going" type="button" disabled>Đang lưu…</button>' : PB.attend.buttons(PB.attend.groups(M, nx.sid, pending), me, 'going', 'off')) + `
`;

  $('#app').innerHTML = `${header}
    <h1>Buổi chơi</h1>
    <p class="sched">Lịch cố định: <b>${days}</b>, <b>${hhmm(P.start)}–${hhmm(P.end)}</b></p>
    <section class="next fade" aria-label="Buổi kế tiếp">
      <div class="kicker">Buổi kế tiếp${M.phaseNow === 'trial' && P.phaseOf(nx.sid) === 'trial' ? ' · định hạng' : ''}</div>
      <div class="nday">${label}, ${dshort(next)}${nx.live ? '<span class="live">Đang đánh</span>' : ''}</div>
      <div class="ntime">${DOW_LONG[next.getDay()]} · ${hhmm(P.start)} – ${hhmm(P.end)}</div>
      <div class="sline"><b>${list.length}</b> người đi${courts ? ` · <b>${courts}</b> sân · <b>${Math.max(0, list.length - courts * 4)}</b> ngồi chờ mỗi lượt` : ' · cần ít nhất 4 người để mở sân'}</div>
      <div class="who">${list.length ? list.map((n) => `<span class="chip${n === me ? ' me' : ''}"><span class="av">${av(n)}</span>${esc(n)}</span>`).join('') : '<span class="hint m0">Chưa ai đăng ký.</span>'}</div>
      ${nx.live && M.P.trialClosedAt && !closedNext ? '<a class="going lvgo" href="admin.html">Vào trận hôm nay</a>' : action}
    </section>
    <div class="listhead">Các buổi gần đây</div>
    <div class="sess">${past.length ? shown.map((s, i) => {
      const { played, sum, scored, players } = summary(s), mine = sum[me];
      return `<button class="scard fade" type="button" data-key="${s.sid}" style="animation-delay:${i * 0.04}s">
        <span class="dbox"><small>${DOW[s.date.getDay()]}</small><b>${dshort(s.date)}</b></span>
        <span class="smid"><span class="t">${players.length} người · ${played.length} trận</span>
          <span class="m">${!me ? (s.phase === 'trial' ? 'Buổi định hạng' : 'Chơi thật') : mine ? `Bạn ${mine.w}T–${mine.l}B` + (scored && mine.d !== null ? ` · <b style="color:${dcol(mine.d)}">${fmt(mine.d)}</b>` : '') : 'Bạn không đánh'}</span></span>
        ${pill(s)}
        <span class="chev" aria-hidden="true">›</span>
      </button>`;
    }).join('') : '<div class="hint" style="margin:4px 4px 0;text-align:left">Chưa có buổi nào được ghi kết quả.</div>'}</div>
    ${past.length > RECENT ? `<button class="more" type="button" id="moreBtn">${showAll ? 'Thu gọn' : `Xem thêm ${past.length - RECENT} buổi`}</button>` : ''}
    ${nx.live && M.P.trialClosedAt ? '' : M.phaseNow === 'trial' && !M.trial.closedAt ? '<a class="adminlink" href="ghithu.html">Dành cho admin CLB · nhập trận định hạng ›</a>' : '<a class="adminlink" href="admin.html">Trận hôm nay · nhập tỷ số, chốt buổi ›</a>'}`;

  PB.attend.bind((going) => toggleGoing(nx.sid, going));
  document.querySelectorAll('[data-me]').forEach((b) => { b.onclick = () => { me = b.dataset.me; PB.setMe(me); picking = false; renderList(); }; });
  const cp = $('#cancelPick'); if (cp) cp.onclick = () => { picking = false; renderList(); };
  const mb = $('#moreBtn'); if (mb) mb.onclick = () => { showAll = !showAll; renderList(); };
  document.querySelectorAll('[data-key]').forEach((b) => { b.onclick = () => { location.hash = 'buoi-' + b.dataset.key.replace(/-/g, ''); }; });
}
const toggleGoing = (sid, going) => PB.attend.save({ sid, me, going, pend: pending, setBusy: (b) => { busy = b; }, redraw: renderList, loaded: (m) => { M = m; } });

/* ---- trang chi tiết buổi ---- */
let view = 'rounds';
function renderDetail(key) {
  if (!M) { renderList(); return; }
  const sid = `${key.slice(0, 4)}-${key.slice(4, 6)}-${key.slice(6, 8)}`, s = M.sessions[sid];
  if (!s) { if (M.P.trialClosedAt) location.replace('admin.html'); else location.hash = ''; return; }
  const { sum, scored, closed, players } = summary(s);
  const groups = {};
  s.matches.forEach((m) => { (groups[m.round] ||= []).push(m); });
  const rounds = Object.keys(groups).map(Number).sort((a, b) => a - b);
  const byCourt = s.matches.some((m) => m.court);
  const teamHtml = (t, win, right) => `<div class="team${right ? ' r' : ''}${win ? '' : ' lose'}">${t.map((p) => `<span class="${p === me ? 'meN' : ''}">${esc(p)}</span>`).join('')}</div>`;
  const matchHtml = (m, label) => {
    const has = m.sa !== null && m.sb !== null, aw = has && m.sa > m.sb, mine = m.A.includes(me) || m.B.includes(me);
    return `<div class="match${mine ? ' mine' : ''}">
      <div class="court">${label}${has && !m.played ? ' · tỷ số chưa hợp lệ' : ''}</div>
      ${teamHtml(m.A, !has || aw, false)}
      <div class="sc">${has ? `<span class="${aw ? 'w' : 'l'}">${m.sa}</span><i>–</i><span class="${aw ? 'l' : 'w'}">${m.sb}</span>` : '<i>chưa nhập</i>'}</div>
      ${teamHtml(m.B, !has || !aw, true)}
    </div>`;
  };
  const roundsHtml = s.matches.length ? (byCourt
    ? rounds.map((r) => {
        const inR = new Set(groups[r].flatMap((m) => [...m.A, ...m.B])), sitting = players.filter((p) => !inR.has(p));
        return `<div class="round fade"><div class="rtitle">Lượt ${r}<small>${groups[r].length} sân</small></div>
          ${groups[r].map((m) => matchHtml(m, `Sân ${m.court}`)).join('')}
          ${sitting.length ? `<details class="sit"><summary>Ngồi chờ ${sitting.length} người</summary>${sitting.map(esc).join(', ')}</details>` : ''}</div>`;
      }).join('')
    : `<div class="round fade">${s.matches.map((m, i) => matchHtml(m, `Trận ${i + 1}`)).join('')}</div>`)
    : '<div class="waitnote">Buổi này chưa có trận nào.</div>';
  const ranked = Object.entries(sum).sort((a, b) => (scored ? b[1].d - a[1].d : 0) || (b[1].w - a[1].w) || (a[1].l - b[1].l));
  const tableHtml = ranked.length ? `<div class="tbl">${ranked.map(([n, v], k) => `<div class="prow${n === me ? ' me' : ''} fade" style="animation-delay:${k * 0.03}s">
      <span class="rk">${k + 1}</span><span class="av" style="width:34px;height:34px;font-size:11px">${av(n)}</span>
      <span class="nm">${esc(n)}<small>${v.w}T–${v.l}B · ${v.w + v.l} trận</small></span>
      <span class="d" style="color:${scored ? dcol(v.d || 0) : 'var(--sub)'}">${scored && v.d !== null ? fmt(v.d) : closed ? '–' : '…'}</span></div>`).join('')}</div>`
    : '<div class="waitnote">Chưa có trận hợp lệ.</div>';
  const top = ranked[0];
  const myM = me ? s.matches.filter((m) => m.played && inMatch(m, me)) : [];
  const mineHtml = myM.length ? `<div class="round fade"><div class="rtitle">Trận của bạn<small>${sum[me].w}T–${sum[me].l}B${scored && sum[me].d !== null ? ` · <b style="color:${dcol(sum[me].d)}">${fmt(sum[me].d)} điểm</b>` : ''}</small></div>
      ${myM.map((m) => matchHtml(m, m.court ? `Lượt ${m.round} · Sân ${m.court}` : `Lượt ${m.round || ''}`)).join('')}</div>` : '';
  const note = s.phase === 'trial' ? `<div class="waitnote"><b>Buổi định hạng.</b> Kết quả tính ngay khi nhập. Điểm chưa công bố, chỉ đếm trận cho tới khi hoàn thành giai đoạn định hạng.</div>`
    : !closed ? `<div class="waitnote"><b>Chờ admin chốt buổi.</b> Điểm sẽ cập nhật sau khi chốt.</div>`
    : !scored ? `<div class="waitnote"><b>Buổi định hạng.</b> Điểm chưa công bố trong giai đoạn định hạng, chỉ đếm trận.</div>`
    : top ? `<div class="star fade"><span class="av">${av(top[0])}</span>
          <div><div class="k">NGÔI SAO BUỔI</div><div class="n">${esc(top[0])}</div><div class="s">${top[1].w}T–${top[1].l}B trong buổi</div></div>
          <div class="p">${fmt(top[1].d || 0)}</div></div>` : '';

  $('#app').innerHTML = `
    <button class="back" type="button" id="backBtn">‹ ${M.P.trialClosedAt ? 'Lịch trận' : 'Các buổi'}</button>
    <div class="dhead"><h2>${DOW_LONG[s.date.getDay()]}, ${dshort(s.date)}</h2>
      <p>${hhmm(M.P.start)} – ${hhmm(M.P.end)} · ${players.length} người · ${s.matches.filter((m) => m.played).length} trận${s.phase === 'trial' ? ' · định hạng' : ''}</p></div>
    ${note}
    <div class="seg" role="tablist">
      <button type="button" role="tab" aria-selected="${view === 'rounds'}" data-v="rounds">Theo lượt</button>
      <button type="button" role="tab" aria-selected="${view === 'table'}" data-v="table">Tổng kết${scored ? ' điểm' : ''}</button>
    </div>
    ${view === 'rounds' ? mineHtml + (mineHtml && s.matches.length ? '<div class="rtitle allr">Tất cả các lượt</div>' : '') + roundsHtml : tableHtml}`;
  $('#backBtn').onclick = () => { if (M.P.trialClosedAt) location.href = 'admin.html'; else location.hash = ''; };
  document.querySelectorAll('[data-v]').forEach((b) => { b.onclick = () => { view = b.dataset.v; renderDetail(key); }; });
}

let lastRoute = '';
function route() {
  const m = location.hash.match(/^#buoi-(\d{8})$/);
  if (m) { renderDetail(m[1]); if (lastRoute !== location.hash) scrollTo(0, 0); }
  else { view = 'rounds'; renderList(); }
  lastRoute = location.hash;
}
addEventListener('hashchange', route);

route();
PB.load((model) => { M = model; me = PB.me(); loadErr = ''; if (!busy) route(); },
  (e, hadCache) => { loadErr = String(e.message || e); if (!hadCache) route(); else toast('Chưa tải được bản mới, đang hiện bản lưu trên máy'); });
