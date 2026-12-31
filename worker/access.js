const PERMANENT=253402300799000, DEFAULT_CLUB='Kahve Zamanı', LOGIN_WINDOW=900000;
export async function digest(value){const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('')}
export function ownerIdentity(request,env){const id=request.headers.get('oai-authenticated-user-id'),email=request.headers.get('oai-authenticated-user-email');const allowed=String(env.OWNER_EMAIL??'').trim().toLowerCase();return id&&email&&allowed&&email.trim().toLowerCase()===allowed?{kind:'owner',principal:'owner:'+id}:null}
export function accessError(message,status=403){throw Object.assign(new Error(message),{status})}
export function codeRandom(n){return Array.from(crypto.getRandomValues(new Uint8Array(n)),x=>x.toString(16).padStart(2,'0')).join('')}
export async function clubName(env){if(!env.DB)return DEFAULT_CLUB;const r=await env.DB.prepare("SELECT value FROM club_settings WHERE key='name'").bind().first();return r?.value||DEFAULT_CLUB}
function phoneNumber(value){let p=String(value??'').trim().replace(/[\s().-]/g,'');if(/^0[1-9]\d{9}$/.test(p))p='+90'+p.slice(1);else if(/^[1-9]\d{9}$/.test(p))p='+90'+p;else if(/^00/.test(p))p='+'+p.slice(2);if(!/^\+[1-9]\d{7,14}$/.test(p))accessError('Telefon numaranı ülke koduyla yaz. Örn. +90 5XX XXX XX XX.',400);return p}
async function passwordHash(password,salt){const enc=new TextEncoder();const key=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveBits']);let bytes=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:enc.encode(salt),iterations:100000},key,256);return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('')}
const safeEqual=(a,b)=>{if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let n=0;for(let i=0;i<a.length;i++)n|=a.charCodeAt(i)^b.charCodeAt(i);return n===0};
function accessView(g){return {kind:'member',label:g.label}}
function memberView(g){return {status:g.member_state,label:g.label,...(g.member_state==='pending'?{confirmCode:g.member_confirm}:{})}}
async function sessionGrant(env,a){const pass=String(a.accessPass??'');if(!/^[a-f0-9]{64}$/.test(pass))return null;return env.DB.prepare('SELECT id,label,expires,revoked_at,member_state,member_confirm FROM access_grants WHERE session_hash=? AND member_phone IS NOT NULL').bind(await digest(pass)).first()}
export async function accessIdentity(request,env,a={}){
 const owner=ownerIdentity(request,env);if(owner)return owner;
 const g=await sessionGrant(env,a);if(!g||g.member_state!=='active'||g.revoked_at!==null||g.expires<=Date.now())return null;
 return {kind:'member',principal:'guest:'+g.id,label:g.label};
}
async function delegateIdentity(env,a){const pass=String(a.managementPass??'');if(!/^[a-f0-9]{64}$/.test(pass))return false;const r=await env.DB.prepare('SELECT id FROM club_delegate WHERE id=1 AND session_hash=? AND session_until>?').bind(await digest(pass),Date.now()).first();return !!r}
export async function accessAction(request,env,a,act){
 if(act==='access-status'){let owner=ownerIdentity(request,env),club=await clubName(env),management=await delegateIdentity(env,a);if(owner)return {access:{kind:'owner'},clubName:club,management:true};let g=await sessionGrant(env,a);return {clubName:club,management,access:g?.member_state==='active'&&g.revoked_at===null&&g.expires>Date.now()?accessView(g):null,membership:g?memberView(g):null}}
 if(act==='access-management-login'){
  const password=String(a.password??'');if(password.length<12||password.length>128)accessError('Yönetim şifresi yanlış veya henüz tanımlanmadı.',401);
  const g=await env.DB.prepare('SELECT salt,password_hash FROM club_delegate WHERE id=1').bind().first();if(!g)accessError('Yönetim şifresi yanlış veya henüz tanımlanmadı.',401);
  const at=Date.now(),cutoff=at-LOGIN_WINDOW;const attempt=await env.DB.prepare('UPDATE club_delegate SET attempts=CASE WHEN attempt_window<=? THEN 1 ELSE attempts+1 END,attempt_window=CASE WHEN attempt_window<=? THEN ? ELSE attempt_window END WHERE id=1 AND password_hash=? AND (attempt_window<=? OR attempts<5)').bind(cutoff,cutoff,at,g.password_hash,cutoff).run();
  if(attempt.meta.changes!==1)accessError('Çok fazla deneme. 15 dakika sonra yeniden dene.',429);
  if(!safeEqual(await passwordHash(password,g.salt),g.password_hash))accessError('Yönetim şifresi yanlış.',401);
  const pass=codeRandom(32),updated=await env.DB.prepare('UPDATE club_delegate SET session_hash=?,session_until=?,attempts=0,attempt_window=0 WHERE id=1 AND password_hash=?').bind(await digest(pass),at+8*3600000,g.password_hash).run();
  if(updated.meta.changes!==1)accessError('Yönetim şifresi değişti. Yeniden giriş yap.',401);return {managementPass:pass,management:true};
 }
 if(act==='access-management-logout'){const pass=String(a.managementPass??'');if(/^[a-f0-9]{64}$/.test(pass))await env.DB.prepare('UPDATE club_delegate SET session_hash=NULL,session_until=0 WHERE id=1 AND session_hash=?').bind(await digest(pass)).run();return {ok:true}}
 if(act==='access-register'){
  const label=String(a.label??'').trim().replace(/\s+/g,' ').slice(0,32),phone=phoneNumber(a.phone),password=String(a.password??'');
  if(label.length<3||label.split(' ').length<2)accessError('Adını ve soyadını yaz.',400);
  if(password.length<8||password.length>128)accessError('Şifren en az 8, en fazla 128 karakter olmalı.',400);
  if(a.consent!==true)accessError('Telefon numaranın üyelik doğrulaması için kullanılmasını onaylamalısın.',400);
  const existing=await env.DB.prepare('SELECT id FROM access_grants WHERE member_phone=?').bind(phone).first();if(existing)accessError('Bu numarayla kayıt alınamıyor. Daha önce başvurduysan giriş yap veya kulüp sahibiyle görüş.',409);
  const id=codeRandom(12),pass=codeRandom(32),salt=codeRandom(16),confirm=codeRandom(3).toUpperCase(),at=Date.now(),hash=await passwordHash(password,salt);
  const change=await env.DB.prepare("INSERT OR IGNORE INTO access_grants (id,label,code_hash,session_hash,issued,expires,used_at,member_phone,member_salt,member_password,member_state,member_confirm) SELECT ?,?,?,?,?,0,?,?,?,?, 'pending',? WHERE (SELECT COUNT(*) FROM access_grants WHERE member_state='pending')<100").bind(id,label,await digest('member:'+id),await digest(pass),at,at,phone,salt,hash,confirm).run();
  if(change.meta.changes!==1)accessError('Başvuru şu anda alınamadı. Daha önce başvurduysan giriş yap; değilse kulüp sahibiyle görüş.',409);
  return {accessPass:pass,access:null,membership:{status:'pending',label,confirmCode:confirm},clubName:await clubName(env)};
 }
 if(act==='access-login'){
  const phone=phoneNumber(a.phone),password=String(a.password??'');if(password.length<8||password.length>128)accessError('Telefon veya şifre hatalı.',401);
  const g=await env.DB.prepare('SELECT id,label,member_salt,member_password,member_state,member_confirm,revoked_at,expires FROM access_grants WHERE member_phone=?').bind(phone).first();
  if(!g){await passwordHash(password,'00000000000000000000000000000000');accessError('Telefon veya şifre hatalı.',401)}
  let at=Date.now(),cutoff=at-LOGIN_WINDOW;
  const attempt=await env.DB.prepare('UPDATE access_grants SET member_attempts=CASE WHEN member_window<=? THEN 1 ELSE member_attempts+1 END, member_window=CASE WHEN member_window<=? THEN ? ELSE member_window END WHERE id=? AND (member_window<=? OR member_attempts<5)').bind(cutoff,cutoff,at,g.id,cutoff).run();
  if(attempt.meta.changes!==1)accessError('Çok fazla deneme. 15 dakika sonra yeniden dene.',429);
  if(!safeEqual(await passwordHash(password,g.member_salt),g.member_password))accessError('Telefon veya şifre hatalı.',401);
  const pass=codeRandom(32);await env.DB.prepare('UPDATE access_grants SET session_hash=?,member_attempts=0,member_window=0 WHERE id=?').bind(await digest(pass),g.id).run();
  const fresh=await sessionGrant(env,{accessPass:pass});return {accessPass:pass,access:fresh.member_state==='active'&&fresh.revoked_at===null&&fresh.expires>Date.now()?accessView(fresh):null,membership:memberView(fresh),clubName:await clubName(env)};
 }
 if(act==='access-logout'){const pass=String(a.accessPass??'');if(/^[a-f0-9]{64}$/.test(pass))await env.DB.prepare('UPDATE access_grants SET session_hash=NULL WHERE session_hash=? AND member_phone IS NOT NULL').bind(await digest(pass)).run();return {ok:true}}
 if(act==='access-redeem')accessError('Erişim kodu dönemi sona erdi. Telefon numaranla üyelik başvurusu yap.',410);
 const owner=ownerIdentity(request,env),delegate=owner?false:await delegateIdentity(env,a);if(!owner&&!delegate)accessError('Yönetim yetkisi gerekli.',403);
 if(!owner&&!['admin-list','admin-approve','admin-reject','admin-revoke','admin-delete','admin-reports','admin-report-resolve'].includes(act))accessError('Bu ayarı yalnızca platform sahibi değiştirebilir.',403);
 if(act==='admin-management-set'){
  const password=String(a.password??'');if(password.length<12||password.length>128)accessError('Yönetim şifresi en az 12, en fazla 128 karakter olmalı.',400);
  const salt=codeRandom(16),hash=await passwordHash(password,salt);
  await env.DB.prepare('INSERT INTO club_delegate (id,salt,password_hash) VALUES (1,?,?) ON CONFLICT(id) DO UPDATE SET salt=excluded.salt,password_hash=excluded.password_hash,session_hash=NULL,session_until=0,attempts=0,attempt_window=0').bind(salt,hash).run();return {ok:true};
 }
 if(act==='admin-management-disable'){await env.DB.prepare('DELETE FROM club_delegate WHERE id=1').bind().run();return {ok:true}}

 if(act==='admin-reports'){
  const result=await env.DB.prepare("SELECT id,reporter_label,target,target_label,reason,details,created,status FROM club_reports ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END,created DESC LIMIT 150").bind().all();
  return {reports:result.results};
 }
 if(act==='admin-report-resolve'){
  const id=String(a.id||'');if(!/^[a-f0-9]{24}$/.test(id))accessError('Bildirim bulunamadı.',404);
  const changed=await env.DB.prepare("UPDATE club_reports SET status='resolved',resolved=? WHERE id=? AND status='pending'").bind(Date.now(),id).run();
  if(!changed.meta.changes)accessError('Bildirim zaten kapalı veya bulunamadı.',409);return {ok:true};
 }
 if(act==='admin-announcements')return {announcements:(await env.DB.prepare('SELECT id,title,body,created,pinned FROM club_announcements ORDER BY pinned DESC,created DESC LIMIT 50').bind().all()).results};
 if(act==='admin-announcement-create'){
  const title=String(a.title||'').trim(),body=String(a.body||'').trim();
  if(!title||title.length>80||!body||body.length>1000)accessError('Başlık 1–80, duyuru 1–1000 karakter olmalı.',400);
  const res=await env.DB.prepare('INSERT INTO club_announcements (id,title,body,created,pinned) SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM club_announcements)<50').bind(codeRandom(12),title,body,Date.now(),a.pinned===true?1:0).run();
  if(!res.meta.changes)accessError('50 duyuru sınırı doldu. Eski bir duyuruyu kaldır.',409);return {ok:true};
 }
 if(act==='admin-announcement-delete'){
  const r=await env.DB.prepare('DELETE FROM club_announcements WHERE id=?').bind(String(a.id||'')).run();if(!r.meta.changes)accessError('Duyuru bulunamadı.',404);return {ok:true};
 }
 if(act==='admin-list'){
  const result=await env.DB.prepare("SELECT id,label,issued,member_phone,member_state FROM access_grants WHERE member_phone IS NOT NULL ORDER BY CASE member_state WHEN 'pending' THEN 0 WHEN 'active' THEN 1 ELSE 2 END, issued DESC LIMIT 500").bind().all();
  const managementEnabled=owner?!!await env.DB.prepare('SELECT id FROM club_delegate WHERE id=1').bind().first():false;return {owner:!!owner,managementEnabled,members:result.results.map(m=>({id:m.id,label:m.label,phone:m.member_phone,status:m.member_state,issued:m.issued})),clubName:await clubName(env)};
 }
 if(act==='admin-name'){
  const value=String(a.name??'').trim().replace(/\s+/g,' ');if(value.length<2||value.length>40)accessError('Kulüp adı 2–40 karakter olmalı.',400);
  await env.DB.prepare("INSERT INTO club_settings (key,value) VALUES ('name',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(value).run();return {clubName:value};
 }
 if(act==='admin-create')accessError('Yeni üyeler telefon numarasıyla başvurur ve onaylanır.',410);
 const id=String(a.id??'');if(!/^[a-f0-9]{24}$/.test(id))accessError('Üyelik kaydı bulunamadı.',404);
 if(act==='admin-approve'){
  const verification=String(a.confirmCode??'').trim().toUpperCase();if(!/^[A-F0-9]{6}$/.test(verification))accessError('Başvuranın telefonundaki 6 karakterli teyit kodunu yaz.',400);
  const r=await env.DB.prepare("UPDATE access_grants SET member_state='active',expires=?,revoked_at=NULL,member_confirm=NULL WHERE id=? AND member_state='pending' AND member_confirm=?").bind(PERMANENT,id,verification).run();
  if(r.meta.changes!==1)accessError('Teyit kodu yanlış veya başvuru artık beklemede değil.',409);return {ok:true};
 }
 if(act==='admin-reject'||act==='admin-revoke'){
  const previous=act==='admin-reject'?'pending':'active',next=act==='admin-reject'?'rejected':'removed';
  const r=await env.DB.prepare('UPDATE access_grants SET member_state=?,expires=0,revoked_at=?,member_confirm=NULL WHERE id=? AND member_state=?').bind(next,Date.now(),id,previous).run();
  if(r.meta.changes!==1)accessError('Üye bulunamadı veya durum değişti.',409);return {ok:true};
 }
 if(act==='admin-delete'){
  const r=await env.DB.prepare("DELETE FROM access_grants WHERE id=? AND member_state IN ('rejected','removed')").bind(id).run();if(r.meta.changes!==1)accessError('Önce üyeliği kaldırmalı veya reddetmelisin.',409);await env.DB.prepare('DELETE FROM club_settings WHERE key=?').bind('avatar:guest:'+id).run();return {ok:true};
 }
 accessError('İşlem bulunamadı.',404)
}
