/* Dữ liệu thật: đọc từ Google Sheet qua PB (assets/js). Có bản lưu trên máy thì hiện ngay, bản mới tải ngầm. */
let M = null, loadErr = '';

const { $, esc } = PB.ui;
const store = PB.ls;
const initials = (n) => n.slice(0, 2).toUpperCase();
const photoOf = (n) => (M && M.byName[n] ? M.byName[n].photo : '');
const avatar = (n) => photoOf(n) ? `<img src="${esc(photoOf(n))}" alt="">` : esc(initials(n));
const dm = (sid) => sid.slice(8, 10) + '/' + sid.slice(5, 7) + '/' + sid.slice(0, 4);

let tab = 'skill';
let me = PB.me();

/* ---- giao diện: một nền Sân đêm neon ---- */
function applyTheme() {
  document.documentElement.classList.add('night');
  $('#logo').src = 'assets/logo-chu.svg';
}

/* ---- tính bảng ---- */
function board() {
  const src = tab === 'skill' ? M.skill : M.season;
  return { ranked: src.ranked, prov: src.prov, need: src.need };
}
function deltaText(p) {
  if (!p.rankChange && !p.change) return { t: '–', c: 'var(--sub)' };
  const arrow = p.rankChange > 0 ? `▲${p.rankChange} · ` : p.rankChange < 0 ? `▼${-p.rankChange} · ` : '';
  const pts = p.change > 0 ? `+${p.change}` : p.change < 0 ? `−${-p.change}` : '0';
  const c = p.change > 0 || p.rankChange > 0 ? 'var(--ok)' : p.change < 0 || p.rankChange < 0 ? 'var(--bad)' : 'var(--sub)';
  return { t: arrow + pts, c };
}
function badgeOf(p) {
  if (p.label) return p.label;
  if (p.rankChange >= 2) return 'Mới lên top';
  if (p.rank === 1) return 'Dẫn đầu';
  return 'Bám đuổi';
}
const formDots = (f) => f.split('').map((c) => `<span class="dot" style="background:${c === 'T' ? 'var(--win)' : 'var(--loss)'}"></span>`).join('');
const notice = (title, body, extra) => `<div class="notice"><b>${title}</b><span>${body}</span>${extra || ''}</div>`;

