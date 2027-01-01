/* Dữ liệu thật: đọc từ Google Sheet qua PB (assets/js). */
let M = null, loadErr = '';
const { $, esc, ini, dcol, toast } = PB.ui;
const TC = { A: '#C6F432', B: '#2BD4A4', C: '#5BB8FF', D: '#FFB347', E: '#D9A6FF' };
const avatar = (n) => PB.ui.avatar(M, n);
const fmt = PB.ui.signed;
const header = PB.ui.TOPBAR;
let me = PB.me();
const rankOf = (n) => { const r = M.skill.ranked.find((p) => p.name === n); return r ? r.rank : 0; };

/* ---- danh sách ---- */
let q = '', tierF = 'all', sortF = 'tier';
const TORD = { A: 0, B: 1, C: 2, D: 3, E: 4 };
function renderList() {
  if (!M) { $('#app').innerHTML = `${header}<h1>Thành viên</h1><p class="sub">${loadErr ? 'Chưa tải được dữ liệu. Kiểm tra mạng rồi tải lại trang.' : 'Đang tải…'}</p>`; return; }
  if (!M.names.length) { $('#app').innerHTML = `${header}<h1>Thành viên</h1><div class="none">Chưa có thành viên. Admin CLB thêm danh sách vào Google Sheet, trang sẽ tự hiện.</div>`; return; }
  const pub = M.published, P = M.P, PL = M.players;
  if (!pub && sortF === 'rating') sortF = 'games';
  const list = M.names.filter((n) => (tierF === 'all' || PL[n].tier === tierF) && n.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (sortF === 'tier' ? (TORD[PL[a].tier] - TORD[PL[b].tier]) || (pub ? PL[b].exact - PL[a].exact : M.names.indexOf(a) - M.names.indexOf(b)) : sortF === 'rating' ? PL[b].exact - PL[a].exact : sortF === 'games' ? (pub ? PL[b].games - PL[a].games : PL[b].trialGames - PL[a].trialGames) : 0) || a.localeCompare(b, 'vi'));
  const counts = { A: 0, B: 0, C: 0, D: 0, E: 0 }; M.names.forEach((n) => counts[PL[n].tier]++);
  const sorts = pub ? [['tier', 'Bậc'], ['rating', 'Điểm'], ['games', 'Số trận'], ['name', 'Tên']] : [['tier', 'Bậc'], ['games', 'Số trận'], ['name', 'Tên']];
  $('#app').innerHTML = `${header}
    <h1>Thành viên</h1>
    <div class="filters" role="group" aria-label="Lọc và sắp xếp">
      ${[['all', 'Tất cả'], ['A', 'Bậc A'], ['B', 'Bậc B'], ['C', 'Bậc C'], ['D', 'Bậc D'], ['E', 'Bậc E']].map(([k, l]) => `<button type="button" data-t="${k}" aria-pressed="${tierF === k}">${l}</button>`).join('')}
      <span class="sep"></span>
      ${sorts.map(([k, l]) => `<button type="button" data-s="${k}" aria-pressed="${sortF === k}">${l}</button>`).join('')}
    </div>
    <div class="list">${list.length ? list.map((n, i) => {
      const p = PL[n], prov = p.games < P.nNew, rk = rankOf(n);
      const right = pub ? `<b>${p.rating}</b><small>${prov ? `${p.games}/${P.nNew} trận` : 'Hạng ' + rk}</small>` : `<b>${p.trialGames}</b><small>trận định hạng</small>`;
      return `<button class="mrow${n === me ? ' me' : ''}" type="button" data-n="${esc(n)}" style="--tc:${TC[p.tier]};animation-delay:${i * 0.025}s">
        <span class="av">${avatar(n)}</span>
        <span class="mid"><span class="nm">${esc(n)}<span class="tier">${p.tier}</span>${pub && prov ? '<span class="tag">Tạm tính</span>' : ''}${p.away ? '<span class="tag">Lâu không chơi</span>' : ''}${n === me ? '<span class="tag" style="background:var(--lime);color:var(--ink)">Bạn</span>' : ''}</span>
          ${M.byName[n].fullName ? `<span class="fulln">${esc(M.byName[n].fullName)}</span>` : ''}
          <span class="meta">${[...p.form].map((c) => `<span class="dot" style="background:${c === 'T' ? 'var(--lime)' : 'rgba(255,255,255,.22)'}"></span>`).join('')}<small>${pub ? (p.games ? `${p.games} trận · ${p.wins}T–${p.games - p.wins}B` : 'chưa có trận') : (p.trialGames ? `${p.trialPartners} đồng đội khác nhau` : 'chưa có trận')}</small></span></span>
        <span class="rt">${right}</span>
      </button>`;
    }).join('') : '<div class="none">Không có ai ở bậc này.</div>'}</div>
    <p class="sub" style="text-align:center;margin:16px 16px 8px">${M.names.length} thành viên · ${['A', 'B', 'C', 'D', 'E'].filter((t) => counts[t]).map((t) => 'Bậc ' + t + ' ' + counts[t]).join(' · ')}${pub ? '' : ' · đang định hạng'}<span id="nopinCnt"></span></p>
    ${PB.adminView() ? '<button class="addm" type="button" id="addBtn">+ Thêm thành viên</button>' : ''}
    ${PB.adminView() && M.inactive && M.inactive.length ? `<div class="card off"><h3>Đã nghỉ<small>${M.inactive.length} người · lịch sử trận vẫn giữ</small></h3>
      ${M.inactive.map((x) => `<div class="pp"><span class="av" style="--tc:${TC[x.tier] || TC.C}">${esc(ini(x.name))}</span><span class="n">${esc(x.name)}<small>${x.fullName ? esc(x.fullName) + ' · ' : ''}bậc ${x.tier}</small></span><button class="bt" type="button" data-back="${esc(x.name)}">Cho quay lại</button></div>`).join('')}</div>` : ''}`;
  bindAdmin();
  document.querySelectorAll('[data-t]').forEach((b) => { b.onclick = () => { tierF = b.dataset.t; renderList(); }; });
  document.querySelectorAll('[data-s]').forEach((b) => { b.onclick = () => { sortF = b.dataset.s; renderList(); }; });
  document.querySelectorAll('[data-n]').forEach((b) => { b.onclick = () => { location.hash = 'tv-' + encodeURIComponent(b.dataset.n); }; });
}

