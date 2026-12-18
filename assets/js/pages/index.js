/* Trang chủ: giai đoạn định hạng (buổi tối nay, đường đua 8 trận, vua thắng) và chơi thật (buổi tới, bục top 3, vua thắng).
 * Dữ liệu thật qua PB (assets/js). Đăng ký đi / nghỉ dùng chung PB.attend với trang Buổi chơi. */
let M = null, loadErr = '', busy = false, me = PB.me();
const pending = {};   // lựa chọn đi / nghỉ vừa bấm, chờ máy chủ xác nhận
const { $, esc, dshort, hhmm, toast, DOW_LONG } = PB.ui;
const av = (n) => PB.ui.avatar(M, n);
const logo = PB.ui.TOPBAR + (PB.ui.greet() ? `<div class="greet">${PB.ui.greet()}</div>` : '');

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
  const forDay = nx.sid === PB.sidOf(new Date()) ? '' : `<div class="forday">Đang báo cho buổi ${DOW_LONG[nx.date.getDay()]} ${dshort(nx.date)}</div>`;
  return PB.attend.buttons(PB.attend.groups(M, nx.sid, pending), me, cls, 'off') + forDay;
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

/* ---------- đang đánh: trận tiếp theo của mình ----------
 * Hàng chờ tính trên máy, cùng cách với trang nhập trận nên mọi máy ra cùng thứ tự:
 * định hạng = trận ghép sẵn chưa đánh, đủ 4 người có mặt, ưu tiên người còn thiếu trận / đồng đội;
 * chơi thật = trận gợi ý (PB.match.suggest) theo người có mặt và các trận đã đánh trong buổi. */
const inMatch = (m, p) => m.A.includes(p) || m.B.includes(p);
function liveInfo(nx) {
  const s = M.sessions[nx.sid], present = goingList(nx.sid), here = new Set(present);
  const done = s ? s.matches.filter((m) => m.played) : [];
  let queue;
  if (M.published) queue = PB.match.suggest(M, nx.sid, present, done, Math.max(8, present.length));
  else {
    const used = new Set([...M.trial.played.map((m) => m.id), ...done.map((m) => m.id)]), P = M.P;
    const lack = (p) => { const x = M.players[p] || {}; return Math.max(0, P.trialMinMatches - (x.trialGames || 0)) * 3 + Math.max(0, P.trialMinPartners - (x.trialPartners || 0)); };
    const score = (m) => [...m.A, ...m.B].reduce((t, p) => t + lack(p), 0);
    queue = M.trial.pool.filter((m) => !used.has(m.id) && [...m.A, ...m.B].every((p) => here.has(p) && M.byName[p])).sort((a, b) => score(b) - score(a));
  }
  const idx = me ? queue.findIndex((m) => inMatch(m, me)) : -1;
  const mine = me ? done.filter((m) => inMatch(m, me)) : [];
  const res = (m) => { const a = m.A.includes(me), my = a ? m.sa : m.sb, th = a ? m.sb : m.sa; return { win: my > th, my, th, partner: (a ? m.A : m.B).find((p) => p !== me), opp: a ? m.B : m.A }; };
  return { queue, idx, next: idx >= 0 ? queue[idx] : null, here: me && here.has(me), mine: mine.map(res), wins: mine.map(res).filter((r) => r.win).length, done };
}
const lastText = (L) => { const r = L.mine[L.mine.length - 1]; return r ? `Vừa xong: ${r.win ? 'thắng' : 'thua'} ${r.my}–${r.th} cùng ${esc(r.partner)}` : ''; };
const matchPage = () => (M.published ? 'admin.html' : 'ghithu.html');
/* trạng thái của mình khi chưa có trận trong hàng chờ */
function liveNote(L) {
  if (!me) return 'Chọn tên để xem trận của bạn';
  if (!L.here) return 'Bạn chưa báo có mặt. Báo đi để admin xếp trận cho bạn';
  return 'Chưa có trận gợi ý cho bạn, chờ admin ghép thêm';
}
/* khung cam lúc đang đánh: số trận / thắng hôm nay, còn mấy trận tới lượt, trận tới, trận vừa xong */
function liveHero(nx) {
  const P = M.P, L = liveInfo(nx), n = L.next;
  const mates = n ? (n.A.includes(me) ? [n.A, n.B] : [n.B, n.A]) : null;
  return `<section class="hero now fade"><div class="k">ĐANG ĐÁNH · ${DOW_LONG[nx.date.getDay()].toUpperCase()} ${dshort(nx.date)} · ${hhmm(P.start)}–${hhmm(P.end)}</div>
    <div class="lv-me"><div><b>${L.mine.length}</b><small>trận hôm nay</small></div><div><b>${L.wins}</b><small>thắng</small></div><div><b>${n ? L.idx : '–'}</b><small>trận nữa tới lượt</small></div></div>
    <div class="lv-line">${n ? `Trận tới: cùng <b>${esc(mates[0].find((p) => p !== me))}</b> gặp ${mates[1].map(esc).join(' + ')}` : liveNote(L)}</div>
    ${lastText(L) ? `<div class="lv-last">${lastText(L)}</div>` : ''}
    ${L.here ? '' : goBtn(nx)}
    <a class="lv-all" href="${matchPage()}">Xem cả lịch trận hôm nay ›</a></section>`;
}
/* buổi tới; chế độ Đang đánh chạy từ giờ bắt đầu tới quá giờ kết thúc 1 tiếng (18:00–21:00), trong lúc đó Trang chủ vẫn giữ buổi hôm nay */
const LIVE_AFTER_H = 1;
function nextS() {
  const P = M.P, nx = PB.nextSession(P, null, LIVE_AFTER_H), now = new Date(), h = now.getHours() + now.getMinutes() / 60;
  if (nx.today && h >= P.start && h < P.end + LIVE_AFTER_H) nx.live = true;
  return nx;
}