function render() {
  const S = M ? M.season : null;
  $('#tabSeason').textContent = S ? (S.started && S.week ? `Mùa ${S.no} · tuần ${S.week}/${S.weeks}` : `Mùa ${S.no}`) : 'Mùa';
  $('#tabSkill').setAttribute('aria-selected', tab === 'skill');
  $('#tabSeason').setAttribute('aria-selected', tab === 'season');
  const head = document.querySelector('.listhead');

  if (!M) {
    $('#podium').innerHTML = notice(loadErr ? 'Chưa tải được dữ liệu' : 'Đang tải bảng xếp hạng…', loadErr ? 'Kiểm tra mạng rồi tải lại trang.' : 'Lần đầu mở mất vài giây, lần sau hiện ngay.');
    $('#list').innerHTML = ''; $('#provWrap').innerHTML = ''; head.style.display = 'none';
    $('#meBar').style.display = 'none';
    return;
  }
  if (!M.names.length) {
    $('#podium').innerHTML = notice('Chưa có thành viên', 'Admin CLB thêm danh sách thành viên vào Google Sheet, trang sẽ tự hiện.');
    $('#list').innerHTML = ''; $('#provWrap').innerHTML = ''; head.style.display = 'none';
    $('#meBar').style.display = 'none';
    return;
  }
  $('#meBar').style.display = '';
  if (me && !M.byName[me]) me = '';

  /* giai đoạn ghi thử: chưa công bố điểm */
  if (tab === 'skill' && !M.published) {
    const T = M.trial, pct = Math.min(100, Math.round(T.matches / T.target * 100));
    $('#podium').innerHTML = notice(T.closedAt ? 'Đã chốt ghi thử' : 'Đang ghi thử',
      T.closedAt ? `Điểm khởi đầu đã tính xong. Bảng điểm trình độ mở từ ${dm(M.P.officialStart)}.` : `Bảng điểm trình độ mở ${M.P.startKnown ? 'từ ' + dm(M.P.officialStart) : 'sau khi CLB hoàn thành ghi thử (sớm nhất ' + dm(M.P.officialStart) + ')'}. Trong giai đoạn ghi thử, điểm chưa công bố.`,
      `<div class="tprog"><div class="tbar"><span style="width:${pct}%"></span></div><small>${T.matches}/${T.target} trận hợp lệ · ${T.okMembers}/${T.needMembers} người cần đủ ${M.P.trialMinMatches} trận và ${M.P.trialMinPartners} đồng đội</small></div>`);
    head.style.display = ''; head.textContent = 'Tiến độ ghi thử từng người';
    $('#list').innerHTML = T.members.map((p, i) => {
      const ok = p.trialGames >= M.P.trialMinMatches && p.trialPartners >= M.P.trialMinPartners;
      return `<li><button class="row${p.name === me ? ' me' : ''}" type="button" data-name="${esc(p.name)}" style="animation-delay:${i * 0.03}s">
        <span class="rank">${ok ? '✓' : ''}</span>
        <span class="av">${avatar(p.name)}</span>
        <span class="mid"><span class="nm">${esc(p.name)}<span class="tier">${p.tier}</span></span>
          <span class="meta"><small>${p.trialPartners}/${M.P.trialMinPartners} đồng đội</small></span></span>
        <span class="right"><b>${p.trialGames}</b><i style="color:var(--sub)">/${M.P.trialMinMatches} trận</i></span>
      </button></li>`;
    }).join('');
    $('#provWrap').innerHTML = '';
    meBar(null, null);
    bindNames();
    return;
  }
  if (tab === 'season' && !S.ranked.length) {
    $('#podium').innerHTML = S.started
      ? notice(`Mùa ${S.no} chưa ai đủ ${S.need} trận`, `Mùa chạy từ ${dm(S.start)} đến ${dm(S.end)}. Đủ ${S.need} trận chơi thật trong mùa là vào bảng.`)
      : notice(`Mùa ${S.no} bắt đầu ${dm(S.start)}`, `Kết thúc ${dm(S.end)}. Cần tối thiểu ${S.need} trận chơi thật trong mùa để vào bảng mùa.`);
    $('#list').innerHTML = '';
    head.style.display = 'none';
  } else head.style.display = '';
  head.textContent = 'Các hạng tiếp theo';

  const { ranked, prov, need } = board();
  const mine = ranked.find((p) => p.name === me);

  const look = {
    1: { av: 66, h: 84, fs: 60, col: '#C6F432', step: 'repeating-linear-gradient(135deg,#C6F432 0 14px,#BDEA2A 14px 28px)', d: '.15s', d2: '.5s' },
    2: { av: 56, h: 62, fs: 46, col: '#2BD4A4', step: '#2BD4A4', d: '0s', d2: '.35s' },
    3: { av: 56, h: 46, fs: 38, col: '#5BB8FF', step: '#5BB8FF', d: '.3s', d2: '.65s' }
  };
  const top = [ranked[1], ranked[0], ranked[2]].filter(Boolean);
  if (ranked.length) $('#podium').innerHTML = top.map((p) => {
    const L = look[p.rank];
    return `<button class="pcol r${p.rank}" type="button" data-name="${esc(p.name)}" aria-label="Hạng ${p.rank}: ${esc(p.name)}, ${p.rating} điểm">
      <div class="pav" style="width:${L.av}px;height:${L.av}px;border:4px solid ${L.col};animation-delay:${L.d2}">${avatar(p.name)}</div>
      <div class="pname">${esc(p.name)}</div>
      <div class="prating">${p.rating} điểm</div>
      <div class="pbadge">${esc(badgeOf(p))}</div>
      <div class="step" style="height:${L.h}px;background:${L.step};animation-delay:${L.d}"><span style="font-size:${L.fs}px">${p.rank}</span></div>
    </button>`;
  }).join('');
  if (ranked.length) $('#list').innerHTML = ranked.slice(3).map((p, i) => {
    const d = deltaText(p);
    const near = mine && p.name !== me && Math.abs(p.exact - mine.exact) < M.P.near ? '<span class="near">ngang trình</span>' : '';
    return `<li><button class="row${p.name === me ? ' me' : ''}" type="button" data-name="${esc(p.name)}" style="animation-delay:${i * 0.03}s">
      <span class="rank">${p.rank}</span>
      <span class="av">${avatar(p.name)}</span>
      <span class="mid">
        <span class="nm">${esc(p.name)}<span class="tier">${p.tier}</span>${near}${p.away ? '<span class="near">lâu không chơi</span>' : ''}</span>
        <span class="meta">${formDots(p.form)}<small>${p.games} trận · ${p.wins}T–${p.games - p.wins}B</small></span>
      </span>
      <span class="right"><b>${p.rating}</b><i style="color:${d.c}">${d.t}</i></span>
    </button></li>`;
  }).join('');
  if (ranked.length && ranked.length <= 3) head.style.display = 'none';

  $('#provWrap').innerHTML = prov.length ? `<div class="sect">Tạm tính · cần đủ ${need} trận để vào bảng</div>
    <div class="prov">${prov.map((p) => `<button class="provrow" type="button" data-name="${esc(p.name)}">
      <span class="av">${avatar(p.name)}</span>
      <span class="mid"><span class="nm">${esc(p.name)}<span class="tier">${p.tier}</span></span></span>
      <span class="bar"><span style="width:${Math.min(100, Math.round(p.games / need * 100))}%"></span></span>
      <small style="font-size:12px;color:var(--sub);white-space:nowrap">${p.games}/${need} trận</small>
    </button>`).join('')}</div>` : '';

  meBar(mine, prov.find((p) => p.name === me), need);
  bindNames();
}
function meBar(mine, meProv, need) {
  const tp = M.trial.members.find((p) => p.name === me);
  $('#meBar').innerHTML = !me ? `<span class="chipme">BẠN</span><span class="who">Bạn là ai? Chạm để chọn tên</span><span class="chg">Chọn</span>`
    : `<span class="chipme">BẠN</span>
    <span class="who">${esc(me)} · ${mine ? 'hạng ' + mine.rank : meProv ? 'tạm tính' : tp && !M.published && tab === 'skill' ? 'ghi thử' : '–'}</span>
    <span class="pts">${mine ? mine.rating : meProv ? meProv.games + '/' + need : tp && !M.published && tab === 'skill' ? tp.trialGames + ' trận' : '–'}</span>
    <span class="chg">Đổi</span>`;
  $('#meBar').setAttribute('aria-label', me ? `Bạn là ${me}. Bấm để đổi người` : 'Chọn tên của bạn');
}
function bindNames() {
  document.querySelectorAll('[data-name]').forEach((el) => { el.onclick = () => openPlayer(el.dataset.name); });
}

