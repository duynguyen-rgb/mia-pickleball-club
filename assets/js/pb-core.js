/* MIA Pickleball Club — pb-core: luật tính điểm, ngày, dựng mô hình dữ liệu, menu dưới, tải / gửi lên Apps Script.
 * Nạp trước pb-ui.js và pb-auth.js. Đăng nhập (session, gate) nằm ở pb-auth.js, gọi qua root.PB lúc chạy.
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
    /* Định hạng không giới hạn thời gian: chơi thật chỉ bắt đầu sau khi admin hoàn thành định hạng (và không sớm hơn official_start). */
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

    /* định hạng: đếm mọi trận hợp lệ của buổi định hạng, kể cả buổi chưa chốt */
    matches.filter((m) => m.played && sessions[m.sid].phase === 'trial').forEach((m) => {
      [m.A, m.B].forEach((t) => t.forEach((p, i) => { const s = S(p); s.trialGames++; s.trialPartners.add(t[1 - i]); }));
    });

    /* trình độ */
    const lastRow = {};
    rows.forEach((r) => { lastRow[r.name] = r; });
    const lastOfficial = officialClosed[officialClosed.length - 1] || '';
    const ratingOf = (p) => (lastRow[p] ? lastRow[p].after : P.tier[(byName[p] || {}).tier] || 1000);
    /* bậc hiển thị: sau khi có điểm (đã chốt định hạng) thì tự gắn theo điểm hiện tại, mốc là điểm giữa 2 bậc liền nhau
     * (mặc định A ≥ 1025, B ≥ 950, C ≥ 850, D ≥ 750, còn lại E). Bậc tự khai trên Sheet giữ ở tierSelf, chỉ dùng làm điểm xuất phát. */
    const tierFor = (r) => TIERS.find((t, i) => i === TIERS.length - 1 || r >= (P.tier[t] + P.tier[TIERS[i + 1]]) / 2);
    members.forEach((m) => { m.tierSelf = m.tier; if (lastRow[m.name]) m.tier = tierFor(lastRow[m.name].after); });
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

    /* định hạng */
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

  /* ---------- menu dưới: đang định hạng thì hiện "Định hạng", chốt định hạng xong mới hiện "Xếp hạng" ---------- */
  const SVG = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const NAV = {
    rank: { href: 'xephang.html', html: SVG('<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>') + '<span>Xếp hạng</span>' },
    trial: { href: 'ghithu.html', html: SVG('<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1"/><path d="M9 12.5l2 2 4-4.5"/>') + '<span>Định hạng</span>' }
  };
  /* Chỉ đổi sang "Xếp hạng" khi admin đã chốt định hạng (config trial_closed_at). Nhớ trạng thái trên máy để lần sau hiện đúng ngay. */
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

  /* ---------- ảnh đại diện: lưu trên máy theo phiên bản, chỉ tải lại khi có ảnh mới ---------- */
  const PKEY = 'pb_photos';
  function photoCache() { try { return JSON.parse(ls.get(PKEY)) || {}; } catch (e) { return {}; } }
  function photoOf(nick, url) {
    url = String(url || '');
    if (/^p:/.test(url)) { const c = photoCache()[nick]; return c && c.v === url ? c.data : ''; }
    return /^https:\/\//.test(url) ? url : '';
  }
  async function fetchPhotos() {
    const s = root.PB.session();
    const j = await getJSON('photos', s);
    if (!j.ok) throw new Error(j.error || 'Không tải được ảnh');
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
  /* Mỗi lần gọi máy chủ có hạn chờ: sóng yếu ở sân thì báo lỗi rõ thay vì quay mãi.
   * Đọc: chờ tối đa NET.readMs, hỏng mạng thì tự thử lại 1 lần.
   * Ghi: chờ tối đa NET.writeMs (máy chủ có thể xếp hàng tới 20 giây khi nhiều người cùng ghi), KHÔNG tự thử lại
   * vì hết giờ chờ chưa chắc máy chủ chưa ghi: thử lại có thể ghi 2 lần. */
  const NET = { readMs: 15000, writeMs: 30000 };   /* đổi được khi chạy bài thử */
  const READ_ACTIONS = ['members_public', 'members_private'];
  async function request(url, opts, ms, write) {
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctl && setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(url, Object.assign({}, opts, ctl ? { signal: ctl.signal } : {}));
      try { return await r.json(); } catch (e) { throw netError('Máy chủ trả lời lạ (mã ' + r.status + ')', write); }
    } catch (e) {
      if (e && e.net) throw e;
      throw netError(e && e.name === 'AbortError' ? 'Mạng chậm, quá ' + Math.round(ms / 1000) + ' giây chưa có trả lời' : 'Không kết nối được máy chủ', write);
    } finally { if (timer) clearTimeout(timer); }
  }
  function netError(msg, write) {
    const e = new Error(msg + (write ? '. Có thể máy chủ vẫn đã nhận, kiểm lại trước khi làm lại' : '. Kiểm tra mạng rồi thử lại'));
    e.net = true; return e;
  }
  async function retryOnce(fn) {
    try { return await fn(); } catch (e) { if (!e || !e.net) throw e; await new Promise((ok) => setTimeout(ok, 800)); return fn(); }
  }
  const getJSON = (action, s) => retryOnce(() => request(API + '?action=' + action + '&token=' + encodeURIComponent(s ? s.token : '') + '&t=' + Date.now(), { cache: 'no-store' }, NET.readMs, false));

  let inflight = null, lastRaw = null;
  async function fetchAll() {
    const s = root.PB.session();
    const j = await getJSON('all', s);
    if (!j.ok) { const e = new Error(String(j.error || 'Không đọc được dữ liệu').replace(/^AUTH:\s*/, '')); e.auth = /^AUTH/.test(j.error || ''); throw e; }
    return j;
  }
  /* onData(model, {stale}) gọi tối đa 2 lần: bản lưu trên máy (nếu có), rồi bản mới. Chưa đăng nhập thì hiện màn chọn tên trước. */
  function load(onData, onError) {
    if (!root.PB.session()) { ls.set(CACHE, null); root.PB.gate(() => load(onData, onError)); return Promise.resolve(); }
    let cached = null;
    try { cached = JSON.parse(ls.get(CACHE)); } catch (e) {}
    if (cached && cached.ok) { try { const m = build(cached); m.raw = cached; try { navMode(m); } catch (e) {} onData(m, { stale: true }); } catch (e) { console.error(e); } }
    inflight = inflight || Promise.resolve().then(() => root.PB.fetchAll()).then(async (j) => { await syncPhotos(j); ls.set(CACHE, JSON.stringify(j)); lastRaw = j; return j; }).finally(() => { inflight = null; });
    return inflight.then((j) => {
      /* bản mới giống hệt bản đã hiện thì thôi, khỏi vẽ lại (tránh danh sách nháy lại lần 2) */
      const same = (x) => { const o = Object.assign({}, x); delete o.generated_at; return JSON.stringify(o); };
      if (cached && cached.ok && same(cached) === same(j)) return;
      /* có thay đổi thì vẽ lại tại chỗ, không chạy lại hiệu ứng xuất hiện */
      if (cached && cached.ok) document.documentElement.classList.add('pbNoAnim');
      const m = build(j); m.raw = j; try { navMode(m); } catch (e) {} onData(m, { stale: false });
    })
      .catch((e) => {
        if (e && e.auth) { root.PB.clearSession(); ls.set(CACHE, null); root.PB.gate(() => load(onData, onError)); return; }
        if (onError) onError(e, !!cached);
      });
  }
  async function post(body) {
    body = Object.assign({}, body);
    if (body.token === undefined) { const s = root.PB.session(); if (s) body.token = s.token; }
    if (!body.token) delete body.token;
    const read = READ_ACTIONS.includes(body.action);
    const send = () => request(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) }, read ? NET.readMs : NET.writeMs, !read);
    const j = await (read ? retryOnce(send) : send());
    if (!j.ok) {
      const auth = /^AUTH/.test(j.error || '');
      if (auth) { root.PB.clearSession(); root.PB.gate(() => location.reload()); }
      const e = new Error(String(j.error || 'Lỗi không rõ').replace(/^AUTH:\s*/, '')); e.auth = auth; throw e;
    }
    return j;
  }

  const me = () => { const s = root.PB.session(); return s ? s.nick : ''; };
  const setMe = () => {};

  root.PB = Object.assign(root.PB || {}, { API, CACHE, NET, ls, TIERS, E, core, validScore, seasonX, pad, sidOf, dateOf, seasonOf, nextSession, build, navMode,
    photoOf, fetchPhotos, fetchAll, load, post, me, setMe, lastRaw: () => lastRaw,
    getJSON: (action) => getJSON(action, root.PB.session()) });
  if (typeof module !== 'undefined') module.exports = root.PB;
})(typeof window !== 'undefined' ? window : globalThis);
