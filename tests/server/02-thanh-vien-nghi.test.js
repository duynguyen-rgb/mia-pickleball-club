/* Bài thử máy chủ: cho nghỉ / cho quay lại, điểm khởi đầu người đã nghỉ. Chạy: node tests/server/02-thanh-vien-nghi.test.js */
const { post, ctx, sheets, cache, props, mkSheet, ok } = require('./harness')();
sheets.ratings=mkSheet([['session_id','nickname','phase','rating_before','rating_after','delta','games_total','wins_total','partners_total','season','season_rating','computed_at']]);
sheets.members.rows.push(['M003','Tèo','','A','','',true,'','Nam'],['M004','Bơ','','E','','',true,'','Nữ']);
const tA=post({action:'set_pin',nickname:'Tôm',pin:'1234'}); post({action:'claim_admin',token:tA.token,admin_pin:'9999'});
const tB=post({action:'set_pin',nickname:'Bơ',pin:'1234'});
ok(post({action:'upsert_member',token:tA.token,nickname:'Bơ',tier:'E',active:false,only_update:true}).ok,'admin cho Bơ nghỉ');
ok(/nghỉ CLB/.test(JSON.parse(ctx.doGet({parameter:{action:'all',token:tB.token}}).t).error||''),'Bơ đã nghỉ: phiên cũ bị chặn đọc dữ liệu');
ok(/Không có thành viên/.test(post({action:'login',nickname:'Bơ',pin:'1234'}).error||''),'Bơ đã nghỉ: không đăng nhập lại được');
// trận ghi thử có Bơ (bậc E) — kiểm tra điểm khởi đầu dùng 700
sheets.matches.rows=[sheets.matches.rows[0]]; sheets.sessions=mkSheet([['session_id','date','start_time','end_time','phase','courts','status','closed_at','note'],['2026-12-18','','','','trial','','open','','']]);
for(let k=0;k<3;k++) sheets.matches.rows.push(['t'+k,'2026-12-18','','','Tôm','Kem','Tèo','Bơ',11,7,'played','x','','OK','']);
const pv=post({action:'close_trial',token:tA.token,dry_run:true});
const bo=(pv.players||[]).find(p=>p.nickname==='Bơ');
ok(bo && bo.prior===700,'điểm khởi đầu của người đã nghỉ lấy đúng bậc E = 700: '+(bo&&bo.prior));
ok(post({action:'upsert_member',token:tA.token,nickname:'Bơ',tier:'E',active:true,only_update:true}).ok && JSON.parse(ctx.doGet({parameter:{action:'all',token:post({action:'login',nickname:'Bơ',pin:'1234'}).token}}).t).ok,'cho quay lại: đăng nhập và đọc dữ liệu lại được');