/* ---- quản trị (chỉ admin): duyệt người xin vào, thêm thành viên ---- */
function reloadData() { PB.privReset(); PB.load(onModel, onErr); }
function bindAdmin() {
  /* admin: gắn nhãn "chưa có mã" vào từng dòng, sửa tại chỗ, không vẽ lại danh sách */
  if (PB.adminView()) PB.privMembers().then((ms) => {
    const no = new Set(ms.filter((x) => !x.has_pin).map((x) => String(x.nickname).trim()));
    document.querySelectorAll('.mrow[data-n]').forEach((r) => {
      const nm = r.querySelector('.nm');
      if (!nm || nm.querySelector('.nopin') || !no.has(r.dataset.n)) return;
      nm.insertAdjacentHTML('beforeend', '<span class="tag nopin">chưa có mã</span>');
    });
    const cnt = $('#nopinCnt'); if (cnt) cnt.textContent = no.size ? ` · ${no.size} người chưa có mã` : '';
  }).catch(() => {});
  const ab = $('#addBtn'); if (ab) ab.onclick = openAdd;
  document.querySelectorAll('[data-back]').forEach((b) => {
    b.onclick = async () => {
      const x = (M.inactive || []).find((y) => y.name === b.dataset.back); if (!x) return;
      if (!await PB.ask({ t: `Cho ${x.name} quay lại CLB?`, d: `${x.name} đăng nhập được và được ghép trận trở lại.`, ok: 'Cho quay lại', icon: 'user' })) return;
      b.disabled = true; b.textContent = 'Đang lưu…';
      try { await PB.post({ action: 'upsert_member', nickname: x.name, tier: x.tier, active: true, only_update: true }); toast(`${x.name} đã quay lại CLB`); reloadData(); }
      catch (e) { toast('Chưa lưu được: ' + (e.message || e)); b.disabled = false; b.textContent = 'Cho quay lại'; }
    };
  });
}
function openAdd() {
  let gender = '', tier = 'E';
  const bg = document.createElement('div'); bg.className = 'shbg';
  bg.innerHTML = `<div class="sh" role="dialog" aria-modal="true" aria-labelledby="addT"><div class="gr"></div><h2 id="addT">Thêm thành viên</h2>
    <label for="aN">Biệt danh (tên hiện trên bảng)<input id="aN" maxlength="20" autocomplete="off" placeholder="Minh"></label>
    <label for="aF">Họ tên đầy đủ<input id="aF" maxlength="60" autocomplete="off" placeholder="Lê Văn Minh"></label>
    <label id="aGl">Giới tính</label><span class="seg" role="group" aria-labelledby="aGl">${['Nam', 'Nữ'].map((g) => `<button type="button" data-ag="${g}" aria-pressed="false">${g}</button>`).join('')}</span>
    <label id="aTl">Bậc</label><span class="seg" role="group" aria-labelledby="aTl">${['A', 'B', 'C', 'D', 'E'].map((t) => `<button type="button" data-at="${t}" class="${t === tier ? 'on' : ''}" aria-pressed="${t === tier}">${t}</button>`).join('')}</span>
    <div class="er" id="aE"></div>
    <button class="go" type="button" id="aGo">Thêm vào CLB</button><button class="cx" type="button" id="aCx">Huỷ</button></div>`;
  document.body.appendChild(bg); document.body.style.overflow = 'hidden';
  const q1 = (s) => bg.querySelector(s), er = q1('#aE'), go = q1('#aGo');
  const close = () => { bg.remove(); document.body.style.overflow = ''; document.removeEventListener('keydown', key); };
  const key = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', key);
  bg.addEventListener('click', (e) => { if (e.target === bg) close(); });
  q1('#aCx').onclick = close;
  ['#aN', '#aF'].forEach((x) => { q1(x).oninput = () => { er.textContent = ''; }; });
  const pick = (attr, set) => bg.querySelectorAll(`[${attr}]`).forEach((b) => { b.onclick = () => { set(b.getAttribute(attr)); er.textContent = ''; bg.querySelectorAll(`[${attr}]`).forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); }; });
  pick('data-ag', (v) => { gender = v; }); pick('data-at', (v) => { tier = v; });
  q1('#aN').focus();
  go.onclick = async () => {
    const nick = q1('#aN').value.trim().replace(/\s+/g, ' '), full = q1('#aF').value.trim().replace(/\s+/g, ' ');
    if (!nick) { er.textContent = 'Nhập biệt danh'; return q1('#aN').focus(); }
    if (/[~|,;<>"'`\\]/.test(nick)) { er.textContent = 'Biệt danh không dùng các ký tự ~ | , ; < > " \' ` \\'; return q1('#aN').focus(); }
    const all = M.names.concat((M.inactive || []).map((x) => x.name));
    const dup = all.find((n) => n.toLowerCase() === nick.toLowerCase());
    if (dup) { er.textContent = `Đã có thành viên tên ${dup}`; return q1('#aN').focus(); }
    if (!gender) { er.textContent = 'Chọn giới tính'; return; }
    go.disabled = true; go.textContent = 'Đang thêm…';
    try { await PB.post({ action: 'upsert_member', nickname: nick, full_name: full, gender, tier, only_add: true }); close(); toast(`Đã thêm ${nick} · bậc ${tier}`); reloadData(); }
    catch (e) { er.textContent = String(e.message || e); go.disabled = false; go.textContent = 'Thêm vào CLB'; }
  };
}