/* khung cam buổi tới: ngày giờ, sân, ai đi, nút báo đi (chung 2 giai đoạn) */
function hero() {
  const P = M.P, nx = nextS(), isToday = nx.sid === PB.sidOf(new Date());
  if (nx.live) return liveHero(nx);
  return `<section class="hero fade"><div class="k">${isToday ? 'TỐI NAY' : 'BUỔI TỚI'} · ${DOW_LONG[nx.date.getDay()].toUpperCase()} ${dshort(nx.date)}${nx.live ? ' · ĐANG ĐÁNH' : ''}</div>
      <div class="d">${hhmm(P.start)} – ${hhmm(P.end)}</div>
      ${venueRow(P)}
      ${goStack(goingList(nx.sid))}
      ${goBtn(nx)}</section>`;
}

/* ---------- giai đoạn định hạng: buổi tối nay + đường đua 8 trận + vua thắng 5 buổi gần nhất ---------- */
function renderTrial() {
  const P = M.P, T = M.trial;
  const minM = P.trialMinMatches, minP = P.trialMinPartners;
  const racers = M.names.map((n) => M.players[n]).map((p) => ({ n: p.name, g: p.trialGames || 0, pt: p.trialPartners || 0, ok: (p.trialGames || 0) >= minM && (p.trialPartners || 0) >= minP }))
    .sort((a, b) => b.g - a.g || b.pt - a.pt || a.n.localeCompare(b.n, 'vi'));
  const done = racers.filter((r) => r.ok).length;
  const show = racers.slice(0, 5);
  if (me && !show.some((r) => r.n === me)) { const mine = racers.find((r) => r.n === me); if (mine) show.push(mine); }
  const most = racers[0], mosts = most && most.g ? racers.filter((r) => r.g === most.g && r.pt === most.pt) : [];
  const king = winKing() || (mosts.length ? { k: 'CHĂM ĐÁNH NHẤT', rows: mosts.map((r) => ({ n: r.n, v: `${r.g} trận định hạng` })) } : null);
  $('#app').innerHTML = `${logo}
    ${hero()}
    <section class="box race fade"><div class="bh"><h2>Đường đua ${minM} trận</h2><span class="rk">${done}/${M.names.length} về đích</span></div>
      ${show.map((r) => `<a class="rrow${r.n === me ? ' me' : ''}${r.ok ? ' ok' : ''}" href="thanhvien.html#tv-${encodeURIComponent(r.n)}"><span class="rn">${esc(r.n)}</span><span class="rb"><i style="width:${Math.min(100, Math.round(r.g / minM * 100))}%"></i></span><span class="rv">${r.ok ? '✓' : r.g}</span></a>`).join('')}
      <a class="more" href="ghithu.html">Cả CLB · ${T.matches}/${T.target} trận định hạng ›</a></section>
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
  const sid = nextS().sid;
  PB.attend.bind((going) => toggleGoing(sid, going));
  const gl = $('#goList'); if (gl) gl.onclick = () => PB.attend.sheet(M, sid, pending, me);
}

render();
addEventListener('pb:members', () => PB.load((m) => { M = m; if (!busy) render(); }));
PB.load((model) => { M = model; me = PB.me(); loadErr = ''; try { PB.navMode(model); } catch (e) {} if (!busy) render(); },
  (e, hadCache) => { loadErr = String(e.message || e); if (!hadCache) render(); else toast('Chưa tải được bản mới, đang hiện bản lưu trên máy'); });
