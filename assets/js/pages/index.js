/* Trang chủ: giai đoạn ghi thử dùng bố cục 3C (số liệu CLB), chơi thật dùng 3A (bảng tin). Dữ liệu thật qua PB (assets/js). */
let M = null, loadErr = '', busy = false;
const pending = {};
const { $, esc, dshort, hhmm, ini } = PB.ui;
const pad = PB.pad;
let me = PB.me();
const DOW_LONG = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
/* sân đấu: lấy từ config (venue_name, venue_address, venue_map_url); trống thì không hiện */
function venueRow(P) {
  if (!P.venue) return '';
  const url = /^https:\/\//.test(P.venueMap) ? P.venueMap : 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent([P.venue, P.venueAddr].filter(Boolean).join(', '));
  return `<a class="venue" href="${esc(url)}" target="_blank" rel="noopener"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>
    <span class="vt"><b>${esc(P.venue)}</b>${P.venueAddr ? `<small>${esc(P.venueAddr)}</small>` : ''}</span><span class="vg">Chỉ đường ›</span></a>`;
}
const av = (n) => PB.ui.avatar(M, n);
const logo = `<header><a class="home" href="index.html" aria-label="Về trang chủ"><img src="assets/logo-chu.svg" alt="MIA.vn"></a><span class="club">PICKLEBALL CLUB</span></header>`;

