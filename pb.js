/* MIA Pickleball Club — dữ liệu dùng chung cho mọi trang.
 * Đọc từ cổng Apps Script (Google Sheet "MIA Pickleball Club - Database").
 * Cách hiện nhanh: có bản lưu trên máy thì hiện ngay, tải bản mới ngầm rồi vẽ lại.
 * Điểm trình độ lấy từ tab ratings (máy chủ tính khi admin chốt buổi); trang chỉ dựng lại để hiển thị.
 */
(function (root) {
  const API = 'https://script.google.com/macros/s/AKfycbxGBuw1j28jVstfN4s9F2sYvmKycI0i2_niU0q6aQet_6yndw_MsTdesWP68lpLbo8i/exec';
  const CACHE = 'pb_cache_v1';

  const ls = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} }
  };

  /* ---------- luật MIA Rating v1.0 ---------- */
  const E = (ra, rb) => 1 / (1 + Math.pow(10, (rb - ra) / 400));
  const core = (ra, rb, sa, sb, C) => {
    const e = E(ra, rb), w = sa > sb ? 1 : 0;
    return 0.5 * (w - e) + (sa / (sa + sb) - (0.5 + C * (e - 0.5)));
  };
  function validScore(a, b) {
    if (a === '' || b === '' || a === null || b === null || a === undefined || b === undefined) return false;
    a = Number(a); b = Number(b);
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0) return false;
    const w = Math.max(a, b), l = Math.min(a, b);
    if (w < 11) return false;
    return w === 11 ? l <= 9 : w - l === 2;
  }
  /* Điểm hiệu suất mùa X: tổng Lõi (không chặn) các trận trong mùa + các trận ảo hoà = 0. */
  function seasonX(games, rSkill, C, nVirtual) {
    const f = (X) => {
      let s = 0;
      for (const g of games) s += core((X + g.mate) / 2, g.opp, g.my, g.their, C);
      return s + nVirtual * (0.5 + C) * (0.5 - E(X, rSkill));
    };
    let lo = 400, hi = 1600;
    for (let i = 0; i < 100; i++) { const mid = (lo + hi) / 2; if (f(mid) > 0) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  }

  /* ---------- ngày ---------- */
  const pad = (n) => String(n).padStart(2, '0');
  const sidOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dateOf = (sid) => { const [y, m, d] = String(sid).split('-').map(Number); return new Date(y, m - 1, d); };
  const seasonOf = (sid) => sid.slice(0, 4) + '-Q' + Math.ceil(Number(sid.slice(5, 7)) / 3);
  const hourOf = (t, d) => { const m = String(t || '').match(/(\d{1,2}):(\d{2})/); return m ? +m[1] + +m[2] / 60 : d; };
  const dayDiff = (a, b) => Math.round((dateOf(b) - dateOf(a)) / 864e5);

  /* Buổi kế tiếp theo lịch cố định. grace = số giờ sau giờ kết thúc vẫn tính là "buổi hôm nay". */
  function nextSession(P, now, grace) {
    now = now || new Date();
    const base = new Date(now.getFullYear(), now.getMonth(), now.getDate()), h = now.getHours() + now.getMinutes() / 60;
    for (let d = 0; d < 8; d++) {
      const x = new Date(base); x.setDate(base.getDate() + d);
      if (P.days.includes(x.getDay()) && (d > 0 || h < P.end + (grace || 0))) {
        const live = d === 0 && h >= P.start && h < P.end;
        return { date: x, sid: sidOf(x), live, today: d === 0 };
      }
    }
    return { date: base, sid: sidOf(base), live: false, today: true };
  }

  /* ---------- dựng mô hình dữ liệu ---------- */
  const TIERS = ['A', 'B', 'C', 'D', 'E'];
  function build(raw) {
    raw = raw || {};
    const cfg = raw.config || {};
    const num = (k, d) => { const v = parseFloat(cfg[k]); return isFinite(v) ? v : d; };
    const P = {
      C: num('c_coef', NaN), kStd: num('k_std', 12), kNew: num('k_new', 24), nNew: num('n_new', 10),
      tier: { A: num('tier_a_start', 1050), B: num('tier_b_start', 1000), C: num('tier_c_start', 900), D: num('tier_d_start', 800), E: num('tier_e_start', 700) },
      trialTarget: num('trial_target_matches', 50), trialMinMatches: num('trial_min_matches_member', 8),
      trialMinPartners: num('trial_min_partners', 4), trialShare: num('trial_member_share', 0.8), trialClosedAt: String(cfg.trial_closed_at || ''), seasonMin: num('season_min_matches', 60),
      virtual: num('season_virtual_matches', 2), near: num('near_level_gap', 30), awayDays: num('away_days', 30),
      officialStart: /^\d{4}-\d{2}-\d{2}$/.test(cfg.official_start || '') ? cfg.official_start : '2027-01-04',
      season1End: /^\d{4}-\d{2}-\d{2}$/.test(cfg.season1_end || '') ? cfg.season1_end : '2027-03-31',
      days: String(cfg.schedule_days || '2,4,6').split(',').map((x) => parseInt(x, 10)).filter((x) => x >= 2 && x <= 8).map((x) => (x - 1) % 7),
      start: hourOf(cfg.schedule_start, 18), end: hourOf(cfg.schedule_end, 20),
      venue: String(cfg.venue_name || '').trim(), venueAddr: String(cfg.venue_address || '').trim(), venueMap: String(cfg.venue_map_url || '').trim()
    };
    if (!P.days.length) P.days = [1, 3, 5];
    const today = sidOf(new Date());
    /* Ghi thử không giới hạn thời gian: chơi thật chỉ bắt đầu sau khi admin hoàn thành ghi thử (và không sớm hơn official_start). */
    {
      const nextDay = (sid) => { const d = dateOf(sid); d.setDate(d.getDate() + 1); return sidOf(d); };
      const closedDay = /^\d{4}-\d{2}-\d{2}/.test(P.trialClosedAt) ? P.trialClosedAt.slice(0, 10) : '';
      P.startKnown = !!closedDay; P.earliestStart = P.officialStart;
      if (closedDay) { if (nextDay(closedDay) > P.officialStart) P.officialStart = nextDay(closedDay); }
      else if (today >= P.officialStart) P.officialStart = nextDay(today);
      P.phaseOf = (sid) => (!closedDay ? 'trial' : sid >= P.officialStart ? 'official' : 'trial');
    }

    /* thành viên */
    const members = (raw.members || []).filter((m) => m && String(m.nickname || '').trim() && m.active !== false)
      .map((m) => ({ name: String(m.nickname).trim(), tier: TIERS.includes(String(m.tier).trim().toUpperCase()) ? String(m.tier).trim().toUpperCase() : 'C', photo: photoOf(String(m.nickname).trim(), m.photo_url), fullName: m.full_name || '', gender: m.gender || '', joined: m.joined_date || '' }));
    const byName = Object.fromEntries(members.map((m) => [m.name, m]));
    const inactive = (raw.members || []).filter((m) => m && String(m.nickname || '').trim() && m.active === false)
      .map((m) => ({ name: String(m.nickname).trim(), tier: TIERS.includes(String(m.tier).trim().toUpperCase()) ? String(m.tier).trim().toUpperCase() : 'C', fullName: m.full_name || '' }));
    const names = members.map((m) => m.name);

    /* buổi */
    const sessions = {};
    const sess = (sid) => (sessions[sid] = sessions[sid] || {
      sid, date: dateOf(sid), phase: P.phaseOf(sid), status: 'open', courts: '', closedAt: '',
      matches: [], attendance: {}
    });
    (raw.sessions || []).forEach((s) => {
      const sid = String(s.session_id || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(sid)) return;
      const x = sess(sid);
      if (s.phase === 'trial' || s.phase === 'official') x.phase = s.phase;
      x.status = s.status === 'closed' ? 'closed' : 'open';
      x.courts = s.courts; x.closedAt = s.closed_at || '';
    });
    (raw.attendance || []).forEach((a) => {
      const sid = String(a.session_id || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(sid) || !a.nickname) return;
      sess(sid).attendance[a.nickname] = a.status;
    });

    /* trận */
    const toNum = (v) => (v === '' || v === null || v === undefined ? null : Number(v));
    /* khớp cột check trên Sheet: 4 tên phải có trong tab members (kể cả người đã nghỉ) */
    const allNames = new Set((raw.members || []).map((m) => String(m.nickname || '').trim()).filter(Boolean));
    const matches = (raw.matches || []).filter((m) => /^\d{4}-\d{2}-\d{2}$/.test(String(m.session_id || ''))).map((m) => {
      const x = {
        id: String(m.match_id || ''), sid: String(m.session_id), round: Number(m.round_no) || 0, court: Number(m.court_no) || 0,
        A: [m.a1, m.a2].map((s) => String(s || '').trim()), B: [m.b1, m.b2].map((s) => String(s || '').trim()),
        sa: toNum(m.score_a), sb: toNum(m.score_b), status: m.status || 'planned', by: String(m.entered_by || ''), at: String(m.updated_at || '')
      };
      x.played = x.status === 'played' && validScore(x.sa, x.sb) && new Set([...x.A, ...x.B]).size === 4 && [...x.A, ...x.B].every((p) => p && allNames.has(p));
      return x;
    }).sort((a, b) => (a.sid < b.sid ? -1 : a.sid > b.sid ? 1 : 0) || a.round - b.round || a.court - b.court || (a.id < b.id ? -1 : 1));
    matches.forEach((m) => sess(m.sid).matches.push(m));

    /* điểm từ tab ratings */
    const rows = (raw.ratings || []).filter((r) => r.nickname && /^\d{4}-\d{2}-\d{2}$/.test(String(r.session_id || '')))
      .map((r) => ({ sid: String(r.session_id), name: r.nickname, phase: r.phase, before: +r.rating_before, after: +r.rating_after, delta: +r.delta, gamesTotal: +r.games_total || 0 }))
      .sort((a, b) => (a.sid < b.sid ? -1 : a.sid > b.sid ? 1 : 0));
    const rowsBySid = {};
    rows.forEach((r) => { (rowsBySid[r.sid] = rowsBySid[r.sid] || {})[r.name] = r; });
    const officialClosed = Object.values(sessions).filter((s) => s.phase === 'official' && s.status === 'closed' && rowsBySid[s.sid]).map((s) => s.sid).sort();
    const published = officialClosed.length > 0;

    /* dựng lại diễn biến từng trận chơi thật (khớp cách máy chủ tính) */
    const matchDelta = new Map(), matchRatings = new Map();
    if (isFinite(P.C)) officialClosed.forEach((sid) => {
      /* cùng thứ tự máy chủ tính: theo lượt rồi theo sân */
      const R = {}, G = {}, list = sessions[sid].matches.filter((m) => m.played).slice().sort((a, b) => (a.round - b.round) || (a.court - b.court));
      const cnt = {}; list.forEach((m) => [...m.A, ...m.B].forEach((p) => { cnt[p] = (cnt[p] || 0) + 1; }));
      Object.values(rowsBySid[sid]).forEach((r) => { R[r.name] = r.before; G[r.name] = r.gamesTotal - (cnt[r.name] || 0); });
      list.forEach((m) => {
        const get = (p) => (R[p] !== undefined ? R[p] : P.tier[(byName[p] || {}).tier] || 1000);
        const at = Object.fromEntries([...m.A, ...m.B].map((p) => [p, get(p)]));
        const ra = (at[m.A[0]] + at[m.A[1]]) / 2, rb = (at[m.B[0]] + at[m.B[1]]) / 2;
        let d = core(ra, rb, m.sa, m.sb, P.C);
        if (m.sa > m.sb && d < 0) d = 0;
        if (m.sb > m.sa && d > 0) d = 0;
        const ch = {};
        m.A.forEach((p) => { ch[p] = ((G[p] || 0) < P.nNew ? P.kNew : P.kStd) * d; });
        m.B.forEach((p) => { ch[p] = -((G[p] || 0) < P.nNew ? P.kNew : P.kStd) * d; });
        Object.keys(ch).forEach((p) => { R[p] = get(p) + ch[p]; G[p] = (G[p] || 0) + 1; });
        matchDelta.set(m, ch); matchRatings.set(m, at);
      });
    });

    /* thống kê từng người: chỉ tính trận hợp lệ của buổi đã chốt */
    const counted = matches.filter((m) => m.played && sessions[m.sid].status === 'closed');
    const st = {};
    const S = (p) => (st[p] = st[p] || { games: 0, wins: 0, partners: new Set(), log: [], trialGames: 0, trialPartners: new Set(), last: '' });
    counted.forEach((m) => {
      const aw = m.sa > m.sb, ph = sessions[m.sid].phase, ch = matchDelta.get(m);
      [[m.A, m.B, m.sa, m.sb, aw], [m.B, m.A, m.sb, m.sa, !aw]].forEach(([mine, opp, my, their, win]) => {
        mine.forEach((p, i) => {
          const s = S(p), partner = mine[1 - i];
          s.games++; if (win) s.wins++; s.partners.add(partner); s.last = m.sid;
          s.log.push({ sid: m.sid, round: m.round, phase: ph, partner, opp, my, their, win, d: ch ? ch[p] : null, m });
        });
      });
    });

    /* ghi thử: đếm mọi trận hợp lệ của buổi ghi thử, kể cả buổi chưa chốt */
    matches.filter((m) => m.played && sessions[m.sid].phase === 'trial').forEach((m) => {
      [m.A, m.B].forEach((t) => t.forEach((p, i) => { const s = S(p); s.trialGames++; s.trialPartners.add(t[1 - i]); }));
    });

    /* trình độ */
    const lastRow = {};
    rows.forEach((r) => { lastRow[r.name] = r; });
    const lastOfficial = officialClosed[officialClosed.length - 1] || '';
    const ratingOf = (p) => (lastRow[p] ? lastRow[p].after : P.tier[(byName[p] || {}).tier] || 1000);
    const player = (p) => {
      const s = st[p] || S(p), lr = lastRow[p];
      const offRows = rows.filter((r) => r.name === p && r.phase === 'official');
      const lastOff = offRows[offRows.length - 1];
      return {
        name: p, tier: (byName[p] || {}).tier || 'B', photo: (byName[p] || {}).photo || '',
        rating: Math.round(ratingOf(p)), exact: ratingOf(p), games: s.games, wins: s.wins, partners: s.partners.size,
        change: lastOff ? Math.round(lastOff.delta) : 0, changeExact: lastOff ? lastOff.delta : 0,
        prevRating: lr && lr.sid === lastOfficial ? lr.before : ratingOf(p),
        form: s.log.slice(-5).map((x) => (x.win ? 'T' : 'B')).join(''),
        last: s.last, away: !!s.last && dayDiff(s.last, today) > P.awayDays,
        trialGames: s.trialGames, trialPartners: s.trialPartners.size, log: s.log
      };
    };
    const players = Object.fromEntries(names.map((p) => [p, player(p)]));
    const rankBy = (list, key) => list.slice().sort((a, b) => b[key] - a[key] || b.games - a.games).map((p, i) => ({ ...p, rank: i + 1 }));
    const skillRanked = rankBy(names.map((p) => players[p]).filter((p) => p.games >= P.nNew), 'exact');
    const prevRank = Object.fromEntries(rankBy(skillRanked, 'prevRating').map((p) => [p.name, p.rank]));
    skillRanked.forEach((p) => { p.rankChange = published ? prevRank[p.name] - p.rank : 0; });
    const skill = {
      ranked: skillRanked,
      prov: names.map((p) => players[p]).filter((p) => p.games < P.nNew).sort((a, b) => b.games - a.games || a.name.localeCompare(b.name, 'vi')),
      need: P.nNew
    };

    /* mùa */
    const nowSeasonSid = lastOfficial || (today >= P.officialStart ? today : P.officialStart);
    const seasonKey = seasonOf(nowSeasonSid);
    const qStart = (() => { const y = +seasonKey.slice(0, 4), q = +seasonKey.slice(-1); return sidOf(new Date(y, (q - 1) * 3, 1)); })();
    const qEnd = (() => { const y = +seasonKey.slice(0, 4), q = +seasonKey.slice(-1); return sidOf(new Date(y, q * 3, 0)); })();
    const sStart = qStart < P.officialStart ? P.officialStart : qStart;
    const sEnd = seasonOf(P.officialStart) === seasonKey && P.season1End < qEnd ? P.season1End : qEnd;
    const seasonNo = (() => { const a = seasonOf(P.officialStart), y = +seasonKey.slice(0, 4) - +a.slice(0, 4); return y * 4 + (+seasonKey.slice(-1) - +a.slice(-1)) + 1; })();
    const weeks = Math.max(1, Math.ceil((dayDiff(sStart, sEnd) + 1) / 7));
    const week = today < sStart ? 0 : Math.min(weeks, Math.floor(dayDiff(sStart, today) / 7) + 1);
    const seasonSids = officialClosed.filter((sid) => sid >= sStart && sid <= sEnd);
    const xFor = (p, upto) => {
      const g = [];
      (st[p] ? st[p].log : []).forEach((x) => {
        if (x.phase !== 'official' || !seasonSids.includes(x.sid) || (upto && x.sid > upto)) return;
        const at = matchRatings.get(x.m); if (!at) return;
        g.push({ mate: at[x.partner], opp: (at[x.opp[0]] + at[x.opp[1]]) / 2, my: x.my, their: x.their, win: x.win });
      });
      return { g, X: isFinite(P.C) ? seasonX(g, ratingOf(p), P.C, P.virtual) : ratingOf(p) };
    };
    const prevSeasonSid = seasonSids[seasonSids.length - 2] || '';
    const seasonPlayers = names.map((p) => {
      const { g, X } = xFor(p), prev = seasonSids.length > 1 ? xFor(p, prevSeasonSid).X : X;
      const partners = new Set(), log = (st[p] ? st[p].log : []).filter((x) => x.phase === 'official' && seasonSids.includes(x.sid));
      log.forEach((x) => partners.add(x.partner));
      return { ...players[p], rating: Math.round(X), exact: X, prevRating: prev, change: Math.round(X - prev), games: g.length,
        wins: g.filter((x) => x.win).length, partners: partners.size, form: log.slice(-5).map((x) => (x.win ? 'T' : 'B')).join('') };
    });
    const seasonRanked = rankBy(seasonPlayers.filter((p) => p.games >= P.seasonMin), 'exact');
    const sPrev = Object.fromEntries(rankBy(seasonRanked, 'prevRating').map((p) => [p.name, p.rank]));
    seasonRanked.forEach((p) => { p.rankChange = sPrev[p.name] - p.rank; });
    if (seasonRanked[0]) seasonRanked[0].label = 'Dẫn đầu mùa';
    const season = {
      key: seasonKey, no: seasonNo, start: sStart, end: sEnd, week, weeks, started: today >= sStart,
      ranked: seasonRanked, prov: seasonPlayers.filter((p) => p.games > 0 && p.games < P.seasonMin).sort((a, b) => b.games - a.games),
      need: P.seasonMin
    };

    /* ghi thử */
    const trialSids = Object.values(sessions).filter((s) => s.phase === 'trial' && s.matches.some((m) => m.played)).map((s) => s.sid);
    const trialPlayed = matches.filter((m) => m.played && sessions[m.sid].phase === 'trial');
    const trialTarget = Math.max(P.trialTarget, 2 * names.length);
    const trialMembers = names.map((p) => players[p]).sort((a, b) => b.trialGames - a.trialGames || b.trialPartners - a.trialPartners || a.name.localeCompare(b.name, 'vi'));
    const okMembers = trialMembers.filter((p) => p.trialGames >= P.trialMinMatches && p.trialPartners >= P.trialMinPartners).length;
    const needMembers = Math.ceil(P.trialShare * names.length);
    const playedIds = new Set(trialPlayed.map((m) => m.id));
    const pool = (raw.pool || []).filter((x) => x && x.pool_id).map((x) => ({
      id: String(x.pool_id), A: [x.a1, x.a2].map((v) => String(v || '').trim()), B: [x.b1, x.b2].map((v) => String(v || '').trim()), note: x.note || ''
    })).map((x) => ({ ...x, played: playedIds.has(x.id) }));
    const trial = {
      sessions: trialSids.length, matches: trialPlayed.length, target: trialTarget, members: trialMembers, okMembers, needMembers,
      done: trialPlayed.length >= trialTarget && names.length > 0 && okMembers >= needMembers,
      closedAt: P.trialClosedAt, pool, played: trialPlayed
    };

    /* lịch sử điểm cho biểu đồ hồ sơ */
    const history = (p) => {
      const pts = [];
      (st[p] ? st[p].log : []).forEach((x) => {
        if (x.d === null || x.d === undefined) return;
        const at = matchRatings.get(x.m); if (!at) return;
        if (!pts.length) pts.push({ x: 0, y: at[p] });
        pts.push({ x: pts.length, y: at[p] + x.d });
      });
      return pts;
    };

    return {
      P, today, members, names, byName, inactive, players, sessions, matches, rowsBySid, published, phaseNow: P.phaseOf(today),
      skill, season, trial, history, generatedAt: raw.generated_at || ''
    };
  }

  /* ---------- menu dưới: đang ghi thử thì hiện "Ghi thử", chốt ghi thử xong mới hiện "Xếp hạng" ---------- */
  const SVG = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const NAV = {
    rank: { href: 'xephang.html', html: SVG('<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>') + '<span>Xếp hạng</span>' },
    trial: { href: 'ghithu.html', html: SVG('<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1"/><path d="M9 12.5l2 2 4-4.5"/>') + '<span>Ghi thử</span>' }
  };
  /* Chỉ đổi sang "Xếp hạng" khi admin đã chốt ghi thử (config trial_closed_at). Nhớ trạng thái trên máy để lần sau hiện đúng ngay. */
  function navMode(model) {
    let trial;
    if (model) { trial = !model.P.trialClosedAt; ls.set('pb_nav_mode', trial ? 'trial' : 'rank'); }
    else trial = ls.get('pb_nav_mode') !== 'rank';
    const b = (typeof document !== 'undefined') && document.querySelector('.tabbar a[href="buoi.html"]');
    if (b) b.style.display = trial ? 'none' : '';
    const a = (typeof document !== 'undefined') && document.querySelector('.tabbar a[href="xephang.html"], .tabbar a[href="ghithu.html"]');
    if (!a) return trial;
    const want = NAV[trial ? 'trial' : 'rank'];
    if (a.getAttribute('href') !== want.href) {
      a.setAttribute('href', want.href); a.innerHTML = want.html;
      const here = location.pathname.split('/').pop() === want.href;
      a.classList.toggle('on', here);
      if (here) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
    return trial;
  }
  try { navMode(null); } catch (e) {}

  /* ---------- đăng nhập từng thành viên: mã riêng, máy nhớ 30 ngày ---------- */
  const SKEY = 'pb_session';
  function session() { try { const s = JSON.parse(ls.get(SKEY)); if (s && s.token && s.exp > Date.now()) return s; } catch (e) {} return null; }
  function saveSession(r) {
    const s = { token: r.token, nick: r.nickname, admin: !!r.is_admin, exp: Math.min(r.exp || Infinity, Date.now() + 30 * 864e5) - 60000 };
    ls.set(SKEY, JSON.stringify(s)); ls.set('pb_me', s.nick); return s;
  }
  /* Admin xem như thành viên: chỉ đổi giao diện trên máy này, quyền thật trên máy chủ không đổi */
  const VKEY = 'pb_view_member';
  function memberView() { return ls.get(VKEY) === '1'; }
  function adminView() { const s = session(); return !!(s && s.admin) && !memberView(); }
  function setMemberView(on) { ls.set(VKEY, on ? '1' : null); }
  function setAdmin(v) { const s = session(); if (s) { s.admin = !!v; ls.set(SKEY, JSON.stringify(s)); } }
  function logout() { ls.set(SKEY, null); ls.set(CACHE, null); ls.set('pb_me', null); location.reload(); }

  let gateOpen = false;
  function gate(done) {
    if (gateOpen || typeof document === 'undefined') return;
    gateOpen = true;
    if (!document.getElementById('pbGateCss')) {
      const st = document.createElement('style'); st.id = 'pbGateCss';
      st.textContent = `#pbGate{position:fixed;inset:0;z-index:100;overflow:auto;background:radial-gradient(120% 80% at 50% 0%,#43309A 0%,#261A6E 45%,#150F3C 100%);color:#fff;font-family:'Be Vietnam Pro',system-ui,sans-serif}
#pbGate .w{max-width:440px;margin:0 auto;padding:22px 16px 40px}
#pbGate .lg{display:flex;align-items:center;justify-content:space-between}#pbGate .lg img{height:16px}#pbGate .lg span{font-size:11px;font-weight:700;letter-spacing:.08em;color:#C3BDEB}
#pbGate h1{margin:26px 0 4px;font-size:32px;font-weight:800;text-transform:uppercase}#pbGate p{margin:0;color:#C3BDEB;font-size:13px;line-height:1.5}
#pbGate .q{width:100%;height:46px;margin:16px 0 4px;border-radius:14px;border:1.5px solid rgba(255,255,255,.16);background:rgba(255,255,255,.08);color:#fff;padding:0 14px;font:inherit;font-size:15px}
#pbGate .g{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:10px}
#pbGate .g button{min-height:64px;border-radius:16px;border:1.5px solid rgba(255,255,255,.14);background:rgba(255,255,255,.08);color:#fff;font:700 14px 'Be Vietnam Pro',system-ui,sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;padding:6px}
#pbGate .g small{font-size:10px;font-weight:600;color:#C3BDEB}
#pbGate .who{margin-top:22px;font-size:22px;font-weight:800}
#pbGate .pin{width:100%;height:58px;margin-top:12px;border-radius:16px;border:1.5px solid rgba(255,255,255,.2);background:rgba(255,255,255,.08);color:#fff;text-align:center;font:700 28px 'Barlow Condensed',system-ui,sans-serif;letter-spacing:.4em}
#pbGate .go{width:100%;min-height:52px;margin-top:14px;border-radius:16px;border:0;background:#C6F432;color:#1B1446;font:800 16px 'Be Vietnam Pro',system-ui,sans-serif}
#pbGate .go:disabled{opacity:.5}
#pbGate .bk{margin-top:16px;border:0;background:none;color:#C3BDEB;font:600 13px 'Be Vietnam Pro',system-ui,sans-serif;text-decoration:underline;padding:6px 0}
#pbGate .er{min-height:20px;margin-top:10px;color:#FF7A7A;font-size:13px;font-weight:600;text-align:center}
#pbGate .jn{width:100%;min-height:52px;margin-top:16px;border-radius:16px;border:1.5px dashed rgba(198,244,50,.55);background:rgba(198,244,50,.06);color:#C6F432;font:700 14px 'Be Vietnam Pro',system-ui,sans-serif;cursor:pointer}
#pbGate .jw{margin-top:16px;padding:12px 14px;border-radius:16px;background:rgba(255,179,71,.1);border:1px solid rgba(255,179,71,.4);font-size:13px;line-height:1.5;color:#FFE2B8}#pbGate .jw b{color:#fff}
#pbGate .jw .jl{display:inline-block;margin-top:6px;border:0;background:none;padding:0;color:#C6F432;font:700 13px 'Be Vietnam Pro',system-ui,sans-serif;text-decoration:underline;cursor:pointer}
#pbGate label.f{display:block;margin-top:14px;font-size:13px;font-weight:600;color:#C3BDEB}
#pbGate .in{display:block;width:100%;height:48px;margin-top:6px;border-radius:14px;border:1.5px solid rgba(255,255,255,.18);background:rgba(255,255,255,.08);color:#fff;padding:0 14px;font:600 16px 'Be Vietnam Pro',system-ui,sans-serif}
#pbGate .sg{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:6px}
#pbGate .sg button{min-height:46px;border-radius:14px;border:1.5px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:#fff;font:700 15px 'Be Vietnam Pro',system-ui,sans-serif;cursor:pointer}
#pbGate .sg button.on{background:#C6F432;border-color:#C6F432;color:#1B1446}
#pbGate .ok{width:64px;height:64px;margin:30px auto 0;border-radius:50%;display:grid;place-items:center;background:rgba(198,244,50,.14);color:#C6F432}
#pbGate .ct{text-align:center}#pbGate .ct .who{margin-top:14px}`;
      document.head.appendChild(st);
    }
    const el = document.createElement('div'); el.id = 'pbGate'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
    document.body.appendChild(el); document.body.style.overflow = 'hidden';
    const esc = (x) => String(x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const head = `<div class="lg"><img src="logo-chu.svg" alt="MIA.vn"><span>PICKLEBALL CLUB</span></div>`;
    let list = [], q = '', mine = null;
    const DEV = 'pb_dev', JKEY = 'pb_join';
    const devId = () => { let d = ls.get(DEV); if (!d || !/^[a-z0-9]{8,40}$/i.test(d)) { d = (Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)).slice(0, 24); ls.set(DEV, d); } return d; };
    const finish = () => { el.remove(); document.body.style.overflow = ''; gateOpen = false; done && done(); };
    function names(msg) {
      const shown = list.filter((m) => m.nickname.toLowerCase().includes(q.toLowerCase()));
      el.innerHTML = `<div class="w">${head}<h1>Bạn là ai?</h1><p>Chọn tên của bạn. Lần đầu đặt mã riêng 4–6 số; máy này sẽ nhớ 30 ngày.</p>
        ${list.length > 12 ? `<input class="q" id="gq" type="search" placeholder="Tìm tên…" value="${esc(q)}" aria-label="Tìm tên">` : ''}
        <div class="g">${msg ? `<p style="grid-column:1/-1">${esc(msg)}</p>` : shown.map((m) => `<button type="button" data-n="${esc(m.nickname)}">${esc(m.nickname)}<small>Bậc ${esc(m.tier || '')}${m.has_pin ? '' : ' · chưa có mã'}</small></button>`).join('')}</div>${loaded ? joinFoot() : ''}</div>`;
      const gq = el.querySelector('#gq'); if (gq) gq.oninput = () => { q = gq.value; const pos = gq.selectionStart; names(); const n = el.querySelector('#gq'); n.focus(); n.setSelectionRange(pos, pos); };
      el.querySelectorAll('[data-n]').forEach((b) => { b.onclick = () => pinStep(list.find((m) => m.nickname === b.dataset.n)); });
      const jb = el.querySelector('#gj'); if (jb) jb.onclick = () => joinStep();
    }
    /* Người mới chưa có tên: gửi yêu cầu cho admin. Máy nhớ biệt danh đã gửi để báo đang chờ. */
    let loaded = false;
    function joinFoot() {
      const j = ls.get(JKEY);
      if (j && list.some((m) => m.nickname.toLowerCase() === j.toLowerCase())) { ls.set(JKEY, null); return `<div class="jw" style="background:rgba(198,244,50,.08);border-color:rgba(198,244,50,.4);color:#E9FBB0">Admin đã thêm <b>${esc(j)}</b> vào CLB. Chọn tên ở trên để đặt mã và vào.</div>`; }
      if (mine && mine.status === 'pending') return `<div class="jw">Đã gửi yêu cầu cho <b>${esc(mine.nickname)}</b>, đang chờ admin duyệt. Duyệt xong, tên sẽ hiện ở trên để bạn chọn và đặt mã.</div>`;
      if (j) { ls.set(JKEY, null); return `<div class="jw">Yêu cầu cho <b>${esc(j)}</b> chưa được duyệt. Hỏi lại admin CLB, hoặc gửi yêu cầu mới.<br><button type="button" class="jl" id="gj">Gửi lại</button></div>`; }
      return `<button type="button" class="jn" id="gj">${q && !list.some((m) => m.nickname.toLowerCase().includes(q.toLowerCase())) ? `Không có "${esc(q)}"? Xin vào CLB` : 'Chưa thấy tên mình? Xin vào CLB'}</button>`;
    }
    function joinStep() {
      let gender = '';
      el.innerHTML = `<div class="w">${head}<h1 style="font-size:28px">Xin vào CLB</h1>
        <p>Admin CLB sẽ duyệt và xếp bậc cho bạn. Duyệt xong, bạn quay lại đây chọn tên và đặt mã.</p>
        <label class="f" for="jn1">Biệt danh (tên hiện trên bảng)<input class="in" id="jn1" maxlength="20" autocomplete="off" value="${esc(q)}" placeholder="Minh"></label>
        <label class="f" for="jn2">Họ tên đầy đủ<input class="in" id="jn2" maxlength="60" autocomplete="name" placeholder="Lê Văn Minh"></label>
        <div class="f" style="margin-top:14px;font-size:13px;font-weight:600;color:#C3BDEB" id="jgl">Giới tính</div>
        <div class="sg" role="group" aria-labelledby="jgl"><button type="button" data-g="Nam" aria-pressed="false">Nam</button><button type="button" data-g="Nữ" aria-pressed="false">Nữ</button></div>
        <div class="er" id="je"></div>
        <button class="go" id="jg" type="button">Gửi admin</button>
        <button class="bk" id="jb" type="button">‹ Quay lại danh sách</button></div>`;
      const n1 = el.querySelector('#jn1'), n2 = el.querySelector('#jn2'), er = el.querySelector('#je'), go = el.querySelector('#jg');
      (n1.value ? n2 : n1).focus();
      [n1, n2].forEach((x) => { x.oninput = () => { er.textContent = ''; }; });
      el.querySelectorAll('[data-g]').forEach((b) => { b.onclick = () => { gender = b.dataset.g; er.textContent = ''; el.querySelectorAll('[data-g]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); }; });
      el.querySelector('#jb').onclick = () => names();
      go.onclick = async () => {
        const nick = n1.value.trim().replace(/\s+/g, ' '), full = n2.value.trim().replace(/\s+/g, ' ');
        if (!nick) { er.textContent = 'Nhập biệt danh'; return n1.focus(); }
        if (/[~|,;<>"'`\\]/.test(nick)) { er.textContent = 'Biệt danh không dùng các ký tự ~ | , ; < > " \' ` \\'; return n1.focus(); }
        if (list.some((m) => m.nickname.toLowerCase() === nick.toLowerCase())) { er.textContent = 'Biệt danh này đã có trong CLB. Nếu là bạn thì quay lại chọn tên đó'; return n1.focus(); }
        if (full.length < 4) { er.textContent = 'Nhập họ tên đầy đủ'; return n2.focus(); }
        if (!gender) { er.textContent = 'Chọn giới tính'; return; }
        go.disabled = true; go.textContent = 'Đang gửi…';
        try {
          const r = await root.PB.post({ action: 'join_request', nickname: nick, full_name: full, gender, device: devId(), token: '' });
          ls.set(JKEY, r.nickname || nick); mine = { nickname: r.nickname || nick, status: 'pending' }; q = '';
          el.innerHTML = `<div class="w ct">${head}<div class="ok" aria-hidden="true"><svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5L20 7"/></svg></div>
            <div class="who">Đã gửi cho admin</div><p style="margin-top:8px">Admin CLB duyệt xong, quay lại trang này chọn tên <b style="color:#fff">${esc(r.nickname || nick)}</b> và đặt mã riêng.</p>
            <button class="go" id="jd" type="button" style="margin-top:22px">Về danh sách</button></div>`;
          el.querySelector('#jd').onclick = () => loadList();
        } catch (e) { er.textContent = String(e.message || e); go.disabled = false; go.textContent = 'Gửi admin'; }
      };
    }
    function pinStep(m) {
      const first = !m.has_pin;
      el.innerHTML = `<div class="w">${head}<div class="who">${esc(m.nickname)}</div>
        <p>${first ? 'Lần đầu vào: đặt mã riêng 4–6 số. Đừng dùng mã ATM hay mật khẩu khác. Quên mã thì nhờ admin đặt lại.' : 'Nhập mã riêng của bạn. Quên mã thì nhờ admin CLB đặt lại, rồi vào đây đặt mã mới.'}</p>
        <input class="pin" id="gp1" type="password" inputmode="numeric" autocomplete="${first ? 'new-password' : 'current-password'}" maxlength="6" aria-label="${first ? 'Mã mới' : 'Mã'}" placeholder="••••">
        ${first ? '<input class="pin" id="gp2" type="password" inputmode="numeric" autocomplete="new-password" maxlength="6" aria-label="Nhập lại mã" placeholder="nhập lại">' : ''}
        <div class="er" id="ge"></div>
        <button class="go" id="gg" type="button">${first ? 'Đặt mã và vào' : 'Vào'}</button>
        <button class="bk" id="gb" type="button">‹ Không phải tôi, chọn tên khác</button></div>`;
      const p1 = el.querySelector('#gp1'), p2 = el.querySelector('#gp2'), er = el.querySelector('#ge'), go = el.querySelector('#gg');
      p1.focus();
      [p1, p2].forEach((x) => x && (x.oninput = () => { x.value = x.value.replace(/\D/g, ''); er.textContent = ''; }));
      el.querySelector('#gb').onclick = () => names();
      const run = async () => {
        const a = p1.value;
        if (!/^\d{4,6}$/.test(a)) { er.textContent = 'Mã phải gồm 4 đến 6 chữ số'; return; }
        if (first && a !== p2.value) { er.textContent = 'Hai lần nhập không khớp'; return; }
        go.disabled = true; go.textContent = 'Đang kiểm tra…';
        try { saveSession(await root.PB.post({ action: first ? 'set_pin' : 'login', nickname: m.nickname, pin: a, token: '' })); finish(); }
        catch (e) { er.textContent = String(e.message || e); go.disabled = false; go.textContent = first ? 'Đặt mã và vào' : 'Vào'; if (/đã có mã/.test(er.textContent)) m.has_pin = true; }
      };
      go.onclick = run;
      el.querySelectorAll('.pin').forEach((x) => { x.onkeydown = (e) => { if (e.key === 'Enter') run(); }; });
    }
    function loadList() {
      names('Đang tải danh sách…');
      root.PB.post({ action: 'members_public', token: '', device: ls.get(DEV) || '' })
        .then((r) => { list = r.members || []; mine = r.mine || null; loaded = true; names(list.length ? '' : 'Chưa có thành viên nào.'); })
        .catch((e) => { loaded = false; names('Chưa tải được danh sách: ' + (e.message || e) + '. Kiểm tra mạng rồi tải lại trang.'); });
    }
    loadList();
  }

  /* ---------- ảnh đại diện: lưu trên máy theo phiên bản, chỉ tải lại khi có ảnh mới ---------- */
  const PKEY = 'pb_photos';
  function photoCache() { try { return JSON.parse(ls.get(PKEY)) || {}; } catch (e) { return {}; } }
  function photoOf(nick, url) {
    url = String(url || '');
    if (/^p:/.test(url)) { const c = photoCache()[nick]; return c && c.v === url ? c.data : ''; }
    return /^https:\/\//.test(url) ? url : '';
  }
  async function fetchPhotos() {
    const s = session();
    const r = await fetch(API + '?action=photos&token=' + encodeURIComponent(s ? s.token : '') + '&t=' + Date.now(), { cache: 'no-store' });
    const j = await r.json(); if (!j.ok) throw new Error(j.error || 'Không tải được ảnh');
    return j.photos || {};
  }
  async function syncPhotos(raw) {
    const c = photoCache(), want = {};
    (raw.members || []).forEach((m) => { const u = String(m.photo_url || ''); if (/^p:/.test(u)) want[String(m.nickname).trim()] = u; });
    const stale = Object.keys(want).some((n) => !c[n] || c[n].v !== want[n]);
    if (!stale && Object.keys(c).every((n) => want[n])) return;
    let got = {};
    if (stale) { try { got = await root.PB.fetchPhotos(); } catch (e) { return; } }
    const out = {};
    Object.keys(want).forEach((n) => { const g = got[n] && got[n].v === want[n] ? got[n] : c[n] && c[n].v === want[n] ? c[n] : null; if (g) out[n] = g; });
    try { ls.set(PKEY, JSON.stringify(out)); } catch (e) {}
  }

  /* ---------- tải / gửi ---------- */
  let inflight = null, lastRaw = null;
  async function fetchAll() {
    const s = session();
    const r = await fetch(API + '?action=all&token=' + encodeURIComponent(s ? s.token : '') + '&t=' + Date.now(), { cache: 'no-store' });
    const j = await r.json();
    if (!j.ok) { const e = new Error(String(j.error || 'Không đọc được dữ liệu').replace(/^AUTH:\s*/, '')); e.auth = /^AUTH/.test(j.error || ''); throw e; }
    return j;
  }
  /* onData(model, {stale}) gọi tối đa 2 lần: bản lưu trên máy (nếu có), rồi bản mới. Chưa đăng nhập thì hiện màn chọn tên trước. */
  function load(onData, onError) {
    if (!session()) { ls.set(CACHE, null); gate(() => load(onData, onError)); return Promise.resolve(); }
    let cached = null;
    try { cached = JSON.parse(ls.get(CACHE)); } catch (e) {}
    if (cached && cached.ok) { try { const m = build(cached); try { navMode(m); } catch (e) {} onData(m, { stale: true }); } catch (e) { console.error(e); } }
    inflight = inflight || Promise.resolve().then(() => root.PB.fetchAll()).then(async (j) => { await syncPhotos(j); ls.set(CACHE, JSON.stringify(j)); lastRaw = j; return j; }).finally(() => { inflight = null; });
    return inflight.then((j) => {
      /* bản mới giống hệt bản đã hiện thì thôi, khỏi vẽ lại (tránh danh sách nháy lại lần 2) */
      const same = (x) => { const o = Object.assign({}, x); delete o.generated_at; return JSON.stringify(o); };
      if (cached && cached.ok && same(cached) === same(j)) return;
      /* có thay đổi thì vẽ lại tại chỗ, không chạy lại hiệu ứng xuất hiện */
      if (cached && cached.ok) document.documentElement.classList.add('pbNoAnim');
      const m = build(j); try { navMode(m); } catch (e) {} onData(m, { stale: false });
    })
      .catch((e) => {
        if (e && e.auth) { ls.set(SKEY, null); ls.set(CACHE, null); gate(() => load(onData, onError)); return; }
        if (onError) onError(e, !!cached);
      });
  }
  async function post(body) {
    body = Object.assign({}, body);
    if (body.token === undefined) { const s = session(); if (s) body.token = s.token; }
    if (!body.token) delete body.token;
    const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!j.ok) {
      const auth = /^AUTH/.test(j.error || '');
      if (auth) { ls.set(SKEY, null); gate(() => location.reload()); }
      const e = new Error(String(j.error || 'Lỗi không rõ').replace(/^AUTH:\s*/, '')); e.auth = auth; throw e;
    }
    return j;
  }

  const me = () => { const s = session(); return s ? s.nick : ''; };
  const setMe = () => {};

  /* ---------- thanh trên cùng: chữ thương hiệu sát trái, người đang đăng nhập ở góc phải ---------- */
  const escH = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function initials(n) { const w = String(n || '').trim().split(/\s+/); return (w.length > 1 ? w[0][0] + w[w.length - 1][0] : String(n || '?').slice(0, 2)).toUpperCase(); }
  function userMenu() { if (session()) openProfile(); }
  /* Trang "Thông tin của tôi": ảnh đại diện, đổi biệt danh, đổi mã, nhận quyền admin, đăng xuất.
     Tên đầy đủ, giới tính, bậc chỉ xem (admin sửa). */
  function cropToDataURL(file) {
    return new Promise((ok, bad) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        const S = 192, c = document.createElement('canvas'); c.width = c.height = S;
        const k = Math.min(img.naturalWidth, img.naturalHeight), x = (img.naturalWidth - k) / 2, y = (img.naturalHeight - k) / 2;
        const g = c.getContext('2d'); g.fillStyle = '#1B1446'; g.fillRect(0, 0, S, S); g.drawImage(img, x, y, k, k, 0, 0, S, S);
        URL.revokeObjectURL(url);
        let q = 0.82, d = c.toDataURL('image/jpeg', q);
        while (d.length > 44000 && q > 0.3) { q -= 0.12; d = c.toDataURL('image/jpeg', q); }
        d.length > 44000 ? bad(new Error('Ảnh quá lớn, chọn ảnh khác')) : ok(d);
      };
      img.onerror = () => { URL.revokeObjectURL(url); bad(new Error('Không đọc được ảnh này, chọn ảnh khác')); };
      img.src = url;
    });
  }
  function openProfile() {
    const s = session(); if (!s || document.getElementById('pbProf')) return;
    let raw = lastRaw; if (!raw) { try { raw = JSON.parse(ls.get(CACHE)); } catch (e) {} }
    const mem = ((raw && raw.members) || []).find((m) => String(m.nickname).trim() === s.nick) || {};
    const photo = photoOf(s.nick, mem.photo_url);
    const el = document.createElement('div'); el.id = 'pbProf'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Thông tin của tôi');
    const row = (k, v, extra) => `<div class="pp-pr"><span class="pp-k">${k}</span><span class="pp-v">${v}</span>${extra || ''}</div>`;
    const chip = (t, on) => `<span class="pp-ch${on ? ' pp-on' : ''}">${t}</span>`;
    el.innerHTML = `<div class="pp-w">
      <div class="pp-top"><h2>Thông tin của tôi</h2><button type="button" class="pp-x" id="ppX" aria-label="Đóng">✕</button></div>
      <div class="pp-hero">
        <button type="button" class="pp-av" id="ppAv" aria-label="${photo ? 'Đổi hoặc xoá ảnh đại diện' : 'Thêm ảnh đại diện'}">${photo ? `<img src="${escH(photo)}" alt="">` : `<span>${escH(initials(s.nick))}</span>`}<span class="pp-cam" aria-hidden="true"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 7h1a2 2 0 0 0 2-2a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1a2 2 0 0 0 2 2h1a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2"/><circle cx="12" cy="13" r="3"/></svg></span></button>
        <input type="file" accept="image/*" id="ppF" hidden>
        <div class="pp-nm">${escH(s.nick)}</div>
        ${mem.full_name ? `<div class="pp-fn">${escH(mem.full_name)}</div>` : ''}
        <div class="pp-chips">${chip('Bậc ' + escH(mem.tier || '—'))}${mem.gender ? chip(escH(mem.gender)) : ''}${s.admin ? chip('Admin CLB', true) : ''}</div>
        <div class="pp-er" id="ppAE"></div>
        <div class="pp-avm" id="ppAvm" hidden><button type="button" class="pp-b2" id="ppPick">Chọn ảnh mới</button><button type="button" class="pp-b3" id="ppDel">Xoá ảnh</button></div>
      </div>
      <div class="pp-sec">
        <button type="button" class="pp-pr pp-act" id="ppNe"><span class="pp-k">Biệt danh</span><span class="pp-v">${escH(s.nick)}</span><span class="pp-cv" aria-hidden="true">›</span></button>
        <div class="pp-box" id="ppNbox" hidden><input class="pp-in" id="ppN" maxlength="20" value="${escH(s.nick)}" aria-label="Biệt danh mới" autocomplete="off">
          <div class="pp-hint">Tối đa 20 ký tự, không trùng người khác. Lịch sử trận và điểm của bạn đi theo biệt danh mới.</div>
          <div class="pp-er" id="ppNE"></div><button type="button" class="pp-go" id="ppNs">Lưu biệt danh</button></div>
        <button type="button" class="pp-pr pp-act" id="ppPe"><span class="pp-k">Mã đăng nhập</span><span class="pp-v">Đổi mã</span><span class="pp-cv" aria-hidden="true">›</span></button>
        <div class="pp-box" id="ppPbox" hidden>
          <input class="pp-in pp-pin" id="ppP0" type="password" inputmode="numeric" maxlength="6" placeholder="Mã đang dùng" autocomplete="current-password" aria-label="Mã đang dùng">
          <input class="pp-in pp-pin" id="ppP1" type="password" inputmode="numeric" maxlength="6" placeholder="Mã mới 4–6 số" autocomplete="new-password" aria-label="Mã mới">
          <input class="pp-in pp-pin" id="ppP2" type="password" inputmode="numeric" maxlength="6" placeholder="Nhập lại mã mới" autocomplete="new-password" aria-label="Nhập lại mã mới">
          <div class="pp-er" id="ppPE"></div><button type="button" class="pp-go" id="ppPs">Đổi mã</button></div>
        ${s.admin ? `<div class="pp-pr"><span class="pp-k">Giao diện</span><span class="pp-seg" role="group" aria-label="Chọn giao diện"><button type="button" id="ppVa" class="${memberView() ? '' : 'on'}">Admin</button><button type="button" id="ppVm" class="${memberView() ? 'on' : ''}">Thành viên</button></span></div>` : ''}
        ${s.admin ? '' : `<button type="button" class="pp-pr pp-act" id="ppAe"><span class="pp-k">Quyền admin</span><span class="pp-v">Nhập mã quản trị</span><span class="pp-cv" aria-hidden="true">›</span></button>
        <div class="pp-box" id="ppAbox" hidden><input class="pp-in pp-pin" id="ppA" type="password" inputmode="numeric" placeholder="Mã quản trị" autocomplete="off" aria-label="Mã quản trị">
          <div class="pp-er" id="ppAdE"></div><button type="button" class="pp-go" id="ppAs">Nhận quyền admin</button></div>`}
      </div>
      <div class="pp-hint pp-c">Tên đầy đủ, giới tính và bậc do admin CLB sửa.</div>
      <button type="button" class="pp-out" id="ppOut">Đăng xuất trên máy này</button>
    </div>`;
    document.body.appendChild(el); document.body.style.overflow = 'hidden';
    const $p = (q) => el.querySelector(q);
    const close = () => { el.remove(); document.body.style.overflow = ''; };
    $p('#ppX').onclick = close;
    el.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    const toggle = (btn, box, focus) => { $p(btn).onclick = () => { const b = $p(box); b.hidden = !b.hidden; if (!b.hidden && focus) $p(focus).focus(); }; };
    toggle('#ppNe', '#ppNbox', '#ppN'); toggle('#ppPe', '#ppPbox', '#ppP0'); if ($p('#ppAe')) toggle('#ppAe', '#ppAbox', '#ppA');
    el.querySelectorAll('.pp-pr.pp-act').forEach((b) => { const o = b.onclick; b.onclick = () => { o(); b.classList.toggle('pp-open'); }; });
    const busy = (b, t) => { b.disabled = !!t; if (t) { b.dataset.t = b.dataset.t || b.textContent; b.textContent = t; } else if (b.dataset.t) b.textContent = b.dataset.t; };
    const done = () => { ls.set(CACHE, null); location.reload(); };
    $p('#ppF').onchange = async (e) => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      const er = $p('#ppAE'); er.textContent = 'Đang xử lý ảnh…'; er.className = 'pp-er pp-ok';
      try { const d = await cropToDataURL(f); er.textContent = 'Đang tải ảnh lên…'; await root.PB.post({ action: 'set_photo', data: d }); ls.set(PKEY, null); done(); }
      catch (x) { er.className = 'pp-er'; er.textContent = String(x.message || x); }
    };
    $p('#ppAv').onclick = () => { if (!photo) return $p('#ppF').click(); const m = $p('#ppAvm'); m.hidden = !m.hidden; };
    $p('#ppPick').onclick = () => $p('#ppF').click();
    if ($p('#ppDel')) $p('#ppDel').onclick = async () => {
      if (!await ask({ t: 'Xoá ảnh đại diện?', ok: 'Xoá ảnh', danger: true, icon: 'trash' })) return;
      try { await root.PB.post({ action: 'set_photo', data: '' }); ls.set(PKEY, null); done(); } catch (x) { $p('#ppAE').textContent = String(x.message || x); }
    };
    $p('#ppNs').onclick = async () => {
      const b = $p('#ppNs'), er = $p('#ppNE'), v = $p('#ppN').value.trim().replace(/\s+/g, ' ');
      if (!v) { er.textContent = 'Biệt danh không được để trống'; return; }
      if (v === s.nick) { $p('#ppNbox').hidden = true; return; }
      if (!await ask({ t: 'Đổi biệt danh?', d: `${s.nick} → ${v}`, ok: 'Đổi biệt danh', icon: 'edit' })) return;
      busy(b, 'Đang đổi…'); er.textContent = '';
      try { const r = await root.PB.post({ action: 'rename_me', new_nickname: v }); saveSession(r); done(); }
      catch (x) { er.textContent = String(x.message || x); busy(b); }
    };
    [['#ppVa', false], ['#ppVm', true]].forEach(([q, on]) => { const b = $p(q); if (b) b.onclick = () => { if (memberView() === on) return; setMemberView(on); location.reload(); }; });
    ['#ppP0', '#ppP1', '#ppP2', '#ppA'].forEach((q) => { const i = $p(q); if (i) i.oninput = () => { i.value = i.value.replace(/\D/g, ''); }; });
    $p('#ppPs').onclick = async () => {
      const b = $p('#ppPs'), er = $p('#ppPE'), o = $p('#ppP0').value, n1 = $p('#ppP1').value, n2 = $p('#ppP2').value;
      if (!o) { er.textContent = 'Nhập mã đang dùng'; return; }
      if (!/^\d{4,6}$/.test(n1)) { er.textContent = 'Mã mới phải gồm 4 đến 6 chữ số'; return; }
      if (n1 !== n2) { er.textContent = 'Hai lần nhập mã mới không khớp'; return; }
      busy(b, 'Đang đổi…'); er.textContent = '';
      try { saveSession(await root.PB.post({ action: 'change_pin', old_pin: o, new_pin: n1 })); er.className = 'pp-er pp-ok'; er.textContent = 'Đã đổi mã. Lần sau đăng nhập bằng mã mới.'; ['#ppP0', '#ppP1', '#ppP2'].forEach((q) => { $p(q).value = ''; }); busy(b); }
      catch (x) { er.className = 'pp-er'; er.textContent = String(x.message || x); busy(b); }
    };
    if ($p('#ppAs')) $p('#ppAs').onclick = async () => {
      const b = $p('#ppAs'), er = $p('#ppAdE'), v = $p('#ppA').value.trim();
      if (!v) return;
      busy(b, 'Đang kiểm tra…'); er.textContent = '';
      try { await root.PB.post({ action: 'claim_admin', admin_pin: v }); setAdmin(true); done(); }
      catch (x) { er.textContent = String(x.message || x); busy(b); }
    };
    $p('#ppOut').onclick = async () => { if (await ask({ t: 'Đăng xuất?', d: 'Lần sau phải chọn tên và nhập mã lại.', ok: 'Đăng xuất', danger: true, icon: 'out' })) logout(); };
  }
  /* Hộp xác nhận của app, thay confirm() của trình duyệt.
     PB.ask({ t: tiêu đề, d: mô tả, ok: chữ nút đồng ý, no: chữ nút huỷ, danger: true nếu không hoàn tác được, icon }) → Promise<boolean>. */
  const ASK_IC = {
    trash: '<path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>',
    out: '<path d="M14 8V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2v-2M9 12h12l-3-3M18 15l3-3"/>',
    userx: '<circle cx="9" cy="7" r="4"/><path d="M3 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2M17 9l4 4M21 9l-4 4"/>',
    user: '<circle cx="9" cy="7" r="4"/><path d="M3 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2M16 11l2 2l4-4"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="M10.85 12.15L19 4M18 5l2 2M15 8l2 2"/>',
    shield: '<path d="M12 3a12 12 0 0 0 8.5 3A12 12 0 0 1 12 21A12 12 0 0 1 3.5 6A12 12 0 0 0 12 3"/>',
    swap: '<path d="M4 7h14l-3-3M20 17H6l3 3"/>',
    check: '<path d="M5 12l5 5L20 7"/>',
    edit: '<path d="M4 20h4L18.5 9.5a2.8 2.8 0 0 0-4-4L4 16v4M13.5 6.5l4 4"/>',
    alert: '<path d="M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0"/>'
  };
  function ask(o) {
    if (typeof o === 'string') o = { t: o };
    if (typeof document === 'undefined') return Promise.resolve(false);
    return new Promise((res) => {
      const prev = document.activeElement, el = document.createElement('div');
      const ic = ASK_IC[o.icon] || ASK_IC[o.danger ? 'alert' : 'check'];
      el.className = 'pbAsk' + (o.danger ? ' pbAskD' : '');
      el.innerHTML = `<div class="pbAskC" role="alertdialog" aria-modal="true" aria-labelledby="pbAskT"${o.d ? ' aria-describedby="pbAskD"' : ''}>
        <div class="pbAskI" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ic}</svg></div>
        <div class="pbAskT" id="pbAskT">${escH(o.t || 'Xác nhận?')}</div>
        ${o.d ? `<div class="pbAskX" id="pbAskD">${escH(o.d)}</div>` : ''}
        <div class="pbAskB"><button type="button" class="pbAskN">${escH(o.no || 'Huỷ')}</button><button type="button" class="pbAskY">${escH(o.ok || 'Đồng ý')}</button></div>
      </div>`;
      let over = false;
      const end = (v) => {
        if (over) return; over = true;
        document.removeEventListener('keydown', key, true);
        el.classList.add('pbAskOut'); setTimeout(() => el.remove(), 140);
        try { if (prev && prev.focus) prev.focus(); } catch (e) {}
        res(v);
      };
      const key = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(false); }
        else if (e.key === 'Tab') { const b = [...el.querySelectorAll('button')], i = b.indexOf(document.activeElement); e.preventDefault(); b[(i + (e.shiftKey ? b.length - 1 : 1)) % b.length].focus(); }
      };
      el.addEventListener('click', (e) => { if (e.target === el) end(false); });
      el.querySelector('.pbAskN').onclick = () => end(false);
      el.querySelector('.pbAskY').onclick = () => end(true);
      document.addEventListener('keydown', key, true);
      document.body.appendChild(el);
      el.querySelector(o.danger ? '.pbAskN' : '.pbAskY').focus();
    });
  }
  /* Người xin vào CLB (chỉ admin): 1 dòng cam dưới thanh trên cùng ở mọi trang, bấm vào mở popup để duyệt.
     Danh sách tải 1 lần mỗi trang; duyệt xong phát sự kiện "pb:members" để trang tải lại dữ liệu. */
  let joinReq = null, joinList = null, privList = null;
  const joinTier = {};
  function joinFetch() {
    if (!joinReq) joinReq = root.PB.post({ action: 'members_private' }).then((r) => { joinList = r.requests || []; privList = r.members || []; return joinList; }).catch((e) => { joinReq = null; throw e; });
    return joinReq;
  }
  function joinBar() {
    let bar = document.getElementById('pbJbar');
    if (!adminView()) { if (bar) bar.remove(); return; }
    if (joinList === null) { if (!joinReq) joinFetch().then(() => decorate()).catch(() => {}); return; }
    const n = joinList.length, k = String(n);
    if (!n) { if (bar) bar.remove(); return; }
    if (bar && bar.dataset.k === k && bar === document.body.firstElementChild) return;
    if (bar) bar.remove();
    bar = document.createElement('button'); bar.type = 'button'; bar.id = 'pbJbar'; bar.dataset.k = k;
    bar.innerHTML = `<span class="pbJbi"><i aria-hidden="true"></i><span>${n} người xin vào CLB đang chờ duyệt</span><b>Duyệt ›</b></span>`;
    bar.onclick = openJoin;
    document.body.prepend(bar);
  }
  /* Thông tin riêng của thành viên (đã có mã chưa, có phải admin) cho admin; dùng chung lần tải với danh sách xin vào. */
  function privMembers() { return joinFetch().then(() => privList || []); }
  function privReset() { joinReq = null; joinList = null; privList = null; }
  function joinNote(t) {
    let n = document.getElementById('pbNote');
    if (!n) { n = document.createElement('div'); n.id = 'pbNote'; n.setAttribute('role', 'status'); document.body.appendChild(n); }
    n.textContent = t; n.classList.add('on'); clearTimeout(joinNote.t); joinNote.t = setTimeout(() => n.classList.remove('on'), 2200);
  }
  function openJoin() {
    if (document.getElementById('pbJpop') || !joinList) return;
    const prev = document.activeElement, el = document.createElement('div');
    el.id = 'pbJpop'; el.className = 'pbAsk';
    el.innerHTML = `<div class="pbAskC pbJc" role="dialog" aria-modal="true" aria-labelledby="pbJt"><div class="pbJct"><b id="pbJt">Người xin vào CLB</b><button type="button" class="pbJx" aria-label="Đóng">✕</button></div><div class="pbJl"></div></div>`;
    document.body.appendChild(el); document.body.style.overflow = 'hidden';
    const close = () => { document.removeEventListener('keydown', key); el.remove(); document.body.style.overflow = ''; try { if (prev && prev.focus) prev.focus(); } catch (e) {} };
    const key = (e) => { if (e.key === 'Escape' && !document.querySelector('.pbAsk:not(#pbJpop)')) close(); };
    document.addEventListener('keydown', key);
    el.addEventListener('click', (e) => { if (e.target === el) close(); });
    el.querySelector('.pbJx').onclick = close;
    const box = el.querySelector('.pbJl');
    const draw = () => {
      const list = joinList || [];
      if (!list.length) { close(); return; }
      box.innerHTML = list.map((r) => { const t = joinTier[r.request_id] || 'E', at = String(r.created_at || ''); return `<div class="pbJr"><div class="pbJn">${escH(r.nickname)}</div><div class="pbJs">${escH(r.full_name)} · ${escH(r.gender)}${at ? ' · gửi ' + escH(at.slice(11, 16) + ' ' + at.slice(8, 10) + '/' + at.slice(5, 7)) : ''}</div>
        <div class="pbJk">Bậc khởi đầu</div><span class="pbJt" role="group" aria-label="Bậc cho ${escH(r.nickname)}">${['A', 'B', 'C', 'D', 'E'].map((x) => `<button type="button" data-jt="${escH(r.request_id)}|${x}" class="${t === x ? 'on' : ''}" aria-pressed="${t === x}">${x}</button>`).join('')}</span>
        <div class="pbJa"><button type="button" class="pbJno" data-jn="${escH(r.request_id)}">Bỏ</button><button type="button" class="pbJyes" data-jy="${escH(r.request_id)}">Thêm · bậc ${t}</button></div></div>`; }).join('');
      box.querySelectorAll('[data-jt]').forEach((b) => { b.onclick = () => { const [id, t] = b.dataset.jt.split('|'); joinTier[id] = t; draw(); }; });
      const decide = async (id, approve) => {
        const r = (joinList || []).find((x) => x.request_id === id); if (!r) return;
        const tier = joinTier[id] || 'E';
        if (!approve && !await ask({ t: `Bỏ yêu cầu của ${r.nickname}?`, d: `${r.full_name} sẽ không được thêm vào CLB. Người đó có thể gửi lại.`, ok: 'Bỏ yêu cầu', danger: true, icon: 'userx' })) return;
        box.querySelectorAll(`[data-jy="${id}"],[data-jn="${id}"]`).forEach((b) => { b.disabled = true; });
        try {
          await root.PB.post({ action: 'join_decide', request_id: id, approve, tier });
          joinList = joinList.filter((x) => x.request_id !== id); joinReq = Promise.resolve(joinList); delete joinTier[id];
          joinNote(approve ? `Đã thêm ${r.nickname} · bậc ${tier}` : `Đã bỏ yêu cầu của ${r.nickname}`);
          if (approve) { ls.set(CACHE, null); try { root.dispatchEvent(new CustomEvent('pb:members', { detail: r.nickname })); } catch (e) {} }
          decorate(); draw();
        } catch (e) { joinNote('Chưa lưu được: ' + (e.message || e)); joinReq = null; joinList = null; close(); decorate(); }
      };
      box.querySelectorAll('[data-jy]').forEach((b) => { b.onclick = () => decide(b.dataset.jy, true); });
      box.querySelectorAll('[data-jn]').forEach((b) => { b.onclick = () => decide(b.dataset.jn, false); });
    };
    draw();
    const f = box.querySelector('button'); if (f) f.focus();
  }
  function myPhoto(nick) { let raw = lastRaw; if (!raw) { try { raw = JSON.parse(ls.get(CACHE)); } catch (e) {} } const m = ((raw && raw.members) || []).find((x) => String(x.nickname).trim() === nick); return m ? photoOf(nick, m.photo_url) : ''; }
  function decorate() {
    const s = session();
    if (s && document.body) joinBar();
    document.querySelectorAll('header, .brand').forEach((h) => {
      if (!h.querySelector('img[src*="logo"]')) return;
      h.classList.add('pbTop');
      const ph = s ? myPhoto(s.nick) : '';
      const want = s ? s.nick + '|' + (s.admin ? (memberView() ? 2 : 1) : 0) + '|' + ph.length : '';
      let u = h.querySelector('.pbU');
      if (u && u.dataset.k === want) return;
      if (u) u.remove();
      if (!s) return;
      u = document.createElement('button'); u.type = 'button'; u.className = 'pbU'; u.dataset.k = want;
      u.setAttribute('aria-label', 'Tài khoản: ' + s.nick);
      u.innerHTML = `<span class="pbUa">${ph ? `<img src="${escH(ph)}" alt="">` : escH(initials(s.nick))}</span><span class="pbUn">${escH(s.nick)}${s.admin ? (memberView() ? '<small class="pbMv">Xem như thành viên</small>' : '<small>Admin</small>') : ''}</span>`;
      u.onclick = (e) => { e.stopPropagation(); userMenu(); };
      h.appendChild(u);
    });
  }
  if (typeof document !== 'undefined') {
    const st = document.createElement('style'); st.id = 'pbTopCss';
    st.textContent = `.pbTop{display:flex!important;align-items:center!important;justify-content:flex-start!important;gap:8px!important}
.pbTop>img{flex:none;height:16px!important;width:auto}
.brand.pbTop{padding:18px 16px 2px!important}
.pbTop{padding-bottom:14px!important}
.pbTop .club,.brand.pbTop>span{flex:0 1 auto!important;text-align:left!important;margin:0!important}
.pbU{margin-left:auto;display:flex;align-items:center;gap:8px;border:0;background:none;padding:0;color:inherit;font:inherit;cursor:pointer;min-height:40px}
.pbTop .pbU .pbUn{display:flex;flex-direction:column;align-items:flex-start;font-size:14px!important;font-weight:700;letter-spacing:0!important;color:#fff!important;line-height:1.15;max-width:140px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pbTop .pbU .pbUn small{font-size:10px;font-weight:700;letter-spacing:.06em;color:#C6F432}
.pbTop .pbU .pbUa{width:40px;height:40px;border-radius:50%;display:grid;place-items:center;background:#C6F432;color:#1B1446!important;letter-spacing:0!important;font-size:14px!important;font-weight:800;flex:none}
.pbTop .pbU .pbUa img{width:100%;height:100%;border-radius:50%;object-fit:cover}
#pbProf{position:fixed;inset:0;z-index:90;overflow:auto;background:radial-gradient(120% 80% at 50% 0%,#43309A 0%,#261A6E 45%,#150F3C 100%);color:#fff;font-family:'Be Vietnam Pro',system-ui,sans-serif}
#pbProf .pp-w{max-width:440px;margin:0 auto;padding:18px 16px 40px}
#pbProf .pp-top{display:flex;align-items:center;justify-content:space-between}#pbProf h2{margin:0;font-size:22px;font-weight:800}
#pbProf .pp-x{width:44px;height:44px;border-radius:50%;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06);color:#fff;font-size:18px}
#pbProf .pp-hero{display:flex;flex-direction:column;align-items:center;margin-top:14px}
#pbProf .pp-av{position:relative;width:96px;height:96px;border-radius:50%;border:0;padding:0;background:#C6F432;color:#1B1446;display:grid;place-items:center;font:800 32px 'Be Vietnam Pro',system-ui,sans-serif;cursor:pointer}
#pbProf .pp-av img{width:100%;height:100%;border-radius:50%;object-fit:cover}
#pbProf .pp-cam{position:absolute;right:0;bottom:0;width:30px;height:30px;border-radius:50%;background:#fff;color:#1B1446;display:grid;place-items:center;border:3px solid #2A1F72}
#pbProf .pp-nm{margin-top:12px;font-size:24px;font-weight:800;line-height:1.2}
#pbProf .pp-fn{margin-top:2px;font-size:13px;color:#C3BDEB}
#pbProf .pp-chips{display:flex;gap:6px;flex-wrap:wrap;justify-content:center;margin-top:10px}
#pbProf .pp-ch{font-size:12px;font-weight:700;padding:4px 10px;border-radius:12px;background:rgba(255,255,255,.1);color:#E6E2FF}
#pbProf .pp-ch.pp-on{background:rgba(198,244,50,.16);color:#C6F432}
#pbProf .pp-avm{display:flex;gap:8px;margin-top:10px}
#pbProf .pp-b2,#pbProf .pp-b3{min-height:40px;padding:0 16px;border-radius:20px;font:700 13px 'Be Vietnam Pro',system-ui,sans-serif;cursor:pointer}
#pbProf .pp-b2{background:#C6F432;color:#1B1446;border:0}#pbProf .pp-b3{background:transparent;color:#fff;border:1px solid rgba(255,255,255,.22)}
#pbProf .pp-pr .pp-cv{color:#C3BDEB;font-size:20px;line-height:1;margin-left:8px;transition:transform .15s}#pbProf .pp-pr.pp-open .pp-cv{transform:rotate(90deg)}
#pbProf .pp-seg{margin-left:auto;display:flex;gap:4px;padding:3px;border-radius:12px;background:rgba(255,255,255,.08)}#pbProf .pp-seg button{border:0;border-radius:9px;padding:7px 12px;background:transparent;color:#C3BDEB;font:inherit;font-size:13px;font-weight:700}#pbProf .pp-seg button.on{background:#C6F432;color:#1B1446}.pbU small.pbMv{color:#FFB347!important}
#pbProf .pp-pr.pp-act .pp-v{font-size:14px}#pbProf .pp-box{padding:2px 0 6px}
#pbProf .pp-hint.pp-c{text-align:center;margin-top:12px}
#pbProf .pp-sec{margin-top:14px;padding:6px 14px;border-radius:16px;background:rgba(15,10,45,.55);border:1px solid rgba(255,255,255,.1)}
#pbProf .pp-pr{display:flex;align-items:center;gap:10px;min-height:48px;border-bottom:1px solid rgba(255,255,255,.08);width:100%;background:none;border-left:0;border-right:0;border-top:0;color:#fff;font:inherit;padding:0;text-align:left}
#pbProf .pp-sec>.pp-pr:last-of-type,#pbProf .pp-sec>.pp-box:last-child{border-bottom:0}#pbProf .pp-pr .pp-k{flex:1;color:#C3BDEB;font-size:13px}#pbProf .pp-pr .pp-v{font-size:15px;font-weight:700}
#pbProf .pp-pr.pp-act{cursor:pointer}#pbProf .pp-ad{color:#C6F432}
#pbProf .pp-hint{font-size:12px;color:#C3BDEB;margin:6px 0 8px;line-height:1.45}
#pbProf .pp-in{width:100%;height:48px;margin-top:8px;border-radius:12px;border:1.5px solid rgba(255,255,255,.18);background:rgba(255,255,255,.08);color:#fff;padding:0 14px;font:600 16px 'Be Vietnam Pro',system-ui,sans-serif}
#pbProf .pp-in.pp-pin{text-align:center;letter-spacing:.25em}
#pbProf .pp-in.pp-pin::placeholder{letter-spacing:normal;font-size:14px}
#pbProf .pp-go{width:100%;min-height:48px;margin:8px 0 10px;border-radius:14px;border:0;background:#C6F432;color:#1B1446;font:800 15px 'Be Vietnam Pro',system-ui,sans-serif}#pbProf .pp-go:disabled{opacity:.5}
#pbProf .pp-er{min-height:18px;margin-top:6px;color:#FF7A7A;font-size:13px;font-weight:600;text-align:center}#pbProf .pp-er.pp-ok{color:#7CE3A1}
#pbProf .pp-out{width:100%;min-height:48px;margin-top:18px;border-radius:14px;border:1px solid rgba(255,90,90,.5);background:transparent;color:#FF8A8A;font:700 15px 'Be Vietnam Pro',system-ui,sans-serif}
#pbProf [hidden]{display:none!important}
#pbJbar{display:block;width:100%;min-height:36px;margin:0;padding:8px 12px;border:0;border-radius:0;background:#EF4F24;color:#fff;font:700 13px 'Be Vietnam Pro',system-ui,sans-serif;cursor:pointer;position:relative;z-index:6}
#pbJbar .pbJbi{display:flex;align-items:center;justify-content:center;gap:8px;max-width:440px;margin:0 auto}
#pbJbar .pbJbi>span{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#pbJbar b{flex:none;font-weight:800;text-decoration:underline;text-underline-offset:3px}
#pbJbar i{flex:none;width:8px;height:8px;border-radius:50%;background:#FFE27A;box-shadow:0 0 0 0 rgba(255,226,122,.7);animation:pbJp 1.6s infinite}
@keyframes pbJp{70%{box-shadow:0 0 0 7px rgba(255,226,122,0)}100%{box-shadow:0 0 0 0 rgba(255,226,122,0)}}
#pbJpop{z-index:190}.pbJc{max-width:360px!important;text-align:left!important;padding:16px 16px 6px!important;max-height:86vh;overflow:auto}
.pbJct{display:flex;align-items:center;justify-content:space-between;margin-bottom:4px}.pbJct b{font-size:18px;font-weight:800}
.pbJx{width:40px;height:40px;border-radius:50%;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06);color:#fff;font-size:16px;cursor:pointer}
.pbJr{padding:12px 0;border-top:1px solid rgba(255,255,255,.1)}.pbJr:first-child{border-top:0}
.pbJn{font-size:17px;font-weight:800}.pbJs{font-size:13px;color:#C3BDEB;margin-top:2px}.pbJk{font-size:12px;font-weight:700;color:#C3BDEB;margin-top:10px}
.pbJt{display:flex;margin-top:6px;border:1.5px solid rgba(255,255,255,.16);border-radius:12px;overflow:hidden}.pbJt button{flex:1;height:42px;border:0;background:transparent;color:#C3BDEB;font:800 15px 'Be Vietnam Pro',system-ui,sans-serif;cursor:pointer}.pbJt button.on{background:#C6F432;color:#1B1446}
.pbJa{display:grid;grid-template-columns:1fr 2fr;gap:8px;margin-top:10px}
.pbJno,.pbJyes{min-height:46px;border-radius:14px;font:800 15px 'Be Vietnam Pro',system-ui,sans-serif;cursor:pointer}.pbJno{background:transparent;color:#fff;border:1.5px solid rgba(255,255,255,.22)}.pbJyes{background:#C6F432;color:#1B1446;border:0}.pbJno:disabled,.pbJyes:disabled{opacity:.5}
#pbNote{position:fixed;left:50%;bottom:calc(96px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:210;background:#0F172A;color:#fff;padding:10px 16px;border-radius:20px;font:600 13px 'Be Vietnam Pro',system-ui,sans-serif;opacity:0;transition:opacity .2s;pointer-events:none;max-width:90vw}#pbNote.on{opacity:1}
.pbAsk{position:fixed;inset:0;z-index:200;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(10,6,32,.72);animation:pbAskF .16s ease-out;font-family:'Be Vietnam Pro',system-ui,sans-serif}
.pbAsk.pbAskOut{opacity:0;transition:opacity .14s}
.pbAskC{width:100%;max-width:320px;background:#241A5C;border:1px solid rgba(255,255,255,.14);border-radius:22px;padding:22px 18px 16px;text-align:center;color:#fff;animation:pbAskS .18s ease-out}
.pbAskI{width:52px;height:52px;margin:0 auto 12px;border-radius:50%;display:grid;place-items:center;background:rgba(198,244,50,.14);color:#C6F432}
.pbAskD .pbAskI{background:rgba(255,107,107,.16);color:#FF8A8A}
.pbAskT{font-size:18px;font-weight:800;line-height:1.3}
.pbAskX{margin-top:8px;font-size:14px;line-height:1.5;color:#C3BDEB;white-space:pre-line}
.pbAskB{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:18px}
.pbAskB button{min-height:48px;border-radius:14px;font:700 15px 'Be Vietnam Pro',system-ui,sans-serif;cursor:pointer;padding:0 10px}
.pbAskN{background:transparent;color:#fff;border:1px solid rgba(255,255,255,.22)}
.pbAskY{background:#C6F432;color:#1B1446;border:0;font-weight:800!important}
.pbAskD .pbAskY{background:#FF6B6B;color:#fff}
.pbAskB button:focus-visible{outline:2px solid #fff;outline-offset:2px}
@keyframes pbAskF{from{opacity:0}}@keyframes pbAskS{from{opacity:0;transform:scale(.94)}}`;
    st.textContent += '.pbNoAnim *{animation:none!important}';
    const put = () => { if (!document.getElementById('pbTopCss')) document.head.appendChild(st); decorate(); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', put); else put();
    let q = 0;
    new MutationObserver(() => { if (q) return; q = 1; (root.requestAnimationFrame || setTimeout)(() => { q = 0; decorate(); }); })
      .observe(document.documentElement, { childList: true, subtree: true });
  }

  root.PB = { ask, openJoin, privMembers, privReset, memberView, adminView, setMemberView, cropToDataURL, API, ls, navMode, session, logout, setAdmin, gate, decorate, openProfile, fetchPhotos, fetchAll, E, core, validScore, seasonX, pad, sidOf, dateOf, seasonOf, nextSession, build, load, post, me, setMe };
  if (typeof module !== 'undefined') module.exports = root.PB;
})(typeof window !== 'undefined' ? window : globalThis);
