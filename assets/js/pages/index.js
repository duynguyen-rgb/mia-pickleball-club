/* Trang chủ: giai đoạn ghi thử (buổi tối nay, đường đua 8 trận, vua thắng) và chơi thật (buổi tới, bục top 3, vua thắng).
 * Dữ liệu thật qua PB (assets/js). Đăng ký đi / nghỉ dùng chung PB.attend với trang Buổi chơi. */
let M = null, loadErr = '', busy = false, me = PB.me();
const pending = {};   // lựa chọn đi / nghỉ vừa bấm, chờ máy chủ xác nhận
const { $, esc, dshort, hhmm, toast, DOW_LONG } = PB.ui;
const av = (n) => PB.ui.avatar(M, n);
const logo = PB.ui.TOPBAR;

/* sân đấu: lấy từ config (venue_name, venue_address, venue_map_url); trống thì không hiện */
function venueRow(P) {
  if (!P.venue) return '';
  const url = /^https:\/\//.test(P.venueMap) ? P.venueMap : 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent([P.venue, P.venueAddr].filter(Boolean).join(', '));
  return `<a class="venue" href="${esc(url)}" target="_blank" rel="noopener"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>
    <span class="vt"><b>${esc(P.venue)}</b>${P.venueAddr ? `<small>${esc(P.venueAddr)}</small>` : ''}</span><span class="vg">Chỉ đường ›</span></a>`;
}

/* ---------- đăng ký đi / nghỉ ---------- */
const goingList = (sid) => PB.attend.going(M, sid, pending);
const toggleGoing = (sid, going) => PB.attend.save({ sid, me, going, pend: pending, setBusy: (b) => { busy = b; }, redraw: render, loaded: (m) => { M = m; } });
/* nút báo đi của buổi tới (chung 2 giai đoạn) */
function goBtn(nx) {
  if (me && !M.byName[me]) me = '';
  const s = M.sessions[nx.sid], cls = 'go2 w';
  if (s && s.status === 'closed') return '';
  if (!me) return `<a class="${cls}" href="buoi.html">Chọn tên để đăng ký</a>`;
  if (busy) return `<button class="${cls}" type="button" disabled>Đang lưu…</button>`;
  return PB.attend.buttons(PB.attend.groups(M, nx.sid, pending), me, cls, 'off');
}

/* ---------- phần dùng chung cho 2 giai đoạn ---------- */
/* Vua thắng: tính trên 5 buổi gần nhất CLB có đánh (bỏ qua ngày nghỉ, buổi không ai nhập trận).
   Xếp: nhiều trận thắng nhất → tỷ lệ thắng → hiệu số điểm; vẫn hoà (thường là 2 người cùng cặp) thì hiện cùng lúc */
function winKing() {
  const lastSids = [...new Set(M.matches.filter((m) => m.played).map((m) => m.sid))].sort().reverse().slice(0, 5);
  const S = {};
  M.matches.filter((m) => m.played && lastSids.includes(m.sid)).forEach((m) => [[m.A, m.sa, m.sb], [m.B, m.sb, m.sa]].forEach(([t, f, a]) => t.forEach((p) => {
    const s = (S[p] ||= { n: p, w: 0, g: 0, d: 0 }); s.g++; s.d += f - a; if (f > a) s.w++;
  })));
  const ord = (x, y) => y.w - x.w || y.w / y.g - x.w / x.g || y.d - x.d;
  const wl = Object.values(S).filter((s) => s.w > 0 && M.byName[s.n]).sort(ord);
  if (!wl.length) return null;
  const sgn = (v) => (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v);
  return { k: lastSids.length > 1 ? `VUA THẮNG ${lastSids.length} BUỔI GẦN NHẤT` : 'VUA THẮNG BUỔI GẦN NHẤT',
    rows: wl.filter((s) => ord(s, wl[0]) === 0).map((s) => ({ n: s.n, v: `${s.w} thắng · ${s.w}/${s.g} trận · hiệu số ${sgn(s.d)}` })) };
}
/* thẻ vua: đồng hạng thì mỗi người 1 dòng riêng (ảnh + tên + thành tích), tối đa 4 dòng, dư thì ghi +N người nữa */
const trophy = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#FFD25A" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/></svg>';
function kingCard(king) {
  if (!king) return '';
  return `<section class="lead king kbox fade"><div class="kh"><span class="k">${king.k}</span><span class="tr">${trophy}</span></div>
      ${king.rows.slice(0, 4).map((r) => `<a class="krow" href="thanhvien.html#tv-${encodeURIComponent(r.n)}"><span class="av">${av(r.n)}</span><span><span class="n">${esc(r.n)}</span><span class="kv">${r.v}</span></span></a>`).join('')}
      ${king.rows.length > 4 ? `<div class="kmore">+${king.rows.length - 4} người nữa</div>` : ''}</section>`;
}
/* hàng ảnh người đã đăng ký, bấm mở danh sách 3 nhóm */
function goStack(going) {
  return `<button class="stack" type="button" id="goList">${going.slice(0, 4).map((n) => `<span class="av">${av(n)}</span>`).join('')}<span class="t">${going.length ? `${going.length} người đã đăng ký` : 'Chưa ai đăng ký'}</span><span class="t2">Xem ai đi ›</span></button>`;
}

