/* Trang Bảng xếp hạng: bục top 3 + các hạng tiếp theo, 2 bảng Trình độ / Mùa. Dữ liệu thật qua PB (assets/js);
 * có bản lưu trên máy thì hiện ngay, bản mới tải ngầm. */
let M = null, loadErr = '';

const { $, esc, toast } = PB.ui;
const avatar = (n) => PB.ui.avatar(M, n);   /* ảnh lỗi → chữ viết tắt (xử lý chung ở pb-ui) */
const dm = (sid) => sid.slice(8, 10) + '/' + sid.slice(5, 7) + '/' + sid.slice(0, 4);

let tab = 'skill';
let me = PB.me();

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
const formDots = (f) => f.split('').map((c) => `<span class="dot" style="background:${c === 'T' ? 'var(--win)' : 'var(--loss)'}"></span>`).join('');
/* điểm khởi đầu (dòng định hạng trong tab ratings), cao nhất lên đầu */
const startRows = () => Object.values(M.rowsBySid).flatMap((o) => Object.values(o)).filter((r) => r.phase === 'trial' && M.byName[r.name])
  .map((r) => ({ ...r, tier: M.byName[r.name].tier })).sort((a, b) => b.after - a.after || a.name.localeCompare(b.name, 'vi'));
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

  /* đã chốt định hạng, chưa chốt buổi chơi thật nào: hiện điểm khởi đầu */
  if (tab === 'skill' && !M.published && M.trial.closedAt) {
    const rows = startRows();
    $('#podium').innerHTML = notice('Điểm khởi đầu', `Định hạng đã chốt. Điểm thay đổi từ buổi chơi thật đầu tiên ${dm(M.P.officialStart)}.`);
    head.style.display = ''; head.textContent = `Điểm khởi đầu · ${rows.length} người`;
    $('#list').innerHTML = rows.map((r, i) => {
      const dv = Math.round(r.after - r.before), dc = dv > 0 ? 'var(--ok)' : dv < 0 ? 'var(--bad)' : 'var(--sub)';
      return `<li><button class="row${r.name === me ? ' me' : ''}" type="button" data-name="${esc(r.name)}" style="animation-delay:${i * 0.03}s">
        <span class="rank">${i + 1}</span>
        <span class="av">${avatar(r.name)}</span>
        <span class="mid"><span class="nm">${esc(r.name)}<span class="tier">${r.tier}</span></span>
          <span class="meta"><small>${r.gamesTotal} trận định hạng${r.gamesTotal < M.P.nNew ? ' · tạm tính' : ''}</small></span></span>
        <span class="right"><b>${Math.round(r.after)}</b><i style="color:${dc}">${dv > 0 ? '+' : dv < 0 ? '−' : ''}${Math.abs(dv)}</i></span>
      </button></li>`;
    }).join('');
    $('#provWrap').innerHTML = '';
    const mi = rows.findIndex((r) => r.name === me);
    meBar(mi >= 0 ? { rank: mi + 1, rating: Math.round(rows[mi].after) } : null, null);
    bindNames();
    return;
  }

  /* giai đoạn định hạng: chưa công bố điểm */
  if (tab === 'skill' && !M.published) {
    const T = M.trial, pct = Math.min(100, Math.round(T.matches / T.target * 100));
    $('#podium').innerHTML = notice(T.closedAt ? 'Đã chốt định hạng' : 'Đang định hạng',
      T.closedAt ? `Điểm khởi đầu đã tính xong. Bảng điểm trình độ mở từ ${dm(M.P.officialStart)}.` : `Bảng điểm trình độ mở ${M.P.startKnown ? 'từ ' + dm(M.P.officialStart) : 'sau khi CLB hoàn thành định hạng (sớm nhất ' + dm(M.P.officialStart) + ')'}. Trong giai đoạn định hạng, điểm chưa công bố.`,
      `<div class="tprog"><div class="tbar"><span style="width:${pct}%"></span></div><small>${T.matches}/${T.target} trận hợp lệ · ${T.okMembers}/${T.needMembers} người cần đủ ${M.P.trialMinMatches} trận và ${M.P.trialMinPartners} đồng đội</small></div>`);
    head.style.display = ''; head.textContent = 'Tiến độ định hạng từng người';
    $('#list').innerHTML = T.members.map((p, i) => {
      const ok = p.trialGames >= M.P.trialMinMatches && p.trialPartners >= M.P.trialMinPartners;
      return `<li><button class="row${p.name === me ? ' me' : ''}" type="button" data-name="${esc(p.name)}" style="animation-delay:${i * 0.03}s">
        <span class="rank">${ok ? '✓' : ''}</span>
        <span class="av">${avatar(p.name)}</span>
        <span class="mid"><span class="nm">${esc(p.name)}<span class="tier">${p.tier}</span></span>
          <span class="meta"><small>${p.trialPartners}/${M.P.trialMinPartners} đồng đội</small></span></span>
        <span class="right"><b>${p.trialGames}</b><i class="c-sub">/${M.P.trialMinMatches} trận</i></span>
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

  if (ranked.length) $('#podium').innerHTML = PB.ui.podium(ranked, avatar);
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
    <span class="who">${esc(me)} · ${mine ? (tab === 'skill' && !M.published ? 'hạng khởi đầu ' : 'hạng ') + mine.rank : meProv ? 'tạm tính' : tp && !M.published && tab === 'skill' ? 'định hạng' : '–'}</span>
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
  const link = `<a class="closebtn btnlink" href="thanhvien.html#tv-${encodeURIComponent(name)}">Xem hồ sơ đầy đủ</a>`;
  const sr = tab === 'skill' && !M.published && M.trial.closedAt ? startRows() : null, si = sr ? sr.findIndex((r) => r.name === name) : -1;
  if (sr && si >= 0) {
    const r = sr[si], dv = Math.round(r.after - r.before);
    openSheet(`<div class="shead">
        <span class="av av56">${avatar(name)}</span>
        <div><h2>${esc(name)}</h2><p class="m0">Bậc ${base.tier} · hạng khởi đầu ${si + 1}/${sr.length}</p></div></div>
      <div class="stats">
        <div class="stat"><small>Điểm khởi đầu</small><b>${Math.round(r.after)}</b></div>
        <div class="stat"><small>So với điểm bậc</small><b style="color:${dv > 0 ? 'var(--ok)' : dv < 0 ? 'var(--bad)' : 'var(--sub)'}">${dv > 0 ? '+' : dv < 0 ? '−' : ''}${Math.abs(dv)}</b></div>
        <div class="stat"><small>Trận định hạng</small><b>${r.gamesTotal}</b></div>
        <div class="stat"><small>Thắng – Thua</small><b>${base.wins}–${base.games - base.wins}</b></div>
      </div>
      <p>${r.gamesTotal < M.P.nNew ? `Tạm tính: cần đủ ${M.P.nNew} trận (tính cả định hạng) để có tên trên bảng trình độ. ` : ''}Điểm bắt đầu thay đổi từ buổi chơi thật ${dm(M.P.officialStart)}.</p>${link}
      <button class="closebtn" type="button" onclick="closeSheet()">Đóng</button>`);
    return;
  }
  if (tab === 'skill' && !M.published) {
    openSheet(`<div class="shead">
        <span class="av av56">${avatar(name)}</span>
        <div><h2>${esc(name)}</h2><p class="m0">Bậc ${base.tier} · đang định hạng</p></div></div>
      <div class="stats">
        <div class="stat"><small>Trận định hạng</small><b>${base.trialGames}/${M.P.trialMinMatches}</b></div>
        <div class="stat"><small>Đồng đội</small><b>${base.trialPartners}/${M.P.trialMinPartners}</b></div>
        <div class="stat"><small>Thắng – Thua</small><b>${base.wins}–${base.games - base.wins}</b></div>
      </div>
      <p>Điểm trình độ chưa công bố trong giai đoạn định hạng.</p>${link}
      <button class="closebtn" type="button" onclick="closeSheet()">Đóng</button>`);
    return;
  }
  const { ranked, need } = board();
  const s = (tab === 'skill' ? M.skill : M.season);
  const p = ranked.find((x) => x.name === name) || s.prov.find((x) => x.name === name) || (tab === 'season' ? { ...base, games: 0, wins: 0, partners: 0, form: '', change: 0 } : base);
  const provisional = !ranked.find((x) => x.name === name);
  const rate = p.games ? Math.round(p.wins / p.games * 100) : 0;
  const d = deltaText(p);
  openSheet(`<div class="shead">
      <span class="av av56">${avatar(name)}</span>
      <div><h2>${esc(name)}</h2><p class="m0">Bậc ${base.tier} · ${provisional ? `tạm tính ${p.games}/${need} trận` : 'hạng ' + p.rank + (tab === 'season' ? ' mùa này' : ' trình độ')}</p></div>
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
    <div class="meta g6">${p.form.split('').map((c) => `<span style="padding:4px 10px;border-radius:10px;font-size:12px;font-weight:800;background:${c === 'T' ? 'var(--win)' : 'var(--loss)'};color:${c === 'T' ? '#1B1446' : '#FFFFFF'}">${c === 'T' ? 'Thắng' : 'Thua'}</span>`).join('')}</div>` : ''}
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

/* ---- pháo hoa cụm top 3 (dùng chung ở pb-ui) ---- */
const FX = PB.ui.fireworks($('#stage'), $('#fx'));
render();
let shown = false;
PB.load((model) => {
  me = PB.me();
  M = model; loadErr = ''; render();
  if (!shown) { shown = true; requestAnimationFrame(() => { FX.size(); celebrate(5000); }); }
}, (e, hadCache) => { loadErr = String(e.message || e); if (!hadCache) render(); else toast('Chưa tải được bản mới, đang hiện bản lưu trên máy'); });