/* ---- bảng trượt ---- */
function openSheet(html) { $('#sheet').innerHTML = '<div class="grab"></div>' + html; $('#shade').classList.add('open'); }
function closeSheet() { $('#shade').classList.remove('open'); }
$('#shade').onclick = (e) => { if (e.target.id === 'shade') closeSheet(); };
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });

function openPlayer(name) {
  const base = M.players[name];
  if (!base) return;
  const link = `<a class="closebtn" style="display:flex;align-items:center;justify-content:center;text-decoration:none" href="thanhvien.html#tv-${encodeURIComponent(name)}">Xem hồ sơ đầy đủ</a>`;
  if (tab === 'skill' && !M.published) {
    openSheet(`<div style="display:flex;align-items:center;gap:12px">
        <span class="av" style="width:56px;height:56px;font-size:17px">${avatar(name)}</span>
        <div><h2>${esc(name)}</h2><p style="margin:0">Bậc ${base.tier} · đang ghi thử</p></div></div>
      <div class="stats">
        <div class="stat"><small>Trận ghi thử</small><b>${base.trialGames}/${M.P.trialMinMatches}</b></div>
        <div class="stat"><small>Đồng đội</small><b>${base.trialPartners}/${M.P.trialMinPartners}</b></div>
        <div class="stat"><small>Thắng – Thua</small><b>${base.wins}–${base.games - base.wins}</b></div>
      </div>
      <p>Điểm trình độ chưa công bố trong giai đoạn ghi thử.</p>${link}
      <button class="closebtn" type="button" onclick="closeSheet()">Đóng</button>`);
    return;
  }
  const { ranked, need } = board();
  const s = (tab === 'skill' ? M.skill : M.season);
  const p = ranked.find((x) => x.name === name) || s.prov.find((x) => x.name === name) || (tab === 'season' ? { ...base, games: 0, wins: 0, partners: 0, form: '', change: 0 } : base);
  const provisional = !ranked.find((x) => x.name === name);
  const rate = p.games ? Math.round(p.wins / p.games * 100) : 0;
  const d = deltaText(p);
  openSheet(`<div style="display:flex;align-items:center;gap:12px">
      <span class="av" style="width:56px;height:56px;font-size:17px">${avatar(name)}</span>
      <div><h2>${esc(name)}</h2><p style="margin:0">Bậc ${base.tier} · ${provisional ? `tạm tính ${p.games}/${need} trận` : 'hạng ' + p.rank + (tab === 'season' ? ' mùa này' : ' trình độ')}</p></div>
    </div>
    <div class="stats">
      <div class="stat"><small>${tab === 'skill' ? 'Điểm trình độ' : 'Điểm mùa'}</small><b>${p.rating}</b></div>
      <div class="stat"><small>Buổi gần nhất</small><b style="color:${d.c};font-size:15px">${d.t}</b></div>
      <div class="stat"><small>Tỷ lệ thắng</small><b>${rate}%</b></div>
      <div class="stat"><small>Số trận</small><b>${p.games}</b></div>
      <div class="stat"><small>Thắng – Thua</small><b>${p.wins}–${p.games - p.wins}</b></div>
      <div class="stat"><small>Số đồng đội</small><b>${p.partners}</b></div>
    </div>
    ${p.form ? `<p>5 trận gần nhất</p>
    <div class="meta" style="gap:6px">${p.form.split('').map((c) => `<span style="padding:4px 10px;border-radius:10px;font-size:12px;font-weight:800;background:${c === 'T' ? 'var(--win)' : 'var(--loss)'};color:${c === 'T' ? '#1B1446' : '#FFFFFF'}">${c === 'T' ? 'Thắng' : 'Thua'}</span>`).join('')}</div>` : ''}
    ${link}
    <button class="closebtn" type="button" onclick="closeSheet()">Đóng</button>`);
}

