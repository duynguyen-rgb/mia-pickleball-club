/* Bộ giả lập Apps Script cho bài thử máy chủ: chạy apps-script/Code.gs trong Node với Sheet, CacheService,
 * PropertiesService, Utilities giả. Mỗi lần gọi setup() là một Sheet mới tinh (thành viên Tôm, Kem; mã quản trị 9999).
 * Dùng: const { post, ctx, sheets, cache, mkSheet, ok } = require('./harness')();  */
module.exports = function setup() {
  const fs=require('fs'), vm=require('vm'), crypto=require('crypto'), path=require('path');
  function mkSheet(rows){ return { rows, getLastRow(){ let n=this.rows.length; while(n>0 && this.rows[n-1].every(c=>c===''||c===null||c===undefined)) n--; return n; },
    getRange(r,c,nr,nc){ const sh=this; nr=nr||1; nc=nc||1; return { getValues(){ const out=[]; for(let i=0;i<nr;i++){ const row=sh.rows[r-1+i]||[]; out.push(Array.from({length:nc},(_,j)=>row[c-1+j]===undefined?'':row[c-1+j])); } return out; },
      setValues(v){ v.forEach((row,i)=>{ sh.rows[r-1+i]=sh.rows[r-1+i]||[]; row.forEach((x,j)=>{ sh.rows[r-1+i][c-1+j]=typeof x==='string'&&x.startsWith("'")?x.slice(1):x; }); }); },
      setValue(x){ this.setValues([[x]]); }, clearContent(){ for(let i=0;i<nr;i++) for(let j=0;j<nc;j++) if(sh.rows[r-1+i]) sh.rows[r-1+i][c-1+j]=''; } }; },
    deleteRow(r){ this.rows.splice(r-1,1); }, appendRow(row){ this.rows.push(row.map(x=>typeof x==='string'&&x.startsWith("'")?x.slice(1):x)); }, setFrozenRows(){} }; }
  const sheets={ members: mkSheet([['member_id','nickname','full_name','tier','photo_url','joined_date','active','note','gender'],['M001','Tôm','','B','','',true,'','Nam'],['M002','Kem','','C','','',true,'','Nữ']]),
    config: mkSheet([['key','value'],['official_start','2027-01-04']]), sessions: mkSheet([['session_id']]), attendance: mkSheet([['session_id','nickname'],['2026-12-18','Tôm']]), matches: mkSheet([['match_id','session_id','round_no','court_no','a1','a2','b1','b2','score_a','score_b','status','entered_by','updated_at','check','winner'],['m1','2026-12-16','','','Tôm','Kem','Tèo','Bơ',11,7,'played','Tôm','','=F','=G']]), pool: mkSheet([['pool_id','a1','a2','b1','b2'],['p1','Kem','Tôm','A','B']]) };
  const cache={}; const props={ADMIN_PIN:'9999'};
  const ctx={ console, Date, Math, JSON,
    SpreadsheetApp:{ getActive:()=>({ getSheetByName:(n)=>sheets[n]||null, insertSheet:(n)=>(sheets[n]=mkSheet([])) }) },
    CacheService:{ getScriptCache:()=>({ get:k=>cache[k]??null, put:(k,v)=>{if(String(v).length>100000)throw new Error('quá 100KB');cache[k]=v}, remove:k=>{delete cache[k]}, getAll:ks=>Object.fromEntries(ks.filter(k=>k in cache).map(k=>[k,cache[k]])), putAll:(o)=>{for(const k in o){if(String(o[k]).length>100000)throw new Error('quá 100KB');cache[k]=o[k]}}, removeAll:ks=>ks.forEach(k=>delete cache[k]) }) },
    PropertiesService:{ getScriptProperties:()=>({ getProperty:k=>props[k]??null, setProperty:(k,v)=>{props[k]=v} }) },
    Utilities:{ getUuid:()=>crypto.randomUUID(), DigestAlgorithm:{SHA_256:'sha256'}, Charset:{UTF_8:'utf8'},
      computeDigest:(a,s)=>[...crypto.createHash('sha256').update(s,'utf8').digest()], base64Encode:(b)=>Buffer.from(b).toString('base64'),
      base64EncodeWebSafe:(b)=>Buffer.from(b).toString('base64').replace(/\+/g,'-').replace(/\//g,'_'),
      computeHmacSha256Signature:(v,k)=>[...crypto.createHmac('sha256',k).update(v).digest()], formatDate:(d,tz,f)=>{ const x=new Date(d.getTime()+7*3600e3).toISOString(); return f==='yyyy-MM-dd'?x.slice(0,10):f==='HH:mm'?x.slice(11,16):f==='yyyy-MM-dd HH:mm'?x.slice(0,10)+' '+x.slice(11,16):x.slice(0,19); } },
    ContentService:{ createTextOutput:(t)=>({t, setMimeType(){return this}}), MimeType:{JSON:1} },
    LockService:{ getScriptLock:()=>({tryLock:()=>true, releaseLock(){}}) } };
  vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(__dirname,'../../apps-script/Code.gs'),'utf8'),ctx);
  const post=(b)=>JSON.parse(ctx.doPost({postData:{contents:JSON.stringify(b)}}).t);
  const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
  return { post, ctx, sheets, cache, props, mkSheet, ok };
};
