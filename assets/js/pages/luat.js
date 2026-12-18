/* Luật đọc số từ tab config (qua dữ liệu đã đăng nhập); chưa đăng nhập thì giữ số mặc định viết sẵn */
(function () {
  const set = (k, v) => document.querySelectorAll(`[data-v="${k}"]`).forEach((el) => { el.textContent = v; });
  const vn = (x, d) => x.toFixed(d).replace('.', ',');
  function fill(P) {
    set('tA', Math.round(P.tier.A)); set('tB', Math.round(P.tier.B)); set('tC', Math.round(P.tier.C)); set('tD', Math.round(P.tier.D)); set('tE', Math.round(P.tier.E));
    set('target', P.trialTarget); set('t12', Math.max(P.trialTarget, 24)); set('t30', Math.max(P.trialTarget, 60));
    set('share', Math.round(P.trialShare * 100)); set('minM', P.trialMinMatches); set('minP', P.trialMinPartners);
    set('nNew', P.nNew); set('kNew', P.kNew); set('kStd', P.kStd);
    const r = P.kNew / P.kStd; set('kRatio', Math.abs(r - 2) < 1e-9 ? 'gấp đôi' : `gấp ${vn(r, r % 1 ? 1 : 0)} lần`);
    set('seasonMin', P.seasonMin);
    const dmy = (sid) => sid.slice(8, 10) + '/' + sid.slice(5, 7) + '/' + sid.slice(0, 4);
    set('s1', P.startKnown ? `${dmy(P.officialStart)} – ${dmy(P.season1End)}` : `từ khi xong định hạng (sớm nhất ${dmy(P.officialStart)}) – ${dmy(P.season1End)}`); if (P.startKnown) set('startTxt', 'từ ' + dmy(P.officialStart));
    const perSeason = 13 * (P.days.length || 3) * 5;
    set('seasonNote', `Với ${P.days.length || 3} buổi mỗi tuần, ước tính mỗi buổi khoảng 5 trận mỗi người, mức này tương đương đi khoảng ${Math.round(P.seasonMin / perSeason * 100)}% số buổi.`);
    const measured = isFinite(P.C) && P.C > 0, C = measured ? P.C : 0.72;
    document.querySelectorAll('[data-ex]').forEach((el) => {
      const [a, b, sa, sb] = el.dataset.ex.split(',').map(Number);
      let d = PB.core(a, b, sa, sb, C); if (sa > sb && d < 0) d = 0; if (sb > sa && d > 0) d = 0;
      const v = Math.round(P.kStd * d * 10) / 10;
      el.textContent = (v > 0 ? '+' : v < 0 ? '−' : '') + vn(Math.abs(v), 1);
    });
    const note = document.getElementById('exNote');
    if (note) note.textContent = measured
      ? `Tính theo hệ số C = ${vn(C, 2)} đo được sau định hạng, cho người đã đủ ${P.nNew} trận (K = ${P.kStd}).`
      : `Tính tạm với hệ số C = ${vn(C, 2)} cho người đã đủ ${P.nNew} trận (K = ${P.kStd}). Hệ số C thật được đo khi hoàn thành giai đoạn định hạng.`;
  }
  if (PB.session()) PB.load((m) => fill(m.P), () => {});
})();