/* khung cam buổi tới: ngày giờ, sân, ai đi, nút báo đi (chung 2 giai đoạn) */
function hero() {
  const P = M.P, nx = PB.nextSession(P), isToday = nx.sid === PB.sidOf(new Date());
  return `<section class="hero fade"><div class="k">${isToday ? 'TỐI NAY' : 'BUỔI TỚI'} · ${DOW_LONG[nx.date.getDay()].toUpperCase()} ${dshort(nx.date)}${nx.live ? ' · ĐANG ĐÁNH' : ''}</div>
      <div class="d">${hhmm(P.start)} – ${hhmm(P.end)}</div>
      ${venueRow(P)}
      ${goStack(goingList(nx.sid))}
      ${goBtn(nx)}</section>`;
}

/* ---------- giai đoạn ghi thử: buổi tối nay + đường đua 8 trận + vua thắng 5 buổi gần nhất ---------- */
function renderTrial() {
  const P = M.P, T = M.trial;
  const minM = P.trialMinMatches, minP = P.trialMinPartners;
  const racers = M.names.map((n) => M.players[n]).map((p) => ({ n: p.name, g: p.trialGames || 0, pt: p.trialPartners || 0, ok: (p.trialGames || 0) >= minM && (p.trialPartners || 0) >= minP }))
    .sort((a, b) => b.g - a.g || b.pt - a.pt || a.n.localeCompare(b.n, 'vi'));
  const done = racers.filter((r) => r.ok).length;
  const show = racers.slice(0, 5);
  if (me && !show.some((r) => r.n === me)) { const mine = racers.find((r) => r.n === me); if (mine) show.push(mine); }
  const most = racers[0], mosts = most && most.g ? racers.filter((r) => r.g === most.g && r.pt === most.pt) : [];
  const king = winKing() || (mosts.length ? { k: 'CHĂM ĐÁNH NHẤT', rows: mosts.map((r) => ({ n: r.n, v: `${r.g} trận ghi thử` })) } : null);
  $('#app').innerHTML = `${logo}
    ${hero()}
    <section class="box race fade"><div class="bh"><h2>Đường đua ${minM} trận</h2><span class="rk">${done}/${M.names.length} về đích</span></div>
      ${show.map((r) => `<a class="rrow${r.n === me ? ' me' : ''}${r.ok ? ' ok' : ''}" href="thanhvien.html#tv-${encodeURIComponent(r.n)}"><span class="rn">${esc(r.n)}</span><span class="rb"><i style="width:${Math.min(100, Math.round(r.g / minM * 100))}%"></i></span><span class="rv">${r.ok ? '✓' : r.g}</span></a>`).join('')}
      <a class="more" href="ghithu.html">Cả CLB · ${T.matches}/${T.target} trận ghi thử ›</a></section>
    ${kingCard(king)}`;
}

/* ---------- giai đoạn chơi thật: buổi tới + bục top 3 + vua thắng ---------- */
function renderOfficial() {
  const P = M.P, ranked = M.skill.ranked;
  const podium = PB.ui.podium(ranked, av, (p) => 'thanhvien.html#tv-' + encodeURIComponent(p.name));
  $('#app').innerHTML = `${logo}
    ${hero()}
    <section class="stage fade" id="stage"><canvas class="fx" id="fx" aria-hidden="true"></canvas><div class="bh"><h2>TOP 3 TRÌNH ĐỘ</h2><a href="xephang.html">Cả bảng ›</a></div>
      ${ranked.length ? `<div class="podium">${podium}</div>` : `<p class="sched" style="margin:0 0 16px">Chưa ai đủ ${P.nNew} trận để vào bảng.</p>`}</section>
    ${kingCard(winKing())}`;
}

let fx = null;
function render() {
  if (!M) { $('#app').innerHTML = `${logo}<div class="hh"><h1>PICKLEBALL CLUB</h1><p>${loadErr ? 'Chưa tải được dữ liệu. Kiểm tra mạng rồi tải lại trang.' : 'Đang tải…'}</p></div>`; return; }
  if (!M.names.length) { $('#app').innerHTML = `${logo}<div class="hh"><h1>PICKLEBALL CLUB</h1></div><div class="empty">Chưa có thành viên. Admin CLB đang chuẩn bị danh sách.</div>`; return; }
  if (fx) { fx.stop(); fx = null; }
  if (M.published) renderOfficial(); else renderTrial();
  /* pháo hoa trên bục top 3: bắn liên tục (tự dừng khi chuyển tab / khoá máy) */
  const st = $('#stage'); if (st && M.skill.ranked.length) { fx = PB.ui.fireworks(st, $('#fx')); fx.show(Infinity); }
  const sid = PB.nextSession(M.P).sid;
  PB.attend.bind((going) => toggleGoing(sid, going));
  const gl = $('#goList'); if (gl) gl.onclick = () => PB.attend.sheet(M, sid, pending, me);
}

render();
addEventListener('pb:members', () => PB.load((m) => { M = m; if (!busy) render(); }));
PB.load((model) => { M = model; me = PB.me(); loadErr = ''; try { PB.navMode(model); } catch (e) {} if (!busy) render(); },
  (e, hadCache) => { loadErr = String(e.message || e); if (!hadCache) render(); else toast('Chưa tải được bản mới, đang hiện bản lưu trên máy'); });