function goingList(sid) {
  const s = M.sessions[sid], set = new Set(s ? Object.entries(s.attendance).filter(([, v]) => v === 'going' || v === 'present').map(([n]) => n) : []);
  Object.entries(pending[sid] || {}).forEach(([n, v]) => { v ? set.add(n) : set.delete(n); });
  return M.names.filter((n) => set.has(n));
}
/* ai đi / ai báo không đi / ai chưa trả lời cho một buổi (tính cả lựa chọn vừa bấm chưa lưu xong) */
function attendGroups(sid) {
  const going = goingList(sid), s = M.sessions[sid], att = s ? s.attendance : {}, p = pending[sid] || {};
  const no = M.names.filter((n) => !going.includes(n) && (p[n] === false || (p[n] === undefined && att[n] === 'absent')));
  return { going, no, none: M.names.filter((n) => !going.includes(n) && !no.includes(n)) };
}
/* bấm "N người đã đăng ký": tấm danh sách 3 nhóm, tên dạng thẻ kèm ảnh */
function openGoing(sid) {
  const d = PB.dateOf(sid), g = attendGroups(sid);
  const chip = (n) => `<span class="pbChip${n === me ? ' me' : ''}"><span class="av">${av(n)}</span>${esc(n)}</span>`;
  /* nhóm trống thì ẩn cho gọn, riêng nhóm Đi luôn hiện */
  const sec = (cls, title, list) => `<div class="pbGrp ${cls}"><h3><span>${title}</span><b>${list.length}</b></h3>${list.length ? `<div class="pbChips">${list.map(chip).join('')}</div>` : '<div class="pbEmpty">Chưa ai đăng ký.</div>'}</div>`;
  PB.ui.sheet(`<h2>Đăng ký buổi ${DOW_LONG[d.getDay()]} ${dshort(d)}/${d.getFullYear()}</h2>`
    + sec('go', 'ĐI', g.going) + (g.no.length ? sec('no', 'BÁO KHÔNG ĐI', g.no) : '') + (g.none.length ? sec('', 'CHƯA TRẢ LỜI', g.none) : ''));
}
async function toggleGoing(sid, going) {
  busy = true; (pending[sid] ||= {})[me] = going; render();
  try {
    await PB.post({ action: 'going', session_id: sid, nickname: me, going });
    toast(going ? 'Đã ghi tên bạn vào buổi tới' : 'Đã báo không đi');
    busy = false; PB.load((m) => { M = m; delete pending[sid]; render(); });
  } catch (e) { delete pending[sid][me]; busy = false; toast('Chưa lưu được: ' + (e.message || e)); render(); }
}
/* nút "Tôi đi" dùng chung cho 2 bố cục */
function goBtn(cls, offCls, nx) {
  if (me && !M.byName[me]) me = '';
  const s = M.sessions[nx.sid];
  if (s && s.status === 'closed') return '';
  if (!me) return `<a class="${cls}" href="buoi.html">Chọn tên để đăng ký</a>`;
  if (busy) return `<button class="${cls}" type="button" disabled>Đang lưu…</button>`;
  const g = attendGroups(nx.sid);
  /* đã đăng ký: 1 nút hủy · đã báo nghỉ: ghi rõ + nút đổi ý · chưa trả lời: 2 nút Tôi đi / Không đi */
  if (g.going.includes(me)) return `<button class="${cls} ${offCls}" type="button" id="goBtn" data-go="0">Hủy, tôi không đi</button>`;
  if (g.no.includes(me)) return `<div class="go2row"><span class="gonote">Bạn đã báo không đi</span><button class="${cls} ${offCls}" type="button" id="goBtn" data-go="1">Đổi ý, tôi đi</button></div>`;
  return `<div class="go2row"><button class="${cls}" type="button" id="goBtn" data-go="1">✋ Tôi đi</button><button class="${cls} ${offCls}" type="button" id="noBtn" data-go="0">Không đi</button></div>`;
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

/* ---------- giai đoạn ghi thử: buổi tối nay + đường đua 8 trận + vua thắng 5 buổi gần nhất ---------- */
function renderTrial() {
  const P = M.P, T = M.trial, nx = PB.nextSession(P);
  const going = goingList(nx.sid), isToday = nx.sid === PB.sidOf(new Date());
  const minM = P.trialMinMatches, minP = P.trialMinPartners;
  const racers = M.names.map((n) => M.players[n]).map((p) => ({ n: p.name, g: p.trialGames || 0, pt: p.trialPartners || 0, ok: (p.trialGames || 0) >= minM && (p.trialPartners || 0) >= minP }))
    .sort((a, b) => b.g - a.g || b.pt - a.pt || a.n.localeCompare(b.n, 'vi'));
  const done = racers.filter((r) => r.ok).length;
  const show = racers.slice(0, 5);
  if (me && !show.some((r) => r.n === me)) { const mine = racers.find((r) => r.n === me); if (mine) show.push(mine); }
  const most = racers[0], mosts = most && most.g ? racers.filter((r) => r.g === most.g && r.pt === most.pt) : [];
  const king = winKing() || (mosts.length ? { k: 'CHĂM ĐÁNH NHẤT', rows: mosts.map((r) => ({ n: r.n, v: `${r.g} trận ghi thử` })) } : null);
  $('#app').innerHTML = `${logo}
    <section class="hero fade"><div class="k">${isToday ? 'TỐI NAY' : 'BUỔI TỚI'} · ${DOW_LONG[nx.date.getDay()].toUpperCase()} ${dshort(nx.date)}${nx.live ? ' · ĐANG ĐÁNH' : ''}</div>
      <div class="d">${hhmm(P.start)} – ${hhmm(P.end)}</div>
      ${venueRow(P)}
      ${goStack(going)}
      ${goBtn('go2 w', 'off', nx)}</section>
    <section class="box race fade"><div class="bh"><h2>Đường đua ${minM} trận</h2><span class="rk">${done}/${M.names.length} về đích</span></div>
      ${show.map((r) => `<a class="rrow${r.n === me ? ' me' : ''}${r.ok ? ' ok' : ''}" href="thanhvien.html#tv-${encodeURIComponent(r.n)}"><span class="rn">${esc(r.n)}</span><span class="rb"><i style="width:${Math.min(100, Math.round(r.g / minM * 100))}%"></i></span><span class="rv">${r.ok ? '✓' : r.g}</span></a>`).join('')}
      <a class="more" href="ghithu.html">Cả CLB · ${T.matches}/${T.target} trận ghi thử ›</a></section>
    ${kingCard(king)}`;
}

/* ---------- 3A: chơi thật ---------- */
function renderOfficial() {
  const P = M.P, nx = PB.nextSession(P), going = goingList(nx.sid), isToday = nx.sid === PB.sidOf(new Date());
  const ranked = M.skill.ranked;
  /* Top 3: bục giống trang Xếp hạng (hạng 2 · 1 · 3) */
  const look = { 1: { av: 62, h: 76, fs: 54, col: '#C6F432', step: 'repeating-linear-gradient(135deg,#C6F432 0 14px,#BDEA2A 14px 28px)' },
    2: { av: 52, h: 56, fs: 42, col: '#2BD4A4', step: '#2BD4A4' }, 3: { av: 52, h: 42, fs: 34, col: '#5BB8FF', step: '#5BB8FF' } };
  const badge = (p) => p.label || (p.rankChange >= 2 ? 'Mới lên top' : p.rank === 1 ? 'Dẫn đầu' : 'Bám đuổi');
  const podium = [ranked[1], ranked[0], ranked[2]].filter(Boolean).map((p) => { const L = look[p.rank];
    return `<a class="pcol r${p.rank}" href="thanhvien.html#tv-${encodeURIComponent(p.name)}" aria-label="Hạng ${p.rank}: ${esc(p.name)}, ${p.rating} điểm">
      <span class="pav" style="width:${L.av}px;height:${L.av}px;border:4px solid ${L.col}">${av(p.name)}</span>
      <span class="pname">${esc(p.name)}</span><span class="prating">${p.rating} điểm</span><span class="pbadge">${esc(badge(p))}</span>
      <span class="step" style="height:${L.h}px;background:${L.step}"><span style="font-size:${L.fs}px">${p.rank}</span></span></a>`; }).join('');
  $('#app').innerHTML = `${logo}
    <section class="hero fade"><div class="k">${isToday ? 'TỐI NAY' : 'BUỔI TỚI'} · ${DOW_LONG[nx.date.getDay()].toUpperCase()} ${dshort(nx.date)}${nx.live ? ' · ĐANG ĐÁNH' : ''}</div>
      <div class="d">${hhmm(P.start)} – ${hhmm(P.end)}</div>
      ${venueRow(P)}
      ${goStack(going)}
      ${goBtn('go2 w', 'off', nx)}</section>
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
  document.querySelectorAll('#goBtn, #noBtn').forEach((x) => { x.onclick = () => toggleGoing(PB.nextSession(M.P).sid, x.dataset.go === '1'); });
  const gl = $('#goList'); if (gl) gl.onclick = () => openGoing(PB.nextSession(M.P).sid);
}

function toast(msg) { PB.ui.toast(msg, 2000); }
render();
addEventListener('pb:members', () => PB.load((m) => { M = m; if (!busy) render(); }));
PB.load((model) => { M = model; me = PB.me(); loadErr = ''; try { PB.navMode(model); } catch (e) {} if (!busy) render(); },
  (e, hadCache) => { loadErr = String(e.message || e); if (!hadCache) render(); else toast('Chưa tải được bản mới, đang hiện bản lưu trên máy'); });