/* ---- admin sửa 1 thành viên: thông tin, bậc, ảnh, quyền admin, đặt lại mã, cho nghỉ, xoá khi thêm nhầm ---- */
async function editMember(name) {
  if (!PB.adminView()) return;
  const m = M.byName[name], pl = M.players[name] || {};
  if (!m) return;
  let pv = { full_name: m.fullName || '', gender: m.gender || '', has_pin: false, is_admin: false, loaded: false };
  let g = pv.gender, t = m.tierSelf || m.tier;   // bậc tự khai trên Sheet (bậc hiển thị có thể đã tự đổi theo điểm)
  const nGames = M.published ? (pl.games || 0) : (pl.trialGames || 0);
  const canDel = !M.published && !(pl.trialGames || pl.games);
  const bg = document.createElement('div'); bg.className = 'shbg';
  const seg = (attr, list, cur, dis) => `<span class="seg">${list.map((x) => `<button type="button" data-${attr}="${x}" class="${cur === x ? 'on' : ''}" aria-pressed="${cur === x}" ${dis ? 'disabled' : ''}>${x}</button>`).join('')}</span>`;
  const draw = () => {
    bg.innerHTML = `<div class="sh" role="dialog" aria-modal="true" aria-labelledby="emT" style="--tc:${TC[t]}"><div class="gr"></div>
      <div class="hd"><button type="button" class="av" id="emPh" aria-label="Đổi ảnh của ${esc(name)}" style="cursor:pointer;padding:0">${avatar(name)}<i aria-hidden="true">✎</i></button><input type="file" id="emPhF" accept="image/*" hidden>
        <div><h2 class="m0" id="emT">${esc(name)}</h2><div style="font-size:12px;color:var(--sub)">${nGames} ${M.published ? 'trận' : 'trận định hạng'}${pv.is_admin ? ' · Admin' : ''}</div></div></div>
      <label for="emF">Họ tên đầy đủ<input id="emF" maxlength="60" autocomplete="off" value="${esc(pv.full_name)}" placeholder="Nguyễn Văn A"></label>
      <label id="emGl">Giới tính</label>${seg('eg', ['Nam', 'Nữ'], g)}
      <label id="emTl">${M.trial && M.trial.closedAt ? `Bậc tự khai (đã khoá sau định hạng; bậc hiển thị tự tính theo điểm, hiện là ${m.tier})` : 'Bậc'}</label>${seg('et', ['A', 'B', 'C', 'D', 'E'], t, !!(M.trial && M.trial.closedAt))}
      <div class="er" id="emE"></div>
      <button class="go" type="button" id="emSave">Lưu thay đổi</button>
      <div class="box">
        <div class="rw"><span>Quyền admin<small>${pv.loaded ? (pv.is_admin ? 'Đang là admin' : 'Thành viên thường') : 'Đang tải…'}</small></span>${pv.loaded ? `<button type="button" class="lk${pv.is_admin ? ' red' : ''}" id="emAdm">${pv.is_admin ? 'Bỏ quyền' : 'Cấp quyền'}</button>` : ''}</div>
        <div class="rw"><span>Mã đăng nhập<small>${pv.loaded ? (pv.has_pin ? 'Đã đặt mã' : 'Chưa đặt mã') : 'Đang tải…'}</small></span>${pv.loaded && pv.has_pin ? '<button type="button" class="lk red" id="emRst">Đặt lại mã</button>' : ''}</div>
        <div class="rw"><span>Cho nghỉ CLB<small>Giữ lịch sử, khoá đăng nhập</small></span><button type="button" class="lk red" id="emOff">Cho nghỉ</button></div>
        ${canDel ? '<div class="rw"><span>Xoá khỏi CLB<small>Chỉ khi thêm nhầm, chưa đánh trận nào</small></span><button type="button" class="lk red" id="emDel">Xoá</button></div>' : ''}
      </div>
      <button class="cx" type="button" id="emCx">Đóng</button></div>`;
    bind();
  };
  const close = () => { bg.remove(); document.body.style.overflow = ''; document.removeEventListener('keydown', key); };
  const key = (e) => { if (e.key === 'Escape' && !document.querySelector('.pbAsk')) close(); };
  const er = (x) => { const e = bg.querySelector('#emE'); if (e) e.textContent = x; };
  const done = (msg, keepOpen) => { toast(msg); if (!keepOpen) close(); reloadData(); };
  const act = async (q, body, msg, after) => {
    if (q && !await PB.ask(q)) return;
    try { await PB.post(body); if (after) after(); done(msg); } catch (e) { er(String(e.message || e)); }
  };
  function bind() {
    const q1 = (x) => bg.querySelector(x);
    q1('#emCx').onclick = close;
    bg.querySelectorAll('[data-eg]').forEach((b) => { b.onclick = () => { g = b.dataset.eg; bg.querySelectorAll('[data-eg]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); }; });
    bg.querySelectorAll('[data-et]').forEach((b) => { b.onclick = () => { t = b.dataset.et; bg.querySelectorAll('[data-et]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); }; });
    q1('#emSave').onclick = async () => {
      const b = q1('#emSave'); b.disabled = true; b.textContent = 'Đang lưu…';
      try { await PB.post({ action: 'upsert_member', nickname: name, full_name: q1('#emF').value.trim().replace(/\s+/g, ' '), gender: g, tier: t, only_update: true }); done(`Đã lưu ${name}`); }
      catch (e) { er(String(e.message || e)); b.disabled = false; b.textContent = 'Lưu thay đổi'; }
    };
    q1('#emPh').onclick = () => q1('#emPhF').click();
    q1('#emPhF').onchange = async (ev) => {
      const f = ev.target.files && ev.target.files[0]; if (!f) return;
      er('Đang tải ảnh lên…');
      try { const d = await PB.cropToDataURL(f); await PB.post({ action: 'set_photo', nickname: name, data: d }); PB.ls.set('pb_photos', null); done(`Đã đổi ảnh của ${name}`); }
      catch (e) { er('Chưa đổi được ảnh: ' + (e.message || e)); }
    };
    const adm = q1('#emAdm');
    if (adm) adm.onclick = () => { const to = !pv.is_admin; act({ t: to ? `Cấp quyền admin cho ${name}?` : (name === me ? 'Bỏ quyền admin của chính bạn?' : `Bỏ quyền admin của ${name}?`), d: to ? `${name} sẽ nhập tỷ số, ghép trận và sửa thành viên được.` : '', ok: to ? 'Cấp quyền' : 'Bỏ quyền', danger: !to, icon: 'shield' }, { action: 'set_admin', nickname: name, is_admin: to }, to ? `${name} đã là admin` : `Đã bỏ quyền admin của ${name}`, () => { if (name === me) PB.setAdmin(to); }); };
    const rst = q1('#emRst');
    if (rst) rst.onclick = () => act({ t: `Đặt lại mã của ${name}?`, d: `Máy đang đăng nhập của ${name} sẽ bị thoát, lần sau ${name} tự đặt mã mới.`, ok: 'Đặt lại mã', danger: true, icon: 'key' }, { action: 'reset_pin', nickname: name }, `Đã đặt lại mã của ${name}`, () => { if (name === me) PB.logout(); });
    q1('#emOff').onclick = () => act({ t: `Cho ${name} nghỉ?`, d: `Lịch sử trận vẫn giữ. ${name} không đăng nhập được cho tới khi admin cho quay lại (mục Đã nghỉ cuối trang Thành viên).`, ok: 'Cho nghỉ', danger: true, icon: 'userx' }, { action: 'upsert_member', nickname: name, tier: m.tier, active: false, only_update: true }, `Đã cho ${name} nghỉ`, () => { location.hash = ''; });
    const del = q1('#emDel');
    if (del) del.onclick = () => act({ t: `Xoá hẳn ${name} khỏi CLB?`, d: `Các trận ghép sẵn có ${name} cũng bị bỏ. Không hoàn tác được.`, ok: 'Xoá hẳn', danger: true, icon: 'trash' }, { action: 'delete_member', nickname: name }, `Đã xoá ${name}`, () => { location.hash = ''; });
  }
  document.body.appendChild(bg); document.body.style.overflow = 'hidden';
  document.addEventListener('keydown', key);
  bg.addEventListener('click', (e) => { if (e.target === bg) close(); });
  draw();
  try {
    const r = await PB.post({ action: 'members_private' });
    const x = (r.members || []).find((y) => String(y.nickname).trim() === name);
    if (x && bg.isConnected) {
      const f = bg.querySelector('#emF'), typed = f ? f.value : null;
      pv = { full_name: x.full_name || '', gender: x.gender || '', has_pin: !!x.has_pin, is_admin: !!x.is_admin, loaded: true };
      if (!g) g = pv.gender;
      draw();
      if (typed !== null && typed !== (m.fullName || '')) bg.querySelector('#emF').value = typed;
    }
  } catch (e) { er('Chưa tải được trạng thái mã / quyền admin: ' + (e.message || e)); }
}

/* ---- hồ sơ ---- */
function chartSvg(points) {
  const W = 360, H = 150, P = 10, ys = points.map((p) => p.y), lo = Math.min(...ys) - 8, hi = Math.max(...ys) + 8, n = points.length - 1 || 1;
  const X = (x) => P + (x / n) * (W - 2 * P), Y = (y) => H - P - ((y - lo) / (hi - lo)) * (H - 2 * P);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join('');
  const last = points[points.length - 1];
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Biểu đồ điểm trình độ qua ${n} trận">
    <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#C6F432" stop-opacity=".35"/><stop offset="1" stop-color="#C6F432" stop-opacity="0"/></linearGradient></defs>
    <path d="${d}L${X(last.x)},${H - P}L${X(0)},${H - P}Z" fill="url(#g)"/>
    <path d="${d}" fill="none" stroke="#C6F432" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
    <circle cx="${X(last.x)}" cy="${Y(last.y)}" r="4.5" fill="#C6F432"/>
  </svg>`;
}
/* nhật ký trận định hạng của 1 người, cùng dạng với p.log của chơi thật (không có biến động điểm) */
function trialLog(name) {
  const out = [];
  M.matches.filter((m) => m.played && M.sessions[m.sid] && M.sessions[m.sid].phase === 'trial').forEach((m) => {
    const aw = m.sa > m.sb;
    [[m.A, m.B, m.sa, m.sb, aw], [m.B, m.A, m.sb, m.sa, !aw]].forEach(([mine, opp, my, their, win]) => {
      const i = mine.indexOf(name);
      if (i >= 0) out.push({ sid: m.sid, round: m.round, phase: 'trial', partner: mine[1 - i], opp, my, their, win, d: null, m });
    });
  });
  return out;
}
function renderProfile(name) {
  if (!M) { renderList(); return; }
  const p = M.players[name];
  if (!p) { location.hash = ''; return; }
  const P = M.P, pub = M.published, rk = rankOf(name);
  /* chơi thật: trận của buổi đã chốt (p.log). Định hạng: mọi trận hợp lệ đã nhập của giai đoạn định hạng, kể cả buổi chưa chốt */
  const matches = pub ? p.log : trialLog(name), games = matches.length, prov = games < P.nNew;
  const wins = matches.filter((m) => m.win).length, partners = new Set(matches.map((m) => m.partner)).size;
  let streak = 0; for (let i = matches.length - 1; i >= 0 && matches[i].win === matches[matches.length - 1].win; i--) streak++;
  const lastWin = matches.length ? matches[matches.length - 1].win : null;
  const byP = {}, byO = {};
  matches.forEach((m) => {
    (byP[m.partner] ||= { n: 0, w: 0 }); byP[m.partner].n++; byP[m.partner].w += m.win;
    m.opp.forEach((o) => { (byO[o] ||= { n: 0, w: 0 }); byO[o].n++; byO[o].w += m.win; });
  });
  const best = Object.entries(byP).filter(([, v]) => v.n >= 2).sort((a, b) => b[1].w / b[1].n - a[1].w / a[1].n || b[1].n - a[1].n).slice(0, 3);
  const nemesis = Object.entries(byO).filter(([, v]) => v.n >= 2).sort((a, b) => a[1].w / a[1].n - b[1].w / b[1].n || b[1].n - a[1].n)[0];
  const prey = Object.entries(byO).filter(([, v]) => v.n >= 2).sort((a, b) => b[1].w / b[1].n - a[1].w / a[1].n || b[1].n - a[1].n)[0];
  const dd = (sid) => `${sid.slice(8, 10)}/${sid.slice(5, 7)}`;
  const showAll = allFor === name;   // đã bấm "Xem cả N trận" cho người này
  const sessions = new Set(matches.map((m) => m.sid)).size;
  const pts = M.history(name);
  $('#app').innerHTML = `
    <button class="back" type="button" id="backBtn">‹ Thành viên</button>
    <section class="hero" style="--tc:${TC[p.tier]}">
      <span class="av">${avatar(name)}</span>
      <h2>${esc(name)}</h2>
      ${(M.byName[name] || {}).fullName || (M.byName[name] || {}).gender ? `<div class="line">${esc([(M.byName[name] || {}).fullName, (M.byName[name] || {}).gender].filter(Boolean).join(' · '))}</div>` : ''}
      ${pub ? `<div class="line">Bậc ${p.tier} · ${prov ? `Tạm tính ${games}/${P.nNew} trận` : `Hạng ${rk}/${M.skill.ranked.length} trình độ`}${p.away ? ' · Lâu không chơi' : ''}</div>
      <div class="rating">${p.rating} <small>điểm</small></div>
      <div class="chg" style="color:${dcol(p.changeExact)}">Buổi gần nhất ${fmt(p.changeExact, 0)}</div>` : ''}
      ${name === me ? '<button class="iam on" type="button" id="iamBtn">✓ Đây là bạn · sửa thông tin</button>' : ''}
      ${PB.adminView() ? `<button class="iam adm" type="button" id="admEdit">Sửa thành viên (admin)</button>` : ''}
    </section>
    <div class="grid">
      <div><small>Số trận</small><b>${games}</b></div>
      <div><small>Thắng – Thua</small><b>${wins}–${games - wins}</b></div>
      <div><small>Tỷ lệ thắng</small><b>${games ? Math.round(wins / games * 100) + '%' : '–'}</b></div>
      <div><small>Số đồng đội</small><b>${partners}</b></div>
      <div><small>Chuỗi hiện tại</small><b style="color:${lastWin ? 'var(--lime)' : lastWin === false ? 'var(--bad)' : 'var(--sub)'}">${matches.length ? `${streak} ${lastWin ? 'thắng' : 'thua'}` : '–'}</b></div>
      <div><small>Buổi đã đi</small><b>${sessions}</b></div>
    </div>
    ${pts.length > 1 ? `<div class="card"><h3>Điểm trình độ<small>${pts.length - 1} trận chơi thật</small></h3>${chartSvg(pts)}</div>` : ''}
    <div class="card"><h3>Đồng đội hợp nhất<small>tối thiểu 2 trận chung</small></h3>
      ${best.length ? best.map(([n, v]) => `<div class="pp"><span class="av">${avatar(n)}</span><span class="n">${esc(n)}<small>${v.w}T–${v.n - v.w}B khi đánh cùng</small></span><span class="v" style="color:${v.w / v.n >= 0.5 ? 'var(--lime)' : 'var(--sub)'}">${Math.round(v.w / v.n * 100)}%</span></div>`).join('') : '<div class="mini"><small>Chưa đủ dữ liệu: cần đánh cùng một người ít nhất 2 trận.</small></div>'}
    </div>
    <div class="two">
      <div class="card"><div class="mini"><small>Hay thắng nhất</small>${prey ? `<b>${esc(prey[0])}</b><small>${prey[1].w}/${prey[1].n} trận thắng</small>` : '<small>Chưa đủ dữ liệu</small>'}</div></div>
      <div class="card"><div class="mini"><small>Khắc tinh</small>${nemesis ? `<b>${esc(nemesis[0])}</b><small>thua ${nemesis[1].n - nemesis[1].w}/${nemesis[1].n} trận</small>` : '<small>Chưa đủ dữ liệu</small>'}</div></div>
    </div>
    <div class="card"><h3>Trận gần đây<small>${matches.length > RECENT && !showAll ? `${RECENT} / ${matches.length}` : matches.length} trận</small></h3>
      ${matches.length ? (showAll ? matches : matches.slice(-RECENT)).slice().reverse().map((m) => `<div class="gm"><span class="wl ${m.win ? 'w' : 'l'}">${m.win ? 'T' : 'B'}</span>
        <span class="t">cùng <b>${esc(m.partner)}</b> gặp ${m.opp.map(esc).join(' + ')}<small>${dd(m.sid)}${m.phase === 'trial' ? ' · định hạng' : ''}</small></span>
        <span class="s"><b>${m.my}–${m.their}</b>${m.d !== null && m.d !== undefined ? `<small style="color:${dcol(m.d)}">${fmt(m.d)}</small>` : ''}</span></div>`).join('') : `<div class="mini"><small>${pub ? 'Chưa có trận nào được chốt.' : 'Chưa có trận định hạng nào.'}</small></div>`}
      ${matches.length > RECENT ? `<button type="button" class="gmore" id="gmMore">${showAll ? 'Thu gọn' : `Xem cả ${matches.length} trận`}</button>` : ''}
    </div>`;
  $('#backBtn').onclick = () => { location.hash = ''; };
  const ib = $('#iamBtn'); if (ib) ib.onclick = () => PB.openProfile();
  const ae = $('#admEdit'); if (ae) ae.onclick = () => editMember(name);
  const gm = $('#gmMore'); if (gm) gm.onclick = () => { allFor = showAll ? '' : name; renderProfile(name); };
}

/* "Trận gần đây": hiện 8 trận mới nhất, bấm để mở hết (nhớ theo người đang xem, đổi người thì thu lại) */
const RECENT = 8;
let allFor = '';
let lastRoute = '';
function route() {
  const m = location.hash.match(/^#tv-(.+)$/);
  if (m) renderProfile(decodeURIComponent(m[1])); else renderList();
  if (lastRoute !== location.hash) scrollTo(0, 0);
  lastRoute = location.hash;
}
addEventListener('hashchange', route);
route();
function onModel(model) {
  me = PB.me();
  M = model; loadErr = '';
  const qi = document.activeElement && document.activeElement.id === 'q';
  if (!qi) route();
}
function onErr(e, hadCache) { loadErr = String(e.message || e); if (!hadCache) route(); else toast('Chưa tải được bản mới, đang hiện bản lưu trên máy'); }
addEventListener('pb:members', reloadData);
PB.load(onModel, onErr);