$('#meBar').onclick = () => {
  if (PB.session()) { if (me) openPlayer(me); return; }
  if (!M || !M.members.length) return;
  openSheet(`<h2>Bạn là ai?</h2><p>Chọn tên để trang tô sáng dòng của bạn. Chỉ lưu trên máy này.</p>
    <div class="pick">${M.members.map((m) => `<button type="button" class="${m.name === me ? 'sel' : ''}" data-pick="${esc(m.name)}">
      <span class="av">${avatar(m.name)}</span><span style="flex:1">${esc(m.name)}</span><span class="tier">${m.tier}</span></button>`).join('')}</div>`);
  document.querySelectorAll('[data-pick]').forEach((b) => {
    b.onclick = () => { me = b.dataset.pick; PB.setMe(me); closeSheet(); render(); };
  });
};

/* ---- tab, điều hướng ---- */
const celebrate = (ms) => { if (M && (tab === 'skill' ? M.skill : M.season).ranked.length && (tab === 'season' || M.published)) FX.show(ms); };
$('#tabSkill').onclick = () => { tab = 'skill'; render(); celebrate(2500); };
$('#tabSeason').onclick = () => { tab = 'season'; render(); celebrate(2500); };
function toast(msg) { PB.ui.toast(msg, 1800); }

/* ---- pháo hoa cụm top 3 ---- */
const FX = (() => {
  const cv = $('#fx'), ctx = cv.getContext('2d'), stage = $('#stage');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const NIGHT_C = ['#C6F432', '#2BD4A4', '#5BB8FF', '#FFD23F', '#FF7A45', '#FFFFFF'], DAY_C = ['#EF4F24', '#0BA58A', '#2B7FE0', '#F2A900', '#7FAE00', '#E0457B'];
  const pal = () => document.documentElement.classList.contains('night') ? NIGHT_C : DAY_C;
  let W = 0, H = 0, parts = [], rockets = [], raf = 0, timer = 0, until = 0;
  function size() {
    const r = stage.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2);
    W = r.width; H = r.height; cv.width = W * d; cv.height = H * d; ctx.setTransform(d, 0, 0, d, 0, 0);
  }
  function explode(x, y, c) {
    const C = pal(), n = 46 + Math.random() * 20, c2 = C[(Math.random() * C.length) | 0];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * .2, sp = 1.6 + Math.random() * 2.6;
      parts.push({ x, y, px: x, py: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, decay: .012 + Math.random() * .012, c: Math.random() < .25 ? c2 : c, s: 1.6 + Math.random() * 1.4 });
    }
  }
  function launch(tx, ty) {
    const x = tx ?? W * (.12 + Math.random() * .76), y = ty ?? H * (.10 + Math.random() * .22);
    rockets.push({ x: x + (Math.random() - .5) * 30, y: H, tx: x, ty: y, c: pal()[(Math.random() * 5) | 0] });
    loop();
  }
  function frame() {
    ctx.clearRect(0, 0, W, H);
    const night = document.documentElement.classList.contains('night');
    ctx.globalCompositeOperation = night ? 'lighter' : 'source-over';
    rockets = rockets.filter((r) => {
      const py = r.y; r.y += (r.ty - r.y) * .09 - 2.2; r.x += (r.tx - r.x) * .08;
      ctx.strokeStyle = r.c; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(r.x, py + 10); ctx.lineTo(r.x, r.y); ctx.stroke();
      if (r.y <= r.ty + 4) { explode(r.x, r.y, r.c); return false; }
      return true;
    });
    parts = parts.filter((p) => {
      p.px = p.x; p.py = p.y; p.vx *= .975; p.vy = p.vy * .975 + .045; p.x += p.vx; p.y += p.vy; p.life -= p.decay;
      if (p.life <= 0) return false;
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.strokeStyle = p.c; ctx.lineWidth = p.s; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(p.px - p.vx * 1.6, p.py - p.vy * 1.6); ctx.lineTo(p.x, p.y); ctx.stroke();
      if (p.life > .55 && Math.random() < .25) { ctx.fillStyle = '#FFFFFF'; ctx.fillRect(p.x - .8, p.y - .8, 1.6, 1.6); }
      return true;
    });
    ctx.globalAlpha = 1;
    raf = rockets.length || parts.length ? requestAnimationFrame(frame) : 0;
  }
  function loop() { if (!raf) raf = requestAnimationFrame(frame); }
  function show(ms) {
    if (calm) return;
    until = Date.now() + ms; clearTimeout(timer);
    [0, 350, 800].forEach((t) => setTimeout(() => launch(), t));
    const tick = () => {
      if (document.hidden) { timer = setTimeout(tick, 1500); return; }
      if (Date.now() < until) { launch(); timer = setTimeout(tick, 700 + Math.random() * 500); }
      else { launch(); timer = setTimeout(tick, 7000 + Math.random() * 3000); }
    };
    timer = setTimeout(tick, 1300);
  }
  size(); addEventListener('resize', size);
  stage.addEventListener('pointerdown', (e) => {
    if (calm) return;
    const r = stage.getBoundingClientRect(); launch(e.clientX - r.left, Math.min(e.clientY - r.top, H * .45));
  });
  return { show, size };
})();
applyTheme();
render();
let shown = false;
PB.load((model) => {
  me = PB.me();
  M = model; loadErr = ''; render();
  if (!shown) { shown = true; requestAnimationFrame(() => { FX.size(); celebrate(5000); }); }
}, (e, hadCache) => { loadErr = String(e.message || e); if (!hadCache) render(); else toast('Chưa tải được bản mới, đang hiện bản lưu trên máy'); });
