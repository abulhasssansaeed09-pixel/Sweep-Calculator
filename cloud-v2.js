import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.95.3';
import {mountFloatingCalculator} from './calculator.js?v=20261214-quick-bonus';
const sb=createClient('https://gkrlbwxetdmoqrxdbeok.supabase.co','sb_publishable_eVFpo2WzzfXFJhFJM8YAlQ_SVs_QUZJ');
const root=document.getElementById('cloud'), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;','\'':'&#39;'}[c]));
const money=n=>'$'+Number(n||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}),fmt=n=>Number(n||0).toLocaleString('en-US',{maximumFractionDigits:2}),date=s=>s?new Date(s).toLocaleString():'—';
const sum=(a,fn)=>a.reduce((v,x)=>v+Number(fn(x)||0),0),fld=(n,l,type='text',extra='')=>'<label class="field">'+l+'<input name="'+n+'" type="'+type+'" '+extra+' required></label>';
const selectedOptions=(a,label,fn,id)=>'<option value="">'+label+'</option>'+a.map(x=>'<option value="'+esc(x.id)+'" '+(x.id===id?'selected':'')+'>'+esc(fn(x))+'</option>').join('');
const options=(a,label,fn)=>'<option value="">'+label+'</option>'+a.map(x=>'<option value="'+esc(x.id)+'">'+esc(fn(x))+'</option>').join('');
const panel=(t,html)=>'<section class="card panel"><h2>'+t+'</h2>'+html+'</section>';
const tbl=(head,rows)=>'<div class="tablewrap"><table><thead><tr>'+head.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+(rows.length?rows.map(row=>'<tr>'+row.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join(''):'<tr><td colspan="'+head.length+'" class="empty">No records yet</td></tr>')+'</tbody></table></div>';
let user=null,workspace=null,role=null,tab='overview',channel=null,busy=false,authCooldown=0;
const floatingCalculator=mountFloatingCalculator();
let reconciliations=[],loadCorrections=[],loadAudit=[],closingAudit=[],cashoutAudit=[],walletBonusTotals=new Map();let reportSummaries={day:[],week:[],month:[]},loaderPerformance=[],backendTicker=[],extraBonusOverview={points:0,cost:0};let teamAccounts=[];let companyLogos=new Map();let players=[],games=[],providers=[],loads=[],reloads=[],closings=[],expenses=[],members=[],cashouts=[],cashoutNotifications=[],cashoutRules=[],cashoutBearer='player';let gamePortfolioStats=[],selectedGameId=null;
const manager=()=>['owner','manager'].includes(role);
const owner=()=>role==='owner';
const ownerTabs=['reloads','reports','expenses','settings','team','business-health','balance-alerts','merchant-portfolio','liabilities','activity','permissions','recovery'];
let ownerThresholds=[],rolePermissions=[],activityLog=[],myPermissions={};
const managerTabs=['backend','payments','shifts','notifications','checklist','corrections'];
let multiContext={enabled:false},businessPages=[],pageTransfers=[],pageAccessModes=[],pageAssignments=[];
let playerActivityDates=new Map(),cashoutReceipts=new Map(),playerPrivateContacts=new Map();
const DEFAULT_PLAYER_CREATION_FIELDS=Object.freeze({other_socials:true,number_or_mail:true,facebook_profile_link:true});
let playerCreationFields={...DEFAULT_PLAYER_CREATION_FIELDS};
let loaderShifts=[],operationsContext=null;
const canOpenTab=id=>(id!=='business-pages'||(owner()&&multiContext.enabled))&&(id!=='my-tickets'||role==='worker')&&(!ownerTabs.includes(id)||owner())&&(!managerTabs.includes(id)||manager());
const playerName=id=>players.find(x=>x.id===id)?.name||'Unknown';
const gameName=id=>games.find(x=>x.id===id)?.name||'Unknown';
const companyKey=name=>String(name||'').trim().toLowerCase();
const validLogo=s=>typeof s==='string'&&s.length<=100000&&/^data:image\/(webp|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(s);
const companyLogo=name=>companyLogos.get(companyKey(name));
function logoLabel(name,logo){return '<span style="display:inline-flex;align-items:center;gap:8px;vertical-align:middle">'+(validLogo(logo)?'<img src="'+esc(logo)+'" alt="" width="30" height="30" style="object-fit:contain;border-radius:6px;background:#ffffff12;flex:none" loading="lazy">':'')+esc(name)+'</span>'}
function gameLabel(id,name=gameName(id)){const g=games.find(g=>g.id===id);return logoLabel(name+(g?.deleted_at?' (Archived)':''),g?.logo_data)}
function providerLabel(id,method=true){if(!id)return '—';const p=providers.find(p=>p.id===id);return p?logoLabel(p.company+(method?' / '+paymentMethodLabel(p.method):'')+(p.deleted_at?' (Archived)':''),companyLogo(p.company)):'—'}
function companyLabel(name){return logoLabel(name,companyLogo(name))}
function logoField(label='Logo (optional)'){return '<label class="field">'+label+'<input type="file" name="brand_logo" accept="image/png,image/jpeg,image/webp" style="padding:8px"><small class="muted">PNG, JPG or WebP · up to 5 MB · optimized automatically</small><span class="logo-preview" style="display:block;margin-top:6px"></span></label>'}
async function readLogo(file){if(!file?.size)return null;if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>5*1024*1024)throw Error('Choose a PNG, JPG or WebP logo up to 5 MB.');const url=URL.createObjectURL(file);try{const img=new Image();img.src=url;await img.decode();if(!img.naturalWidth||!img.naturalHeight||img.naturalWidth*img.naturalHeight>40000000)throw Error('Logo dimensions are too large.');const canvas=document.createElement('canvas');canvas.width=128;canvas.height=128;const ctx=canvas.getContext('2d');const scale=Math.min(128/img.naturalWidth,128/img.naturalHeight);const w=Math.round(img.naturalWidth*scale),h=Math.round(img.naturalHeight*scale);ctx.drawImage(img,Math.floor((128-w)/2),Math.floor((128-h)/2),w,h);const data=canvas.toDataURL('image/webp',.88);if(!validLogo(data))throw Error('Unable to optimize the logo. Try a smaller image.');return data}catch(err){throw Error(err.message||'Unable to read logo image.')}finally{URL.revokeObjectURL(url)}}
const logoSelectListeners=new WeakSet();
function decorateLogoSelects(){root.querySelectorAll('select[name="game_id"],select[name="provider_id"]').forEach(select=>{const update=()=>{let box=select.nextElementSibling;if(!box?.hasAttribute('data-live-logo')){box=document.createElement('span');box.setAttribute('data-live-logo','');box.style.cssText='display:block;margin-top:5px';select.insertAdjacentElement('afterend',box)}const html=select.value?(select.name==='game_id'?gameLabel(select.value):providerLabel(select.value)):'';if(box.innerHTML!==html)box.innerHTML=html};if(!logoSelectListeners.has(select)){logoSelectListeners.add(select);select.addEventListener('change',update)}update()})}
const workerName=id=>loaderPerformance.find(x=>x.worker_id===id)?.login_label||teamAccounts.find(x=>x.user_id===id)?.login_id||(id||'').slice(0,8);
function message(s){const el=document.getElementById('message');if(el)el.textContent=s;else alert(s)}
// Shared confirmation is mounted outside the workspace root so live refreshes cannot remove it.
const SAVE_CONFIRMATION_TIMEOUT_MS=15000;
let saveDialog=null,saveDialogReturnFocus=null,saveDialogTimer=null,saveDialogTicker=null,saveDialogDeadline=0;
function cancelSaveDialogTimer(){if(saveDialogTimer!==null)clearTimeout(saveDialogTimer);if(saveDialogTicker!==null)clearInterval(saveDialogTicker);saveDialogTimer=null;saveDialogTicker=null;saveDialogDeadline=0}
function updateSaveDialogCountdown(){
 if(!saveDialog?.open||!saveDialogDeadline)return;
 const seconds=Math.max(0,Math.ceil((saveDialogDeadline-Date.now())/1000));
 saveDialog.querySelector('.save-auto-close').textContent=`Auto-closes in ${seconds}s`;
 if(seconds===0){cancelSaveDialogTimer();saveDialog.close()}
}
function getSaveDialog(){
 if(saveDialog)return saveDialog;
 const styles=document.createElement('style');
 styles.textContent=`
  #save-confirmation-dialog{box-sizing:border-box;width:min(430px,calc(100vw - 32px));margin:auto;border:1px solid #334155;border-radius:20px;padding:26px 24px;background:#131d30;color:#eaf2ff;text-align:center;box-shadow:0 24px 80px rgba(0,0,0,.45);max-height:calc(100vh - 32px);overflow:auto}
  #save-confirmation-dialog::backdrop{background:rgba(5,10,22,.58);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px)}
  #save-confirmation-dialog .save-check{width:66px;height:66px;display:grid;place-items:center;margin:0 auto 16px;border-radius:50%;background:#16a34a22;color:#4ade80;border:1px solid #22c55e;font:700 36px/1 system-ui}
  #save-confirmation-dialog h2{margin:0 0 10px;font-size:1.35rem;color:#f1f5f9}
  #save-confirmation-dialog p{margin:0 0 22px;line-height:1.55;color:#cbd5e1;overflow-wrap:anywhere}
  #save-confirmation-dialog button{display:block;width:100%;border:0;border-radius:10px;padding:13px 18px;font-weight:700;font-size:1rem;background:#5d75ef;color:white;cursor:pointer}
  #save-confirmation-dialog button:focus-visible{outline:2px solid #9fb4ff;outline-offset:3px}
  #save-confirmation-dialog .save-auto-close{display:block;margin-top:12px;font-size:.8rem;color:#94a3b8;font-variant-numeric:tabular-nums}
 `;
 document.head.appendChild(styles);
 saveDialog=document.createElement('dialog');
 saveDialog.id='save-confirmation-dialog';
 saveDialog.setAttribute('aria-labelledby','save-confirmation-title');
 saveDialog.setAttribute('aria-describedby','save-confirmation-detail');
 saveDialog.innerHTML='<div class="save-check" aria-hidden="true">✓</div><h2 id="save-confirmation-title"></h2><p id="save-confirmation-detail"></p><button type="button" autofocus>OK</button><small class="save-auto-close">Auto-closes in 15s</small>';
 saveDialog.querySelector('button').addEventListener('click',()=>{cancelSaveDialogTimer();saveDialog.close()});
 saveDialog.addEventListener('close',()=>{if(saveDialog.open)return;cancelSaveDialogTimer();const previous=saveDialogReturnFocus;saveDialogReturnFocus=null;if(previous?.isConnected&&previous!==document.body&&typeof previous.focus==='function')previous.focus();else root.querySelector('button[data-tab].active, form input, form select, form button')?.focus()});
 document.body.appendChild(saveDialog);
 document.addEventListener('visibilitychange',updateSaveDialogCountdown);
 window.addEventListener('focus',updateSaveDialogCountdown);
 return saveDialog;
}
function showSaveConfirmation(title,detail){
 const text=String(detail||title),messageEl=document.getElementById('message');if(messageEl)messageEl.textContent=text;
 const dialog=getSaveDialog();dialog.querySelector('#save-confirmation-title').textContent=String(title);dialog.querySelector('#save-confirmation-detail').textContent=text;
 if(!dialog.open){saveDialogReturnFocus=document.activeElement;dialog.showModal()}
 dialog.querySelector('button').focus();
 cancelSaveDialogTimer();
 saveDialogDeadline=Date.now()+SAVE_CONFIRMATION_TIMEOUT_MS;
 updateSaveDialogCountdown();
 saveDialogTicker=setInterval(updateSaveDialogCountdown,200);
 saveDialogTimer=setTimeout(updateSaveDialogCountdown,SAVE_CONFIRMATION_TIMEOUT_MS);
}
async function completeSave(title,detail,update=refresh){
 let refreshFailed=false;
 try{if(update&&(await update())===false)refreshFailed=true}catch(err){refreshFailed=true;console.warn('Saved successfully; dashboard refresh failed',err)}
 let description=typeof detail==='function'?detail():detail;
 if(refreshFailed){requestLiveRefresh()}if(refreshFailed)description=(description||'Your data was saved.')+' The dashboard could not sync immediately. It will retry automatically.';
 showSaveConfirmation(title,description);
}

const teamEmail=async login=>{const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(login.trim().toLowerCase()));return 'team-'+Array.from(new Uint8Array(hash)).map(x=>x.toString(16).padStart(2,'0')).join('')+'@login.invalid'};
function authPage(){root.innerHTML=panel('Sign in or create owner account','<p class="muted">Owner: email and password. Team: username or email-style ID and password. Use test data during beta.</p><form id="auth" class="stack">'+fld('email','Email or username','text')+fld('password','Password','password','minlength="8"')+'<div class="actions"><button name="action" value="signin" class="primary">Sign in</button><button name="action" value="signup" class="ghost">Sign up</button></div><p id="message" class="muted"></p></form>')}
function setupPage(){root.innerHTML=panel('Create your private workspace','<p class="muted">Business owners only. Manager and Loader accounts are created manually by the Owner.</p><form id="workspace" class="stack">'+fld('name','Business name')+'<button class="primary">Create workspace</button></form><button data-action="signout" class="ghost">Sign out</button><p id="message"></p>')}
async function boot(){floatingCalculator.setScope(null);playerCreationFields={...DEFAULT_PLAYER_CREATION_FIELDS};playerPrivateContacts.clear();root.querySelectorAll('[data-player-contact-id]').forEach(el=>el.remove());root.querySelectorAll('[data-private-player-entry] input').forEach(el=>{if(el.type==='radio')el.checked=el.value==='';else el.value=''});const epoch=++sessionEpoch;lastLiveRevision=null;lastLiveSync=0;lastUpdatedAt=null;liveSyncFailure=false;updateDashboardSyncIndicator();const {data:{user:u},error}=await sb.auth.getUser();if(epoch!==sessionEpoch)return;if(error||!u){user=null;workspace=null;role=null;if(channel){const oldChannel=channel;channel=null;await sb.removeChannel(oldChannel)}if(epoch===sessionEpoch)authPage();return}user=u;const r=await sb.from('memberships').select('workspace_id,user_id,role,workspaces(id,name,closing_time,closing_timezone)').eq('user_id',u.id).limit(1).maybeSingle();if(epoch!==sessionEpoch)return;if(r.error){root.textContent=r.error.message;return}if(!r.data){workspace=null;role=null;setupPage();return}if(r.data.user_id!==u.id){await sb.auth.signOut();user=null;workspace=null;role=null;authPage();message('Account role mismatch. Please contact the Owner.');return}role=r.data.role;workspace=r.data.workspaces;await refresh();if(epoch===sessionEpoch)subscribe()}

async function fetchWorkspaceRows(name,order,wid=workspace.id){
 const table=name==='cashouts'?'cashouts_visible':['games','providers','loads','load_correction_audit','cashout_audit'].includes(name)?name+'_role_view':name;
 const full=['player_private_contacts','cashout_receipts','player_activity_dates','business_page_transfers','players','loads','cashouts','expenses','load_correction_requests','loader_shifts','closings','payment_reconciliations','load_correction_audit','cashout_audit','workspace_activity_log'].includes(name);
 if(!full)return sb.from(table).select('*').eq('workspace_id',wid).order(order,{ascending:false}).limit(1000);
 let records=[],start=0;
 while(true){
  const r=await sb.from(table).select(name==='expenses'?EXPENSE_FIELDS:name==='cashout_receipts'?'id,workspace_id,original_filename,file_type,file_size,created_at':'*').eq('workspace_id',wid).order(order,{ascending:false}).order('id',{ascending:false}).range(start,start+999);
  if(r.error)return r;
  const part=r.data||[];records.push(...part);
  if(part.length<1000)break;
  start+=1000;
 }
 return {data:records,error:null};
}

let refreshInFlight=null,sessionEpoch=0,mutationEpoch=0,lastLiveRevision=null,lastLiveSync=0,lastUpdatedAt=null,liveSyncFailure=false;
// Header-only connection status. A successful full snapshot, not a heartbeat,
// advances lastUpdatedAt. No timer below invokes render() or fetches dashboard data.
function dashboardSyncStatus({hidden=false,online=true,syncing=false,failed=false,updatedAt=null}){
 if(hidden)return {kind:'paused',label:'Paused / Offline',reason:'Tab hidden — sync resumes when visible'};
 if(!online)return {kind:'paused',label:'Paused / Offline',reason:'Network offline'};
 if(syncing)return {kind:'syncing',label:'Syncing',reason:'Checking for dashboard updates'};
 if(failed)return {kind:'paused',label:'Paused / Offline',reason:'Sync failed — retrying automatically'};
 if(updatedAt===null)return {kind:'syncing',label:'Syncing',reason:'Waiting for first successful sync'};
 return {kind:'live',label:'Live',reason:'Dashboard sync healthy (Realtime or polling)'};
}
function dashboardUpdatedLabel(updatedAt,now=Date.now()){
 if(updatedAt===null)return 'Not updated yet';
 const s=Math.max(0,Math.floor((now-updatedAt)/1000));
 if(s<5)return 'Updated just now';
 if(s<60)return 'Updated '+s+'s ago';
 if(s<3600)return 'Updated '+Math.floor(s/60)+'m ago';
 if(s<86400)return 'Updated '+Math.floor(s/3600)+'h ago';
 return 'Updated '+Math.floor(s/86400)+'d ago';
}
function currentDashboardSyncStatus(){
 return dashboardSyncStatus({hidden:document.hidden,online:navigator.onLine!==false,syncing:!!refreshInFlight||revisionCheckBusy,failed:liveSyncFailure,updatedAt:lastUpdatedAt});
}
function dashboardSyncMarkup(){
 if(!manager())return '';
 const s=currentDashboardSyncStatus();
 return '<div class="dashboard-sync" id="dashboard-sync"><span id="dashboard-sync-badge" class="dashboard-sync-badge" data-state="'+s.kind+'" role="status" aria-live="polite" title="'+esc(s.reason)+'"><span class="dashboard-sync-dot" aria-hidden="true"></span><span id="dashboard-sync-label">'+esc(s.label)+'</span></span><span id="dashboard-sync-time" class="dashboard-sync-time" title="'+esc(lastUpdatedAt===null?'No successful dashboard sync yet':new Date(lastUpdatedAt).toLocaleString())+'">'+esc(dashboardUpdatedLabel(lastUpdatedAt))+'</span><span id="dashboard-sync-note" class="dashboard-sync-note">'+esc(s.kind==='paused'?(document.hidden?'Tab hidden':navigator.onLine===false?'Network offline':'Sync failed · retrying'):'')+'</span></div>';
}
function updateDashboardSyncIndicator(){
 if(!manager()||!workspace)return;
 const badge=document.getElementById('dashboard-sync-badge'),label=document.getElementById('dashboard-sync-label'),time=document.getElementById('dashboard-sync-time'),note=document.getElementById('dashboard-sync-note');
 if(!badge||!label||!time||!note)return;
 const s=currentDashboardSyncStatus(),age=dashboardUpdatedLabel(lastUpdatedAt);
 const reason=s.kind==='paused'?(document.hidden?'Tab hidden':navigator.onLine===false?'Network offline':'Sync failed · retrying'):'';
 if(badge.dataset.state!==s.kind)badge.dataset.state=s.kind;
 if(label.textContent!==s.label)label.textContent=s.label;
 if(badge.title!==s.reason)badge.title=s.reason;
 if(time.textContent!==age)time.textContent=age;
 const exact=lastUpdatedAt===null?'No successful dashboard sync yet':new Date(lastUpdatedAt).toLocaleString();
 if(time.title!==exact)time.title=exact;
 if(note.textContent!==reason)note.textContent=reason;
}
function refreshError(title,detail,automatic){
 const msg=title+': '+detail;liveSyncFailure=true;updateDashboardSyncIndicator();
 if(root.querySelector('.cloud-content')){if(!automatic||!manager())message(msg);return false}
 if(!automatic)root.innerHTML=panel(title,esc(detail));return false;
}
async function refresh({automatic=false,preserve=false}={}){
 if(!workspace||!user)return false;
 if(automatic&&(busy||document.hidden||navigator.onLine===false)){queuedRefresh=true;updateDashboardSyncIndicator();return false}
 if(refreshInFlight){
  if(automatic){queuedRefresh=true;return false}
  try{await refreshInFlight}catch{}
  return refresh({automatic,preserve});
 }
 const task=refreshSnapshot({automatic,preserve});refreshInFlight=task;updateDashboardSyncIndicator();
 try{return await task}finally{if(refreshInFlight===task)refreshInFlight=null;updateDashboardSyncIndicator();if(queuedRefresh)requestLiveRefresh()}
}
async function refreshSnapshot({automatic,preserve}){
 const wid=workspace.id,uid=user.id,scopeRole=role,epoch=sessionEpoch,mutation=mutationEpoch;
 const current=()=>workspace?.id===wid&&user?.id===uid&&role===scopeRole&&sessionEpoch===epoch;
 const rpc=(name,args={})=>sb.rpc(name,{p_workspace:wid,...args});
 const specs=[['player_creation_settings','updated_at'],['player_private_contacts','created_at'],['cashout_receipts','created_at'],['player_activity_dates','joined_date'],['business_pages','created_at'],['business_page_transfers','created_at'],['business_page_access_modes','worker_id'],['business_page_assignments','page_id'],['backend_alert_thresholds','updated_at'],['workspace_role_permissions','updated_at'],['workspace_activity_log','created_at'],['loader_shifts','started_at'],['cashout_audit','created_at'],['closing_audit','created_at'],['load_correction_requests','created_at'],['load_correction_audit','created_at'],['payment_reconciliations','created_at'],['team_accounts','created_at'],['platform_cashout_rules','workspace_id'],['cashout_notifications','created_at'],['cashouts','created_at'],['players','created_at'],['games','created_at'],['providers','created_at'],['provider_company_logos','company_key'],['loads','created_at'],['reloads','created_at'],['closings','created_at'],['expenses','created_at'],['memberships','created_at']];
const selected=specs.filter(([name])=>(name!=='platform_cashout_rules'||role==='owner')&&(name!=='team_accounts'||role==='owner')&&(!['player_private_contacts','reloads','expenses','backend_alert_thresholds','workspace_role_permissions','workspace_activity_log','business_page_transfers','business_page_access_modes','business_page_assignments'].includes(name)||owner())&&(manager()||!['cashout_receipts','loader_shifts','reloads','closings','expenses','memberships','cashout_notifications','platform_cashout_rules','payment_reconciliations','load_correction_audit','closing_audit','cashout_audit'].includes(name)));
 try{
  // Read a revision before the snapshot. Any later commit is detected on the next check.
  const marker=await rpc('workspace_live_revision');
  if(!current())return false;
  if(marker.error)return refreshError('Live revision error',marker.error.message,automatic);
  const requests=[
   Promise.all(selected.map(([name,order])=>fetchWorkspaceRows(name,order,wid))),
   sb.rpc('workspace_multipage_context',{w:wid}),rpc('workspace_my_permissions'),
   rpc('workspace_player_wallet_totals'),rpc('workspace_cashout_fee_bearer'),
   sb.from('memberships').select('workspace_id,user_id,role,workspaces(id,name,closing_time,closing_timezone)').eq('workspace_id',wid).eq('user_id',uid).maybeSingle(),
   manager()?Promise.all([rpc('workspace_loader_performance'),rpc('backend_live_ticker'),rpc('workspace_operations_context')]):Promise.resolve([]),
   owner()?Promise.all([rpc('workspace_report_summary_v2',{p_bucket:'day'}),rpc('workspace_report_summary_v2',{p_bucket:'week'}),rpc('workspace_report_summary_v2',{p_bucket:'month'}),rpc('workspace_extra_bonus_overview'),rpc('workspace_game_portfolio')]):Promise.resolve([])
  ];
  const [responses,multiResult,permissionResult,walletTotalsResponse,policy,membershipResult,ops,reports]=await Promise.all(requests);
  if(!current())return false;
  const failure=[...responses,multiResult,permissionResult,walletTotalsResponse,policy,membershipResult,...ops,...reports].find(x=>x.error);
  if(failure)return refreshError('Dashboard sync failed',failure.error.message,automatic);
  // Do not commit a background snapshot during a local mutation. A fresh sync follows.
  if(mutation!==mutationEpoch||(automatic&&(busy||document.hidden))){queuedRefresh=true;return false}
  if(!membershipResult.data||membershipResult.data.role!==scopeRole){setTimeout(boot,0);return false}
  if(membershipResult.data.workspaces?.id===wid)workspace=membershipResult.data.workspaces;
  const map=Object.fromEntries(selected.map(([name],i)=>[name,responses[i].data||[]]));
  businessPages=map.business_pages||[];pageTransfers=map.business_page_transfers||[];pageAccessModes=map.business_page_access_modes||[];pageAssignments=map.business_page_assignments||[];ownerThresholds=map.backend_alert_thresholds||[];rolePermissions=map.workspace_role_permissions||[];activityLog=map.workspace_activity_log||[];loaderShifts=map.loader_shifts||[];cashoutReceipts=new Map((map.cashout_receipts||[]).map(x=>[x.id,x]));cashoutAudit=map.cashout_audit||[];closingAudit=map.closing_audit||[];loadCorrections=map.load_correction_requests||[];loadAudit=map.load_correction_audit||[];reconciliations=map.payment_reconciliations||[];teamAccounts=map.team_accounts||[];players=map.players||[];playerCreationFields=normalizePlayerCreationFields(map.player_creation_settings?.[0]);playerPrivateContacts=new Map(owner()?(map.player_private_contacts||[]).map(x=>[x.id,x]):[]);playerActivityDates=new Map((map.player_activity_dates||[]).map(x=>[x.id,x]));games=map.games||[];providers=map.providers||[];companyLogos=new Map((map.provider_company_logos||[]).map(p=>[p.company_key,p.logo_data]));loads=map.loads||[];reloads=map.reloads||[];closings=map.closings||[];expenses=map.expenses||[];members=map.memberships||[];cashouts=map.cashouts||[];cashoutNotifications=map.cashout_notifications||[];cashoutRules=map.platform_cashout_rules||[];
  multiContext=multiResult.data||{enabled:false};myPermissions=permissionResult.data||{};
  walletBonusTotals=new Map((walletTotalsResponse.data||[]).map(x=>[x.player_id,Number(x.extra_bonus_points||0)]));cashoutBearer=policy.data||'player';
  loaderPerformance=ops[0]?.data||[];backendTicker=ops[1]?.data||[];operationsContext=ops[2]?.data||null;
  reportSummaries={day:reports[0]?.data||[],week:reports[1]?.data||[],month:reports[2]?.data||[]};
  const bonusRow=reports[3]?.data?.[0]||{};extraBonusOverview={points:Number(bonusRow.total_extra_bonus_points||0),cost:Number(bonusRow.total_extra_bonus_cost||0)};
  gamePortfolioStats=reports[4]?.data||[];if(!owner())selectedGameId=null;
  render({live:automatic||preserve});lastLiveRevision=marker.data;lastLiveSync=Date.now();lastUpdatedAt=lastLiveSync;liveSyncFailure=false;updateDashboardSyncIndicator();return true;
 }catch(err){if(current())return refreshError('Dashboard sync failed',err.message||String(err),automatic);return false}
}

const navigation=[['overview','Overview'],['players','Player Wallet'],['load','New Load'],['cashout','Cash Outs'],['my-tickets','My Ticket History'],['shifts','Loader Shifts'],['notifications','Notifications'],['checklist','Closing Checklist'],['corrections','Correction Monitoring'],['backend','Backend Closing'],['payments','Payment Closing'],['reloads','Backend Reloads'],['reports','Reports'],['business-pages','My Business Pages'],['business-health','Business Health'],['balance-alerts','Balance Alerts'],['merchant-portfolio','Merchant Portfolio'],['expenses','Other Expenses'],['liabilities','Outstanding Expenses'],['activity','Activity Log'],['permissions','Permissions'],['recovery','Backup & Recovery'],['settings','Settings'],['team','Team']];
function render({live=false}={}){syncMultiScope();floatingCalculator.setScope(workspace.id+':'+user.id+':'+role);if(!canOpenTab(tab)){tab='overview';live=false}
const visible=navigation.filter(([id])=>canOpenTab(id)&&!(role==='manager'&&['load','cashout'].includes(id)));
const nav='<nav class="cloud-nav">'+visible.map(([id,label])=>'<button type="button" data-tab="'+id+'" class="'+(tab===id?'active':'')+'">'+label+'</button>').join('')+'</nav>';
const pages={overview:overviewPage,players:playersPage,load:loadPage,cashout:cashoutPage,'my-tickets':myTicketHistoryPage,shifts:loaderShiftsPage,notifications:operationsNotificationsPage,checklist:dailyClosingChecklistPage,corrections:correctionMonitoringPage,backend:backendPage,payments:paymentsPage,reloads:reloadsPage,reports:reportsPage,'business-pages':businessPagesPage,'business-health':businessHealthPage,'balance-alerts':balanceAlertsPage,'merchant-portfolio':merchantPortfolioPage,liabilities:liabilitiesPage,activity:masterActivityPage,permissions:ownerPermissionsPage,recovery:backupRecoveryPage,expenses:expensesPage,settings:settingsPage,team:teamPage};
const markup='<div class="row"><div><b>'+esc(workspace.name)+'</b> <span class="pill">'+esc(role)+'</span></div><div class="actions dashboard-top-actions">'+dashboardSyncMarkup()+floatingCalculator.triggerMarkup()+'<button data-action="refresh" class="ghost">Refresh</button><button data-action="signout" class="ghost">Sign out</button></div></div>'+nav+'<div class="cloud-content">'+pages[tab]()+(owner()&&['backend','payments'].includes(tab)?expensePeriodPanel():'')+'</div><p class="muted" id="message" style="margin:16px 0">Cloud data · '+(manager()?'Owner/Manager view':'Worker view')+' · Test transactions only</p>';if(live&&root.querySelector('.cloud-content'))patchLiveDashboard(markup);else root.innerHTML=markup;floatingCalculator.afterRender();decorateLogoSelects();updateCorrectionCountdowns();applyPermissionControls()}
// Incremental DOM reconciliation: match business records by stable IDs, not row position.
const LIVE_ID_FIELDS=['player_id','load_id','cashout_id','closing_id','reconciliation_id','expense_id','request_id','correction_id','shift_id','worker_id','user_id','member_id','team_id','target_user_id','game_id','provider_id','page_id','role','company','methods','decision'];
function liveFormIdentity(f){
 const parts=[];
 for(const k of LIVE_ID_FIELDS){
  if(f.id==='expense'&&k==='expense_id'&&f.querySelector('input[name="editing"]')?.value!=='yes')continue;
  const el=f.querySelector('input[type="hidden"][name="'+k+'"]');if(el)parts.push(k+'='+el.value);
 }
 return 'form:'+f.id+':'+parts.join('|');
}
function liveRecordIdentity(el){
 const markers=['data-player-contact-id','data-cashout-receipt-id','data-expense-audit','data-archive-id','data-my-ticket','data-loader-portfolio','data-page-profile','data-game-portfolio'];
 for(const attr of markers){const n=el.querySelector('['+attr+']');if(n)return attr+':'+n.getAttribute(attr)}
 for(const k of LIVE_ID_FIELDS){const n=el.querySelector('input[type="hidden"][name="'+k+'"]');if(n&&n.value)return k+':'+n.value}
 return '';
}
function liveNodeKey(n){
 if(n.nodeType!==1)return '';
 const tag=n.tagName;
 if(n.hasAttribute('data-live-key'))return tag+':'+n.getAttribute('data-live-key');
 if(tag==='FORM')return liveFormIdentity(n);
 if(n.id)return tag+':id:'+n.id;
 if(n.hasAttribute('data-live-logo'))return 'decoration:logo';
 if(n.hasAttribute('data-cashout-receipt-id'))return 'receipt:'+n.getAttribute('data-cashout-receipt-id');
 if(n.hasAttribute('data-receipt-view'))return 'receipt:view';
 if(tag==='TR'){const id=liveRecordIdentity(n);return id?'row:'+id:''}
 if(tag==='DETAILS'){const f=n.querySelector('form');const id=f?liveFormIdentity(f):liveRecordIdentity(n);return 'details:'+(id||n.querySelector('summary')?.textContent||'')}
 if(tag==='SECTION'){const heading=n.querySelector(':scope > h2');if(heading)return 'panel:'+heading.textContent.replace(/\s*[·—]\s*\d+\s*$/,'').trim()}
 if(tag==='INPUT'||tag==='SELECT'||tag==='TEXTAREA'){
  const attrs=[...n.attributes].filter(x=>x.name.startsWith('data-')&&x.name.endsWith('filter'));
  if(attrs.length)return tag+':'+attrs.map(x=>x.name+'='+x.value).join('|');
  if(n.name)return tag+':name:'+n.name+(n.type==='checkbox'||n.type==='radio'?':'+n.value:'');
 }
 return '';
}
function liveNodeType(n){return n.nodeType===1?'element:'+n.tagName:'node:'+n.nodeType}
function protectedLiveForm(form){
 return dirtyForms.has(form)||form.contains(document.activeElement)||[...form.querySelectorAll('input[type="file"]')].some(x=>x.files?.length);
}
function syncDraftResourceChoices(oldForm,newForm){
 syncPlayerContactDraft(oldForm,newForm);
 // Preserve all other inputs and file attachments. Only invalidate a selection that no longer exists.
 for(const name of ['game_id','provider_id','page_id','player_id']){
  const current=oldForm.querySelector('select[name="'+name+'"]'),source=newForm.querySelector('select[name="'+name+'"]');
  if(!current||!source)continue;
  let next=source;
  if(name==='player_id'&&multiContext.enabled&&['load','cashout'].includes(oldForm.id)){
   next=document.createElement('select');const page=oldForm.querySelector('select[name="page_id"]')?.value;
   next.innerHTML=options(players.filter(p=>page&&p.page_id===page),'Choose player',p=>p.name);
  }
  const value=current.value,available=[...next.options].some(o=>o.value===value),sig=s=>JSON.stringify([...s.options].map(o=>[o.value,o.textContent,o.disabled]));
  if(sig(current)!==sig(next)){
   current.innerHTML=next.innerHTML;current.value=available?value:'';
   if(value&&!available){
    dirtyForms.add(oldForm);message('A selected backend, processor, Page or player is no longer available. Choose an available option; your other inputs are preserved.');
    if(oldForm.id==='cashout'&&name==='provider_id')scheduleCashoutQuote(oldForm);
   }
  }
 }
}
function patchLiveAttributes(oldNode,newNode){
 const keep=new Set();
 if(oldNode.tagName==='DETAILS'||oldNode.tagName==='DIALOG')keep.add('open');
 if(oldNode===document.activeElement&&['INPUT','TEXTAREA','SELECT'].includes(oldNode.tagName)){keep.add('value');keep.add('checked')}
 for(const attr of [...oldNode.attributes])if(!keep.has(attr.name)&&!newNode.hasAttribute(attr.name))oldNode.removeAttribute(attr.name);
 for(const attr of [...newNode.attributes])if(!keep.has(attr.name)&&oldNode.getAttribute(attr.name)!==attr.value)oldNode.setAttribute(attr.name,attr.value);
}
function patchLiveNode(oldNode,newNode){
 if(oldNode.nodeType!==1){if(oldNode.nodeValue!==newNode.nodeValue)oldNode.nodeValue=newNode.nodeValue;return}
 const tag=oldNode.tagName;
 if(oldNode.id==='message'||oldNode.hasAttribute('data-receipt-view')||oldNode.id?.startsWith('expense-audit-'))return;
 if(tag==='FORM'&&protectedLiveForm(oldNode)){syncDraftResourceChoices(oldNode,newNode);return}
 const focus=oldNode===document.activeElement,control=['INPUT','SELECT','TEXTAREA'].includes(tag),outsideForm=control&&!oldNode.closest('form');
 const preserveValue=control&&(focus||outsideForm),value=control?oldNode.value:null,checked=tag==='INPUT'?oldNode.checked:false;
 patchLiveAttributes(oldNode,newNode);
 if(tag==='INPUT'){if(oldNode.type!=='file'){if(preserveValue){if(oldNode.value!==value)oldNode.value=value;if(['checkbox','radio'].includes(oldNode.type))oldNode.checked=checked}else{oldNode.value=newNode.value;oldNode.checked=newNode.checked}}return}
 if(tag==='TEXTAREA'){if(!preserveValue&&oldNode.value!==newNode.value)oldNode.value=newNode.value;return}
 patchLiveChildren(oldNode,newNode);
 if(tag==='SELECT'){if(preserveValue&&[...oldNode.options].some(o=>o.value===value))oldNode.value=value;else oldNode.value=newNode.value}
}
function patchLiveChildren(oldParent,newParent){
 const existing=[...oldParent.childNodes],pools=new Map(),used=new Set();
 const poolKey=n=>liveNodeType(n)+'|'+liveNodeKey(n);
 for(const n of existing){const k=poolKey(n);if(!pools.has(k))pools.set(k,[]);pools.get(k).push(n)}
 let cursor=oldParent.firstChild;
 for(const fresh of [...newParent.childNodes]){
  const pool=pools.get(poolKey(fresh));let node=pool?.shift();
  if(node){used.add(node);if(node!==cursor)oldParent.insertBefore(node,cursor);patchLiveNode(node,fresh)}
  else{node=fresh.cloneNode(true);oldParent.insertBefore(node,cursor)}
  cursor=node.nextSibling;
 }
 for(const n of existing)if(!used.has(n)&&n.parentNode===oldParent)n.remove();
}
function patchLiveDashboard(markup){
 const x=window.scrollX,y=window.scrollY,focused=document.activeElement;
 const selection=focused&&typeof focused.selectionStart==='number'?[focused.selectionStart,focused.selectionEnd,focused.selectionDirection]:null;
 const scrolls=[...root.querySelectorAll('.tablewrap,.cloud-nav,textarea')].map(n=>[n,n.scrollLeft,n.scrollTop]);
 const t=document.createElement('template');t.innerHTML=markup;patchLiveChildren(root,t.content);
 if(focused?.isConnected&&root.contains(focused)){if(document.activeElement!==focused)focused.focus({preventScroll:true});if(selection&&typeof focused.setSelectionRange==='function')try{focused.setSelectionRange(...selection)}catch{}}
 for(const [n,left,top] of scrolls)if(n.isConnected){n.scrollLeft=left;n.scrollTop=top}
 window.scrollTo(x,y);
}
function metric(t,v){return '<div class="card"><div class="metric-label">'+t+'</div><div class="metric-value">'+v+'</div></div>'}

function feeBar(label,value,total){return '<div style="margin:8px 0"><div class="row"><span>'+esc(label)+'</span><b>'+money(value)+'</b></div><div style="height:8px;background:#64748b33;border-radius:8px;overflow:hidden"><div style="height:100%;background:#38bdf8;width:'+Math.min(100,total>0?value/total*100:0)+'%"></div></div></div>'}
function overviewPage(){
 if(role==='worker')return myLoaderOverview();
 if(role==='owner'&&selectedGameId){const selected=gamePortfolioStats.find(g=>g.game_id===selectedGameId);if(selected)return gamePortfolioPage(selected);selectedGameId=null}
 const all=reportSummaries.day||[];
 const gross=owner()?sum(all,x=>x.gross):sum(loads,l=>l.payment);
 const fees=owner()?sum(all,x=>x.provider_fees):0;
 const reloadCost=owner()?sum(all,x=>x.reload_cost):0;
 const estimatedCost=owner()?sum(all,x=>x.estimated_point_cost):0;
 const expenseTotal=owner()?sum(all,x=>x.expense_cost):0;
 const paid=owner()?sum(all,x=>x.cashouts_paid):0;
 const debit=owner()?sum(all,x=>x.cashout_processor_debit):0,ownerFee=owner()?sum(all,x=>x.cashout_owner_fees):0,playerFee=owner()?sum(all,x=>x.cashout_player_fees):0;
 const loaded=owner()?sum(all,x=>x.points):sum(loads,x=>x.points);
 const pendingClosings=closings.filter(x=>x.review_status==='review_required'),pendingLoads=loadCorrections.filter(x=>x.status==='pending'),pendingCashouts=cashouts.filter(x=>x.review_status==='review_required'),pendingPayments=reconciliations.filter(x=>['mismatch','stale'].includes(x.review_status));
 return (role==='owner'?ownerQuickOverview()+gameOverviewPanel():'')+'<div class="grid">'+metric('Players (cached)',players.length)+metric('Total Loads',owner()?fmt(sum(all,x=>x.loads_count)):loads.length)+metric('Customer Payments',money(gross))+metric('Points Loaded',fmt(loaded))+'</div>'+
 (owner()?'<div class="grid" style="margin-top:14px">'+metric('Incoming Payment Fees',money(fees))+metric('Estimated Net Points Cost',money(estimatedCost))+metric('Actual Backend Purchases',money(reloadCost))+metric('Other Expenses',money(expenseTotal))+'</div><div class="grid" style="margin-top:14px">'+metric('Total Extra Bonus Points',fmt(extraBonusOverview.points))+metric('Extra Bonus Cost',money(extraBonusOverview.cost))+'</div><p class="muted">Extra Bonus Cost = extra points loaded × backend purchase rate saved on each Load. Totals cover all historical Loads.</p><div class="grid" style="margin-top:14px">'+metric('Cash Outs Paid to Players',money(paid))+(cashoutBearer==='player'?'':metric('Owner Cash-Out Processing Fees',money(ownerFee)))+metric('Processor Cash-Out Debits',money(debit))+'</div>'+panel('Cash-Out Processing Fee Breakdown','<p class="muted">Owner-paid fees are business expenses; player-paid fees are deducted from the player payout.</p>'+(cashoutBearer==='player'?'':feeBar('Owner paid',ownerFee,ownerFee+playerFee))+feeBar('Player paid',playerFee,ownerFee+playerFee))+'<div class="grid" style="margin-top:14px">'+metric('Estimated Net Profit (after Other Expenses)',money(sum(all,x=>x.estimated_margin)))+metric('Cash Flow (not profit)',money(sum(all,x=>x.cash_flow)))+'</div><p class="muted">Estimated margin values inventory movement at backend purchase rates; cash flow uses actual reload purchases. Neither is finalized accounting profit.</p>'+
 expensePeriodPanel():'')+
 (manager()?operationsQuickLinks()+panel('Manager / Owner Action Queue','<div class="grid">'+metric('Closing Reviews',pendingClosings.length)+metric('Load Corrections Pending',pendingLoads.length)+metric('Cash-Out Reviews',pendingCashouts.length)+metric('Settlement Mismatches',pendingPayments.length)+'</div>'+
 (pendingClosings.length?'<p>Backend Closing: mismatched, late or corrected records need Owner review. Differences indicate possible unrecorded activity, not a confirmed missing ticket.</p>':'')+
 (pendingLoads.length?'<p>Load Reviews: workers have corrections waiting for approval.</p>':'')+
 (pendingCashouts.length?'<p>Cash-Out Reviews: review cases are waiting for Owner approval.</p>':'')+
 (pendingPayments.length?'<p>Payment Closing: actual settlement differs from recorded totals.</p>':''))+
 (role==='owner'?'':panel('Live Backend Points (Estimate)',backendTickerTable())+managerPerformancePanel()):'')+
 panel('Recent Transactions',loadTable(loads.slice(0,12)));
}
function gamePeriodDate(v){return v?new Date(v).toLocaleString('en-US',{timeZone:workspace.closing_timezone||'UTC'}):'—'}
function gamePortfolioLink(id,name){return role==='owner'?'<button type="button" class="ghost" data-game-portfolio="'+esc(id)+'" style="font-weight:700;text-align:left">'+gameLabel(id,name)+'</button>':gameLabel(id,name)}
function gameTag(s,color){return '<span class="pill" style="color:'+color+';border-color:'+color+'">'+esc(s)+'</span>'}
function gameWinRatio(g){if(g.day_win_ratio==null)return Number(g.day_gross_cashouts)>0?'<span style="color:#f87171">No deposits today</span>':'—';const n=Number(g.day_win_ratio);return '<span style="color:'+(n>40?'#f87171':'inherit')+'">'+fmt(n)+'%'+(n>40?' · Above 40%':'')+'</span>'}
function openingBalanceForm(g){if(games.find(x=>x.id===g.game_id)?.deleted_at)return '<p class="muted">Archived backend — historical records only.</p>';return '<form id="game-opening-balance" class="stack" style="margin-top:10px"><input type="hidden" name="game_id" value="'+esc(g.game_id)+'">'+fld('balance','Actual available points (one-time)','number','min="0" max="100000000000" step="0.01"')+'<button class="primary">Set Opening Balance</button></form>'}
function gameAvailable(g){const live=backendTicker.find(t=>t.game_id===g.game_id);if(!live||live.estimated_available==null)return '<span style="color:#fbbf24">Opening balance needed</span>';return fmt(live.estimated_available)+' pts'+(live.needs_review?' '+gameTag('Closing review','#fbbf24'):'')}
function gameOverviewPanel(){
 const rows=gamePortfolioStats,highestSales=Math.max(0,...rows.map(g=>Number(g.day_deposits)||0)),highestWin=Math.max(0,...rows.map(g=>Number(g.day_gross_cashouts)||0));
 const liveCards=rows.map(g=>{const live=backendTicker.find(t=>t.game_id===g.game_id),sold=highestSales>0&&Number(g.day_deposits)===highestSales,won=highestWin>0&&Number(g.day_gross_cashouts)===highestWin;
 return '<section class="card" style="border:'+(won?'2px solid #ef4444':'1px solid #334155')+';min-width:0"><div class="row">'+gamePortfolioLink(g.game_id,g.game_name)+'</div><div style="display:flex;gap:6px;flex-wrap:wrap;margin:6px 0">'+(sold?gameTag('Most Selling','#4ade80'):'')+(won?gameTag('Most Player Won','#f87171'):'')+'</div><div class="metric-label">Live available backend points</div><div class="metric-value">'+gameAvailable(g)+'</div><p class="muted">Today IN: <b>'+money(g.day_deposits)+'</b> · Points loaded: '+fmt(g.day_points_loaded)+'</p><p class="muted">Today player cash-outs: <b style="color:'+(won?'#f87171':'inherit')+'">'+money(g.day_gross_cashouts)+'</b> · '+fmt(g.day_winning_players)+' players</p><p class="muted">Cash-out / deposits: '+gameWinRatio(g)+'</p>'+(!live||live.estimated_available==null?openingBalanceForm(g):'<p class="muted">Last actual: '+fmt(live.starting_balance)+' pts · '+date(live.last_closing_at)+'</p>')+'</section>'}).join('');
 const totalIn=sum(rows,g=>g.day_deposits),totalOut=sum(rows,g=>g.day_gross_cashouts),ratio=totalIn>0?fmt(totalOut/totalIn*100)+'%':(totalOut>0?'No deposits':'—');
 return panel('Live Games Overview · Owner','<p class="muted">Current business day: '+(rows.length?gamePeriodDate(rows[0].day_start)+' — '+gamePeriodDate(rows[0].day_end):'No games configured')+' · '+esc(workspace.closing_timezone||'UTC')+'. Most Selling = highest actual deposits; Most Player Won = highest gross cash-outs today (red). Rankings exclude zero activity. Cash-out/deposit ratio is an operational measure, not game win probability; 30% reference / 40% example range.</p><div class="grid">'+metric('Today Platform IN',money(totalIn))+metric('Today Gross Cash Outs',money(totalOut))+metric('Today Cash-Out / IN',ratio)+'</div><div class="grid" style="margin-top:12px">'+(liveCards||'<p class="muted">Add a game in Settings to begin.</p>')+'</div><p class="muted">Live points = last actual + reloads + redeemed points − loaded points. Set actual opening balances from the game backend; prior activity is already included in that measured balance. Click a game name to view its portfolio.</p>');
}
function gamePlayerPortfolioRows(gameId){
 const map=new Map(),overall=new Map();function row(id){if(!map.has(id))map.set(id,{id,deposits:0,points:0,bonus:0,loads:0,cashouts:0,gross:0,net:0,returned:0});return map.get(id)}
 for(const l of loads){const paid=Number(l.payment)>0;if(paid)overall.set(l.player_id,(overall.get(l.player_id)||0)+1);if(l.game_id!==gameId)continue;const r=row(l.player_id);r.deposits+=Number(l.payment||0);r.points+=Number(l.points||0);r.bonus+=Math.max(0,Number(l.points||0)-Number(l.payment||0));r.loads+=paid?1:0}
 for(const c of cashouts){if(c.game_id!==gameId)continue;const r=row(c.player_id);r.cashouts++;r.gross+=Number(c.gross_amount||0);r.net+=Number(c.net_paid||0);r.returned+=Number(c.points||0)}
 return [...map.values()].sort((a,b)=>b.deposits-a.deposits||playerName(a.id).localeCompare(playerName(b.id))).map(r=>[esc(playerName(r.id))+playerStatusBadge(players.find(p=>p.id===r.id)),r.loads>5?gameTag('Regular on game','#86efac'):(overall.get(r.id)||0)>5?gameTag('Regular on platform','#86efac'):(r.loads===0?'No paid load':'Non-regular'),fmt(r.loads),money(r.deposits),fmt(r.points),fmt(r.bonus),fmt(r.cashouts),money(r.gross),money(r.net),fmt(r.returned)]);
}
function gamePortfolioPage(g){
 const live=backendTicker.find(t=>t.game_id===g.game_id);
 return '<button type="button" class="ghost" data-action="back-game-overview">← Back to Games Overview</button>'+panel(gameLabel(g.game_id,g.game_name)+' · Game Portfolio','<p class="muted">Live balances and all recorded transactions on this game. Player cash-outs are gross amounts before processing fees; net payouts are shown separately.</p><div class="grid">'+metric('Live Available Points',gameAvailable(g))+metric('Total Deposits (IN)',money(g.total_deposits))+metric('Total Points Loaded',fmt(g.total_points_loaded))+metric('Total Gross Cash Outs',money(g.total_gross_cashouts))+metric('Total Net Player Payouts',money(g.total_net_cashouts))+metric('Total Redeemed Points',fmt(g.total_points_redeemed))+metric('Total Extra Bonus Points',fmt(g.total_bonus_points))+metric('Paid Deposit Tickets',fmt(g.total_deposit_count))+metric('Cash-Out Tickets',fmt(g.total_cashout_count))+metric('Unique Players With Activity',fmt(g.total_players))+metric('Depositing Players',fmt(g.total_depositors))+metric('Regular Players (platform 6+)',fmt(g.regular_players))+metric('Regular On This Game (6+)',fmt(g.game_regular_players))+metric('Lifetime Cash-Out / IN',g.total_win_ratio==null?'—':fmt(g.total_win_ratio)+'%')+'</div>'+(!live||live.estimated_available==null?openingBalanceForm(g):'<p class="muted">Actual opening/last closing: '+fmt(live.starting_balance)+' pts · '+date(live.last_closing_at)+'</p>'))+panel('Current Business Day','<p class="muted">'+gamePeriodDate(g.day_start)+' — '+gamePeriodDate(g.day_end)+'</p><div class="grid">'+metric('Deposits',money(g.day_deposits))+metric('Points Loaded',fmt(g.day_points_loaded))+metric('Gross Cash Outs',money(g.day_gross_cashouts))+metric('Points Redeemed',fmt(g.day_points_redeemed))+metric('Players Who Cashed Out',fmt(g.day_winning_players))+metric('Paid Deposits',fmt(g.day_deposit_count))+metric('Cash-Out / IN',gameWinRatio(g))+'</div>')+panel('Player Portfolio · All Time','<p class="muted">Regular = at least 6 successful paid Load tickets. Platform and game-specific status shown separately. Players with no recorded activity on this game cannot be assigned to it.</p>'+tbl(['Player','Regular Status','Deposit Tickets','Total IN','Points Loaded','Extra Bonus','Cash-Out Tickets','Gross Cash Outs','Net Paid','Points Redeemed'],gamePlayerPortfolioRows(g.game_id)));
}
function backendTickerTable(){
 return '<p class="muted">Estimated balance = last recorded actual + reloads + cash-out point credits − loaded points since that closing. Verify against the real backend before finalizing.</p>'+
 tbl(['Backend','Last Actual','Reloads','Loads','Cash-Out Credits','Estimated Now','Last Closing','Alerts'],
 backendTicker.map(x=>[gamePortfolioLink(x.game_id,x.game_name),x.starting_balance===null?'Baseline needed':fmt(x.starting_balance),fmt(x.points_reloaded),fmt(x.points_loaded),fmt(x.cashout_credit),
 x.estimated_available===null?'—':fmt(x.estimated_available),date(x.last_closing_at),x.needs_review?'Review required':'—']));
}

function loadTable(rows){return tbl(['Date','Type','Player','Backend','Received','Points Loaded','Extra Bonus','Reference','Worker',...(role==='worker'?['Correction window']:[])],rows.map(l=>[date(l.created_at),Number(l.payment)===0?'Free Play':'Paid Load',esc(playerName(l.player_id))+(multiContext.enabled?' · '+esc(businessPageName(l.page_id)):''),gameLabel(l.game_id),money(l.payment),fmt(l.points),fmt(Number(l.points)-Number(l.payment)),esc(l.payment_reference||'—'),esc(workerName(l.created_by)),...(role==='worker'?[l.created_by===user.id?correctionCountdownMarkup(l):'—']:[])]))}

function walletHistoryRows(playerIds,page='',range=null){
 const ids=playerIds?new Set(playerIds):null;
 const items=[
  ...loads.filter(x=>(!ids||ids.has(x.player_id))&&(!page||x.page_id===page)&&(!range||withinExpenseRange(loaderLocalDate(x.created_at),range))).map(l=>({at:l.created_at,id:l.id,page:l.page_id,pid:l.player_id,kind:Number(l.payment)===0?'Free Play':'Load',backend:l.game_id,provider:l.provider_id,amount:l.payment,points:l.points,bonus:Number(l.points)-Number(l.payment),note:l.note||'',worker:l.created_by,status:l.correction_reason?'Corrected':'Recorded'})),
  ...cashouts.filter(x=>(!ids||ids.has(x.player_id))&&(!page||x.page_id===page)&&(!range||withinExpenseRange(loaderLocalDate(x.created_at),range))).map(x=>({at:x.created_at,id:x.id,page:x.page_id,pid:x.player_id,kind:'Cash Out',backend:x.game_id,provider:x.provider_id,amount:x.net_paid,points:x.points,bonus:null,note:x.note||'',worker:x.created_by,status:x.review_status}))
 ].sort((a,b)=>b.at.localeCompare(a.at));
 return items.map(x=>[date(x.at),esc(playerName(x.pid))+(multiContext.enabled?' · '+esc(businessPageName(x.page)):''),esc(x.kind),gameLabel(x.backend),providerLabel(x.provider),money(x.amount),fmt(x.points),x.bonus===null?'—':fmt(x.bonus),esc(x.status),esc(x.note),esc(workerName(x.worker))])
}
const PLAYER_DAY_MS=86400000;
function playerActivityStatus(joined,last,now=Date.now()){
 const j=Date.parse(joined),l=last?Date.parse(last):NaN;
 if(!Number.isFinite(j))return '';
 const age=Math.max(0,(now-j)/PLAYER_DAY_MS),hasPlay=Number.isFinite(l),idle=Math.max(0,(now-(hasPlay?l:j))/PLAYER_DAY_MS);
 if(idle>=14)return 'Dead';
 if(idle>=7)return 'Inactive';
 if(age<=3)return 'New';
 return hasPlay?'Active':'';
}
const playerStatusStyles={New:['#93c5fd','#1d4ed833'],Inactive:['#fcd34d','#a1620733'],Dead:['#fca5a5','#b91c1c33'],Active:['#86efac','#15803d33']};
function playerStatusInfo(p,now=Date.now()){
 if(!p)return {status:'',joined:null,last:null,loadType:null,streak:0,deposits:0};
 const d=playerActivityDates.get(p.id),joined=d?.joined_date||p.created_at,last=d?.last_played_date||null;
 return {status:playerActivityStatus(joined,last,now),joined,last,loadType:d?.last_load_type||null,streak:Number(d?.consecutive_freeplay_count||0),deposits:Number(d?.lifetime_deposit_count||0)};
}
function playerStatusPill(label,style,title=''){
 return '<span class="pill" title="'+esc(title)+'" style="color:'+style[0]+';background:'+style[1]+';font-weight:700;white-space:nowrap">'+esc(label)+'</span>';
}
function playerStatusContents(p,now=Date.now()){
 const {status,joined,last,loadType,streak,deposits}=playerStatusInfo(p,now);
 const newFP=status==='New'&&loadType==='freeplay'&&deposits===0;
 const title='Joined: '+(joined?date(joined):'Unknown')+' · Last recorded Load: '+(last?date(last):'None');
 const parts=[];
 if(playerStatusStyles[status])parts.push(playerStatusPill(newFP?'New • NEW FP':status,playerStatusStyles[status],title+(newFP?' · Freeplay only; no paid deposits':'')));
 if(loadType==='deposit')parts.push(playerStatusPill('Last: Deposit',playerStatusStyles.Active,'Latest recorded Load was a paid deposit'));
 if(loadType==='freeplay'&&!newFP)parts.push(playerStatusPill('Last: Freeplay',playerStatusStyles.Inactive,'Latest recorded Load was Free Play'));
 if(streak>0&&loadType==='freeplay')parts.push(playerStatusPill('FP x'+streak,streak>=3?playerStatusStyles.Inactive:['#cbd5e1','#64748b33'],'Consecutive Free Play tickets since last paid deposit: '+streak));
 return parts.join(' ');
}
function playerStatusBadge(p){
 if(!p)return '';
 return ' <span data-player-status="'+esc(p.id)+'">'+playerStatusContents(p)+'</span>';
}
function updatePlayerStatusBadges(){
 if(!workspace)return;
 const now=Date.now(),byId=new Map(players.map(p=>[p.id,p]));
 for(const el of root.querySelectorAll('[data-player-status]')){
  const p=byId.get(el.dataset.playerStatus);if(!p)continue;
  const html=playerStatusContents(p,now);if(el.innerHTML!==html)el.innerHTML=html;
 }
}
setInterval(updatePlayerStatusBadges,60000);
const PLAYER_SOCIAL_LABELS={insta:'Insta',whatsapp:'WhatsApp',telegram:'Telegram'};
function normalizePlayerCreationFields(row){
 return Object.fromEntries(Object.keys(DEFAULT_PLAYER_CREATION_FIELDS).map(k=>[k,row?.[k]!==false]));
}
const PLAYER_CREATION_LABELS={other_socials:'Other socials',number_or_mail:'Number or mail',facebook_profile_link:'Facebook profile link'};
function playerCreationSettingsPanel(){
 if(!owner())return '';
 const controls=Object.entries(PLAYER_CREATION_LABELS).map(([key,label])=>'<label class="player-field-setting"><span><strong>'+esc(label)+'</strong>'+(key==='other_socials'?'<small>Insta, WhatsApp and Telegram</small>':'')+'</span><input type="checkbox" role="switch" name="'+key+'" '+(playerCreationFields[key]?'checked':'')+' aria-label="'+esc(label)+'"><span class="player-field-switch" aria-hidden="true"></span></label>').join('');
 return panel('Create Player Fields','<p class="muted">Choose which optional fields appear for Owners and Loaders. Player name / ID remains required. Existing contact details and wallet history are unaffected.</p><form id="player-creation-settings" class="stack"><div class="player-field-setting"><span><strong>Player name / ID</strong><small>Core identifier</small></span><span class="pill">Always on</span></div>'+controls+'<button type="submit" class="primary">Save Field Settings</button></form>');
}
function playerContactFields(){
 const enabled=playerCreationFields,parts=[];
 if(enabled.other_socials)parts.push('<fieldset class="player-social-field" data-player-create-field="other_socials"><legend>Other socials <span class="muted">(optional)</span></legend><div class="player-social-chips">'+[['','None'],...Object.entries(PLAYER_SOCIAL_LABELS)].map(([value,label])=>'<label class="player-social-chip"><input type="radio" name="social_platform" value="'+value+'" '+(value===''?'checked':'')+'><span>'+label+'</span></label>').join('')+'</div><label class="field">Social handle / ID<input name="social_handle" type="text" maxlength="300" placeholder="@username or account ID" autocomplete="off"></label></fieldset>');
 if(enabled.number_or_mail)parts.push('<label class="field" data-player-create-field="number_or_mail">Number or mail<input name="number_or_mail" type="text" maxlength="320" placeholder="Phone number or email address" autocomplete="off"></label>');
 if(enabled.facebook_profile_link)parts.push('<label class="field" data-player-create-field="facebook_profile_link">Facebook profile link<input name="facebook_profile_link" type="url" maxlength="2048" placeholder="https://www.facebook.com/..." autocomplete="off"></label>');
 if(parts.length)parts.push('<p class="muted" data-player-create-field="note">Optional contact information is visible only to the Owner after saving.</p>');
 return '<div class="player-contact-entry" data-private-player-entry>'+parts.join('')+'</div>';
}
// A protected draft is normally not patched. Reconcile only configuration-driven
// field groups here: retain enabled inputs; remove disabled groups and their values.
function syncPlayerContactDraft(oldForm,newForm){
 if(oldForm.id!=='player')return;
 const old=oldForm.querySelector('[data-private-player-entry]'),fresh=newForm.querySelector('[data-private-player-entry]');
 if(!old||!fresh)return;
 const wanted=new Set([...fresh.children].map(el=>el.dataset.playerCreateField));
 for(const el of [...old.children])if(!wanted.has(el.dataset.playerCreateField))el.remove();
 let cursor=old.firstElementChild;
 for(const el of fresh.children){
  const existing=[...old.children].find(n=>n.dataset.playerCreateField===el.dataset.playerCreateField);
  if(existing){if(existing!==cursor)old.insertBefore(existing,cursor);cursor=existing.nextElementSibling}
  else{const clone=el.cloneNode(true);old.insertBefore(clone,cursor);cursor=clone.nextElementSibling}
 }
}
function playerContactDetails(p){
 if(!owner())return '';
 const d=playerPrivateContacts.get(p.id);
 const row=(label,value)=>'<div class="player-contact-detail-line"><span>'+esc(label)+'</span><strong>'+esc(value||'—')+'</strong></div>';
 const body=d?row('Other socials',d.social_handle?(PLAYER_SOCIAL_LABELS[d.social_platform]||'Social')+' · '+d.social_handle:'')+row('Number or mail',d.number_or_mail)+row('Facebook profile link',d.facebook_profile_link):'<p class="muted">No contact details recorded.</p>';
 return '<details class="player-contact-details" data-player-contact-id="'+esc(p.id)+'" data-live-key="player-contact:'+esc(p.id)+'"><summary>Contact details</summary>'+body+'</details>';
}
function playerCreatePayload(d){
 const platform=playerCreationFields.other_socials?String(d.social_platform||'').trim():'',handle=playerCreationFields.other_socials?String(d.social_handle||'').trim():'';
 if(Boolean(platform)!==Boolean(handle))throw Error('Select a social platform and enter its handle, or leave both blank.');
 return {p_workspace:workspace.id,p_name:String(d.name||'').trim(),p_page:multiContext.enabled?d.page_id||null:null,p_social_platform:platform||null,p_social_handle:handle||null,p_number_or_mail:playerCreationFields.number_or_mail?String(d.number_or_mail||'').trim()||null:null,p_facebook_profile_link:playerCreationFields.facebook_profile_link?String(d.facebook_profile_link||'').trim()||null:null};
}
function walletSummaryRows(collection){
 return collection.map(p=>{
 const ls=loads.filter(l=>l.player_id===p.id),cs=cashouts.filter(x=>x.player_id===p.id);
 const newBadge=playerStatusBadge(p);
 return [
   esc(p.name)+newBadge+(multiContext.enabled?' · '+esc(businessPageName(p.page_id)):'')+(role==='owner'&&ls.filter(l=>Number(l.payment)>0).length>5?' <span class="pill" style="color:#86efac">Regular</span>':'')+playerContactDetails(p),
   '<strong>'+fmt(walletBonusTotals.get(p.id)||0)+' pts</strong>',
   money(sum(ls,l=>l.payment)),
   fmt(sum(ls,l=>l.points)),
   fmt(sum(cs,x=>x.points)),
   ls.length,
   cs.length,
   '<code title="Full player ID: '+esc(p.id)+'">'+esc(p.id.slice(0,8))+'</code>'
 ];
 })}
function playersPage(){
 syncMultiScope();const walletHeaders=walletColumnNames();
 const summary=tbl(walletHeaders,walletSummaryRows(walletFilteredPlayers()));
 return '<div'+(role==='manager'?'':' class="two"')+'>'+(role==='manager'?'':panel('Create Player','<form id="player" class="stack">'+pageField('Create player',true)+fld('name','Player name / ID')+playerContactFields()+'<button class="primary">Save Player</button></form>'))+
 panel('Player Wallets',walletPageFilter()+'<label class="field">Search player / unique ID<input id="wallet-search" type="search" value="'+esc(walletFilter.query)+'" placeholder="Type a name or full ID" autocomplete="off"></label><p id="wallet-match-count" class="muted">'+walletFilteredPlayers().length+' matching players</p><p class="muted">Activity labels use the latest recorded Load or Free Play, not actual game telemetry. For players with no Load, inactivity is measured from joining. Regular is a separate historical paid-load label. NEW FP means a new player with Free Play only and no paid deposit. FP xN counts consecutive Free Play tickets since the last deposit.</p><p class="muted">Extra Bonus (Total) = all bonus points added across this player’s Load transactions. The player ID is shortened for display; searching by full ID still works.</p><div id="wallet-results">'+summary+'</div>')+'</div>'+
 panel('Complete Wallet History','<div id="wallet-history">'+tbl(['Date','Player','Type','Backend','Method','Paid/Received','Points','Extra Bonus','Status','Note','Worker'],walletHistoryRows(walletHistoryPlayerIds(),multiContext.enabled?walletFilter.page:'') )+'</div>');
}

function correctionEditor(l){
 if(role==='worker'&&l.created_by!==user.id)return '';
 return '<details><summary>Correct load '+esc(l.id.slice(0,8))+(role==='worker'?' · '+correctionCountdownMarkup(l):'')+'</summary><form id="load-correction" class="stack">'+
 '<input name="load_id" type="hidden" value="'+esc(l.id)+'">'+
 '<label class="field">Player<select name="player_id" required>'+selectedOptions(multiContext.enabled?players.filter(p=>p.page_id===l.page_id||p.id===l.player_id):players,'Choose player',p=>p.name,l.player_id)+'</select></label>'+
 '<label class="field">Backend<select name="game_id" required>'+selectedOptions(correctionGames(l.game_id),'Choose backend',g=>g.name+(g.deleted_at?' (archived — original)':''),l.game_id)+'</select></label>'+
 (Number(l.payment)===0?'<p class="muted">Free Play — zero payment, no provider.</p><input type="hidden" name="provider_id" value=""><input type="hidden" name="payment" value="0">':'<label class="field">Provider<select name="provider_id" required>'+selectedOptions(correctionProviders(l.provider_id),'Choose provider',p=>p.company+' / '+paymentMethodLabel(p.method)+(p.deleted_at?' (archived — original)':''),l.provider_id)+'</select></label>'+fld('payment','Corrected payment ($)','number','min="0.01" step="0.01" value="'+esc(l.payment)+'"'))+
 fld('points','Corrected points loaded','number','min="0.01" step="0.01" value="'+esc(l.points)+'"')+
 '<label class="field">Notes<textarea name="note" rows="2">'+esc(l.note||'')+'</textarea></label>'+
 '<label class="field">Reason<input name="reason" type="text" required minlength="3" placeholder="Explain correction"></label>'+
 '<button class="primary" '+(role==='worker'?'data-correction-button="'+esc(l.created_at)+'"':'')+'>'+(role==='worker'&&correctionSeconds(l.created_at)<=0?'Request Manager Approval':'Submit Correction')+'</button></form><p class="muted">Own loads within 15 minutes: instant correction. Later: manager approval. Manager/Owner changes are audited immediately. The server decides eligibility at submission.</p></details>';
}
function loadPage(){
 const show=role==='worker'?loads.filter(l=>l.created_by===user.id):loads;
 const pending=loadCorrections.filter(x=>x.status==='pending');
 const approvals=manager()?panel('Pending Load Corrections · '+pending.length,
  tbl(['Request','Loader','Load','Proposed Payment','Proposed Points','Extra Bonus','Reason','Review'],pending.map(x=>[
   date(x.created_at),esc(workerName(x.requested_by)),esc(x.load_id.slice(0,8)),money(x.requested_payment),fmt(x.requested_points),fmt(Math.max(0,Number(x.requested_points)-Number(x.requested_payment))),esc(x.reason),
   '<form id="review-load-correction" class="stack"><input type="hidden" name="request_id" value="'+esc(x.id)+'"><input name="note" placeholder="Review notes" required minlength="3"><div class="actions"><button name="decision" value="approve" class="primary">Approve</button><button name="decision" value="reject" class="ghost">Reject</button></div></form>'])))+
  panel('Correction Audit',tbl(['Date','Load','Actor','Reason'],loadAudit.slice(0,80).map(x=>[date(x.created_at),esc(x.load_id.slice(0,8)),esc(workerName(x.actor_id)),esc(x.reason)]))):'';
 return (role==='manager'?panel('Load Review','<p class="muted">Review existing Loader tickets and corrections. New tickets cannot be created by the Manager.</p>'+opsLink('corrections','Back to Correction Monitoring')):panel('New Load','<form id="load" class="stack">'+pageField('Load page',true)+transactionPlayerField()+
 '<label class="field">Backend<select name="game_id" required>'+options(activeGames(),'Choose backend',g=>g.name)+'</select></label>'+
 '<label class="field">Ticket type<select name="load_type"><option value="paid">Paid Load</option><option value="free">Free Play — no payment</option></select></label>'+
 '<label class="field" data-paid-load-field>Payment provider<select name="provider_id" required>'+options(activeProviders().filter(p=>p.receive_enabled!==false),'Choose provider',p=>p.company+' / '+paymentMethodLabel(p.method))+'</select></label>'+
 '<div data-paid-load-field>'+fld('payment','Payment received ($)','number','min="0.01" step="0.01"')+'</div><label class="field" data-paid-load-field>Payment reference (recommended)<input name="payment_reference" maxlength="160" placeholder="Unique merchant transaction ID"></label>'+
 fld('points','Points loaded','number','min="0.01" step="0.01" placeholder="Actual points credited to player"')+
 '<label class="field">Notes (optional)<textarea name="note" rows="2"></textarea></label>'+
 '<p id="load-preview" class="muted">Enter payment received and actual points loaded. Extra bonus points = loaded points minus received amount.</p>'+
 '<button class="primary">Record Load</button></form>'))+

 panel('Recent Loads',loadTable(show.slice(0,50)))+
 panel('Correct a Load',show.slice(0,20).map(correctionEditor).join('')||'<p class="muted">No eligible loads.</p>')+
 panel('My Correction Requests',tbl(['Date','Load','New Payment','New Points','Extra Bonus','Status','Reason'],loadCorrections.filter(x=>role==='worker'?x.requested_by===user.id:true).slice(0,60).map(x=>[date(x.created_at),esc(x.load_id.slice(0,8)),money(x.requested_payment),fmt(x.requested_points),fmt(Math.max(0,Number(x.requested_points)-Number(x.requested_payment))),esc(x.status),esc(x.reason)])))+approvals;
}


const CASHOUT_RECEIPT_MAX=5*1024*1024;
function validateReceiptFile(file){
 if(!file?.name||!file.size)throw Error('Please attach a payment receipt before submitting the Cash-Out ticket.');
 if(file.size>CASHOUT_RECEIPT_MAX)throw Error('Payment receipt must be 5 MB or smaller.');
 if(file.name.length>512)throw Error('Receipt filename is too long.');
}
function receiptBytesToBase64(bytes){let result='';for(let i=0;i<bytes.length;i+=16384)result+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(result)}
function receiptBase64ToBytes(base64){return Uint8Array.from(atob(base64),c=>c.charCodeAt(0))}
function safeReceiptImageType(b){
 const a=(start,end)=>String.fromCharCode(...b.subarray(start,end));
 if(b.length>=8&&b[0]===137&&a(1,4)==='PNG'&&b[4]===13&&b[5]===10&&b[6]===26&&b[7]===10)return 'image/png';
 if(b.length>=3&&b[0]===255&&b[1]===216&&b[2]===255)return 'image/jpeg';
 if(a(0,6)==='GIF87a'||a(0,6)==='GIF89a')return 'image/gif';
 if(a(0,4)==='RIFF'&&a(8,12)==='WEBP')return 'image/webp';
 if(b.length>=14&&a(0,2)==='BM')return 'image/bmp';
 if(a(4,8)==='ftyp'&&['avif','avis'].includes(a(8,12)))return 'image/avif';
 return '';
}
async function readCashoutReceipt(file){
 validateReceiptFile(file);const bytes=new Uint8Array(await file.arrayBuffer());
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
 return {name:file.name,type:file.type||'application/octet-stream',hash,base64:receiptBytesToBase64(bytes)};
}
function appendSafeReceiptImage(el,bytes,base64){
 const mime=safeReceiptImageType(bytes);if(!mime)return false;
 const image=document.createElement('img');image.alt='Payment receipt preview';image.style.maxWidth='100%';image.style.maxHeight='480px';image.style.objectFit='contain';image.src='data:'+mime+';base64,'+base64;image.addEventListener('error',()=>{image.remove();const p=document.createElement('p');p.textContent='Image preview unavailable. The original file can be downloaded.';el.appendChild(p)});el.appendChild(image);return true;
}
document.addEventListener('invalid',e=>{if(e.target.form?.id==='cashout'&&e.target.name==='cashout_receipt'){const el=e.target.form.querySelector('[data-cashout-receipt-preview]');if(el)el.textContent=e.target.files?.length?e.target.validationMessage:'Please attach a payment receipt before submitting the Cash-Out ticket.'}},true);
document.addEventListener('change',async e=>{
 const input=e.target;if(input.form?.id!=='cashout'||input.name!=='cashout_receipt')return;
 const file=input.files?.[0],el=input.form.querySelector('[data-cashout-receipt-preview]');if(!el)return;el.textContent='';input.setCustomValidity('');
 if(!file)return;
 try{validateReceiptFile(file);el.textContent=file.name+' · '+Math.ceil(file.size/1024)+' KB';const bytes=new Uint8Array(await file.arrayBuffer());if(!input.isConnected||input.files?.[0]!==file)return;const div=document.createElement('div');if(appendSafeReceiptImage(div,bytes,receiptBytesToBase64(bytes)))el.appendChild(div)}
 catch(err){if(input.isConnected&&input.files?.[0]===file){input.setCustomValidity(err.message);el.textContent=err.message}}
});
function cashoutReceiptControls(ticket){
 const r=cashoutReceipts.get(ticket.id);
 if(!r)return '<p class="muted">Receipt: not attached (legacy ticket)</p>';
 return '<details data-cashout-receipt-id="'+esc(r.id)+'"><summary>Receipt: '+esc(r.original_filename)+'</summary><p class="muted">'+esc(r.file_type)+' · '+Math.ceil(r.file_size/1024)+' KB</p><div data-receipt-view>Open to preview.</div><button type="button" class="ghost" data-download-cashout-receipt="'+esc(r.id)+'">Download '+esc(r.original_filename)+'</button></details>';
}
async function fetchCashoutReceipt(id){
 if(!manager()||!workspace||!cashoutReceipts.has(id))throw Error('Receipt access denied');
 const wid=workspace.id,uid=user.id,meta=cashoutReceipts.get(id),r=await sb.from('cashout_receipts').select('receipt_base64').eq('workspace_id',wid).eq('id',id).single();
 if(r.error)throw r.error;if(!manager()||workspace?.id!==wid||user?.id!==uid)throw Error('Session changed');
 const base64=r.data?.receipt_base64;if(!base64)throw Error('Receipt unavailable');
 const bytes=receiptBase64ToBytes(base64);if(bytes.length!==Number(meta.file_size))throw Error('Receipt size mismatch');
 return {meta,bytes,base64};
}
document.addEventListener('toggle',async e=>{
 const d=e.target,id=d.dataset?.cashoutReceiptId;if(!id||!d.open||!manager())return;
 const el=d.querySelector('[data-receipt-view]');if(!el||el.dataset.loading||el.dataset.loaded)return;
 el.dataset.loading='1';el.textContent='Loading receipt…';
 try{const {bytes,base64}=await fetchCashoutReceipt(id);if(!d.isConnected)return;el.textContent='';if(!appendSafeReceiptImage(el,bytes,base64))el.textContent='Preview is not supported for this file type. Download the original file.';el.dataset.loaded='1'}
 catch(err){if(d.isConnected)el.textContent=err.message||'Receipt could not be loaded. Close and reopen to retry.'}
 finally{delete el.dataset.loading}
},true);
document.addEventListener('click',async e=>{
 const button=e.target.closest('[data-download-cashout-receipt]');if(!button||button.disabled)return;
 button.disabled=true;
 try{const {meta,bytes}=await fetchCashoutReceipt(button.dataset.downloadCashoutReceipt);const url=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'})),a=document.createElement('a');a.href=url;a.download=meta.original_filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)}
 catch(err){message(err.message||String(err))}
 finally{if(button.isConnected)button.disabled=false}
});
function cashoutPage(){
 const form=role==='manager'?panel('Cash-Out Review','<p class="muted">Review and correct existing cash-out tickets. New tickets cannot be created by the Manager. Owner approval rules remain unchanged.</p>'+opsLink('corrections','Back to Correction Monitoring')):panel('Record Cash Out',(!activeProviders().some(p=>p.cashout_configured)?'<p class="muted">No cash-out merchant is configured. Ask the Owner to configure a cash-out fee in Settings.</p>':'')+'<form id="cashout" class="stack">'+cashoutPayerFields()+pageField('Cash-out page',true)+transactionPlayerField()+'<label class="field">Backend<select name="game_id" required>'+options(activeGames(),'Choose backend',g=>g.name)+'</select></label><label class="field">Payment method<select name="provider_id" required>'+options(activeProviders().filter(p=>p.cashout_configured),'Choose cash-out merchant',p=>p.company+' / '+paymentMethodLabel(p.method))+'</select></label>'+fld('points','Points redeemed / credited to backend','number','min="0.01" step="0.01"')+fld('gross','Cash-out amount before fee ($)','number','min="0.01" step="0.01"')+'<label class="field">Payment reference (recommended)<input name="payment_reference" maxlength="160" placeholder="Unique merchant transaction ID"></label>'+'<label class="field">Payment receipt (required)<input type="file" name="cashout_receipt" required></label><p class="muted">Any file type, up to 5 MB. Attach proof of payment before submitting.</p><div data-cashout-receipt-preview aria-live="polite"></div><label class="field">Notes<textarea name="note" rows="2" placeholder="Optional notes"></textarea></label><p class="muted">Enter the amount before fee, not the final payout. The selected merchant’s fee is calculated automatically. Fee mode: '+esc(cashoutBearer==='both'?'Both — select payer per ticket':cashoutBearer)+' (platform rule).</p><p id="cashout-preview" class="muted" aria-live="polite">Choose a configured merchant and enter the cash-out amount.</p><button class="primary">Record Cash Out</button></form>');
 const rows=(role==='worker'?cashouts.filter(x=>x.created_by===user.id):cashouts).map(x=>[
 date(x.created_at),esc(playerName(x.player_id))+(multiContext.enabled?' · '+esc(businessPageName(x.page_id)):''),gameLabel(x.game_id),providerLabel(x.provider_id),
 fmt(x.points),money(x.gross_amount),money(x.net_paid),money(x.processing_fee),esc(x.fee_bearer),money(x.owner_fee),money(x.processor_debit),esc(workerName(x.created_by)),esc(x.review_status),
 esc(x.review_reason||'—')+'<p class="muted">'+esc(x.note||'')+'</p>'+(manager()?cashoutReceiptControls(x):'')+
 (x.review_status==='review_required'&&role==='owner'?'<form id="approve-cashout" class="stack"><input type="hidden" name="cashout_id" value="'+esc(x.id)+'"><input name="reason" placeholder="Owner approval reason" required minlength="3"><button class="primary">Approve Case</button></form>':'')+
 (manager()?'<details><summary>Audited Correction</summary><form id="correct-cashout" class="stack"><input type="hidden" name="cashout_id" value="'+esc(x.id)+'">'+fld('points','Corrected redeemed points','number','min="0.01" step="0.01" value="'+esc(x.points)+'"')+fld('gross','Corrected gross payout','number','min="0.01" step="0.01" value="'+esc(x.gross_amount)+'"')+'<input name="reason" placeholder="Correction reason" required minlength="3"><button class="ghost">Save Correction for Owner Review</button></form></details>':'')
 ]);
 const notes=manager()?panel('Cash-Out Review Notifications',tbl(['Date','Event','Ticket'],cashoutNotifications.slice(0,100).map(x=>[date(x.created_at),esc(x.kind),esc(x.cashout_id.slice(0,12))]))):'';
 const audit=manager()?panel('Cash-Out Audit History',tbl(['Date','Ticket','Action','Actor','Reason'],cashoutAudit.slice(0,100).map(x=>[date(x.created_at),esc(x.cashout_id.slice(0,12)),esc(x.action),esc(workerName(x.actor_id)),esc(x.reason)]))):'';
 return (manager()?panel('Live Backend Credits',backendTickerTable()):'')+notes+form+
 panel(role==='worker'?'My Cash-Out Transactions & Review Status':'Cash-Out Transactions & Review Status',tbl(['Date','Player','Backend','Method','Point Credit','Before Fee','Player Received','Processing Fee','Fee Paid By','Owner Fee','Processor Debit','Worker','Status','Notes / Action'],rows))+audit;
}

function backendPage(){
 const timezone=workspace.closing_timezone||'UTC',cutoff=(workspace.closing_time||'11:00').slice(0,5);
 const reviewForm=x=>role!=='owner'?'':(x.review_status==='review_required'?
 '<form id="review-closing" class="stack"><input type="hidden" name="closing_id" value="'+esc(x.id)+'"><input type="hidden" name="decision" value="approve"><input name="note" placeholder="Owner approval reason" required minlength="3"><button class="primary">Approve Review</button></form>':'')+
 (closings.find(c=>c.game_id===x.game_id)?.id===x.id?'<details><summary>Owner: Correct Latest Balance</summary><form id="review-closing" class="stack"><input type="hidden" name="closing_id" value="'+esc(x.id)+'"><input type="hidden" name="decision" value="correct">'+fld('balance','Corrected backend balance','number','min="0" step="0.01" value="'+esc(x.balance)+'"')+'<input name="note" placeholder="Mandatory correction reason" required minlength="3"><button class="ghost">Correct and Audit</button></form></details>':'');
 return panel('Backend Closing Schedule','<p>Daily cutoff: <b>'+esc(cutoff)+' ('+esc(timezone)+')</b> · 30-minute grace period. First entry establishes a baseline.</p>'+
 '<p class="muted">The actual balance is measured at submission time; the configured daily cutoff determines when a closing becomes due. A late submission or mismatch triggers Owner review.</p>'+
 (role==='manager'?'<form id="closing" class="stack"><label class="field">Backend<select name="game_id" required>'+options(activeGames(),'Choose backend',g=>g.name)+'</select></label>'+fld('balance','Actual available backend points','number','min="0" step="0.01"')+'<label class="field">Manager notes<textarea name="note" rows="3" required minlength="3"></textarea></label><button class="primary">Finalize Closing</button></form>':'<p class="muted">Managers finalize closings; Owner reviews and corrects exceptions.</p>'))+
 panel('Live Backend Ticker',backendTickerTable())+
 panel('Closing History',tbl(['Recorded At','Scheduled Cutoff','Backend','Available','Reloaded','Cash-Out Credits','Recorded Loads','Actual Used','Difference','Status','Notes','Owner Action'],closings.map(x=>[
 date(x.created_at),date(x.scheduled_cutoff_at),gameLabel(x.game_id),fmt(x.balance),
 x.reload_points===null?'Baseline':fmt(x.reload_points),x.cashout_points===null?'—':fmt(x.cashout_points),
 x.recorded_load_points===null?'—':fmt(x.recorded_load_points),x.actual_used_points===null?'—':fmt(x.actual_used_points),
 x.difference===null?'—':fmt(x.difference),esc(x.review_status)+(x.late_closing?' · Late':''),
 esc(x.manager_note||'—'),reviewForm(x)])))+
 (role==='owner'?panel('Closing Review / Correction Audit',tbl(['Date','Backend Closing','Action','Reason'],closingAudit.map(x=>[date(x.created_at),esc(x.closing_id.slice(0,8)),esc(x.action),esc(x.reason)]))):'');
}


function statementReferencePanel(){return panel('Missing Ticket Check — Merchant Statement','<p class="muted">Paste actual merchant statement transaction IDs, one per line, for one payment method, direction and business-date range. A mismatch is not proof of a missing ticket. Tickets without a reference must be reviewed manually.</p><form id="statement-check" class="stack"><label class="field">Merchant<select name="provider_id" required>'+options(providers,'Choose provider',p=>p.company+' / '+p.method+(p.deleted_at?' (Archived history)':''))+'</select></label><label class="field">Direction<select name="direction"><option value="load">Incoming payments</option><option value="cashout">Cash outs</option></select></label>'+fld('from','From business date','date')+fld('to','To business date','date')+'<label class="field">Statement references<textarea name="references" rows="5" required placeholder="One transaction ID per line"></textarea></label><button class="primary">Compare Statement</button></form><div id="statement-check-result"></div>')}
function compareReferences(data,statement){const refs=new Map(),external=new Set(statement.map(x=>x.trim().toLowerCase()).filter(Boolean));for(const r of data){const key=String(r.payment_reference||'').trim().toLowerCase();if(key)refs.set(key,r)}return {missing:[...external].filter(x=>!refs.has(x)),unmatched:[...refs.keys()].filter(x=>!external.has(x)),unreferenced:data.filter(r=>!String(r.payment_reference||'').trim()),matched:[...external].filter(x=>refs.has(x)).length}}
document.addEventListener('submit',e=>{if(e.target.id!=='statement-check'||!manager())return;e.preventDefault();const d=Object.fromEntries(new FormData(e.target)),output=document.getElementById('statement-check-result');if(d.from>d.to){output.textContent='Invalid date range.';return}const rows=(d.direction==='load'?loads:cashouts).filter(r=>r.provider_id===d.provider_id&&withinExpenseRange(loaderLocalDate(r.created_at),d));const x=compareReferences(rows,d.references.split(/\r?\n/));output.innerHTML='<div class="grid">'+metric('Matched',x.matched)+metric('Statement IDs not matched',x.missing.length)+metric('POS IDs not on supplied list',x.unmatched.length)+metric('POS tickets without reference',x.unreferenced.length)+'</div>'+tbl(['Reference / Ticket','Review status'],[...x.missing.map(id=>[esc(id),'Not matched — investigate']),...x.unmatched.map(id=>[esc(id),'Not on supplied statement — investigate']),...x.unreferenced.map(r=>[esc(r.id),'No reference — manual review'])]);});
function paymentsPage(){
 const rows=providers.map(p=>{
  const ls=loads.filter(l=>l.provider_id===p.id),cs=cashouts.filter(x=>x.provider_id===p.id);
  const gross=sum(ls,l=>l.payment),fees=sum(ls,l=>Number(l.incoming_fee??(Number(l.payment)*Number(l.rate)/100+Number(l.fixed_fee)))),paid=sum(cs,x=>x.net_paid),ownerFees=sum(cs,x=>x.owner_fee),playerFees=sum(cs,x=>x.player_fee),debit=sum(cs,x=>x.processor_debit);
  return[companyLabel(p.company),esc(p.method),ls.length,money(gross),money(fees),money(paid),money(ownerFees),money(playerFees),money(debit),money(gross-fees-debit)];
 });
 const pending=reconciliations.filter(x=>['mismatch','stale'].includes(x.review_status));
 return statementReferencePanel()+panel('Payment Closing — Transaction Totals',tbl(['Company','Method','Loads','Gross Received','Incoming Fees','Player Received','Owner Cash-Out Fees','Player Cash-Out Fees','Processor Debit','Expected Net'],rows))+
 panel('Actual Provider Settlement Reconciliation','<p class="muted">Choose exactly the same settlement period used by your provider. The database calculates expected net automatically; differences require Owner review or a new reconciliation.</p><form id="reconcile" class="stack"><label class="field">Provider<select name="provider_id" required>'+options(activeProviders(),'Choose provider',p=>p.company+' / '+paymentMethodLabel(p.method))+'</select></label>'+fld('start','Period start','datetime-local')+fld('end','Period end','datetime-local')+fld('actual','Actual net settlement ($)','number','step="0.01"')+'<label class="field">Reconciliation notes<textarea name="note" required minlength="3"></textarea></label><button class="primary">Record Reconciliation</button></form>')+
 panel('Reconciliation Alerts · '+pending.length,(pending.length?'<p class="muted">Mismatch: actual settlement differs. Stale: underlying transaction changed after reconciliation; record a new one.</p>':'<p class="muted">No outstanding settlement reviews.</p>'))+
 panel('Reconciliation History',tbl(['Date','Provider','Period Start','Period End','Expected','Actual','Difference','Status','Notes / Owner Action'],
 reconciliations.map(x=>[
 date(x.created_at),providerLabel(x.provider_id),
 date(x.period_start),date(x.period_end),money(x.expected_net),money(x.actual_net),money(x.difference),esc(x.review_status||'—'),
 esc(x.note)+(x.review_reason?' · '+esc(x.review_reason):'')+
 (role==='owner'&&x.review_status==='mismatch'?'<form id="review-payment" class="stack"><input type="hidden" name="reconciliation_id" value="'+esc(x.id)+'"><input name="reason" placeholder="Owner approval reason" required minlength="3"><button class="primary">Approve Difference</button></form>':'')
 ])));
}

function reloadsPage(){if(!owner())return panel('Backend Reloads','Owner access required.');return panel('Record Backend Reload','<form id="reload" class="stack"><label class="field">Backend<select name="game_id" required>'+options(activeGames(),'Choose backend',g=>g.name)+'</select></label>'+fld('points','Points purchased','number','min="0.01" step="0.01"')+fld('rate','Purchase rate (%)','number','min="0" max="100" step="0.001"')+fld('distributor','Distributor')+'<button class="primary">Record Reload</button></form>')+panel('Reload History',tbl(['Date','Backend','Points','Rate','Cost','Distributor'],reloads.map(r=>[date(r.created_at),gameLabel(r.game_id),fmt(r.points),fmt(r.rate)+'%',money(Number(r.points)*Number(r.rate)/100),esc(r.distributor)])))}

let loaderFilter={preset:'all',from:'',to:''},selectedLoaderId=null,loaderScope=null;
function syncLoaderScope(){if(loaderScope!==workspace?.id){loaderScope=workspace?.id;loaderFilter={preset:'all',from:'',to:''};selectedLoaderId=null}}
function loaderLocalDate(value){if(!value)return '';const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:workspace.closing_timezone||'UTC',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(value)).map(p=>[p.type,p.value]));const day=parts.year+'-'+parts.month+'-'+parts.day,clock=parts.hour+':'+parts.minute+':'+parts.second,cutoff=(workspace.closing_time||'11:00').slice(0,5)+':00';if(clock>=cutoff)return day;const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-1);return d.toISOString().slice(0,10)}
function myLoaderOverview(){
 const day=loaderLocalDate(new Date()),mine=r=>r.created_by===user.id&&loaderLocalDate(r.created_at)===day,ls=loads.filter(mine),cs=cashouts.filter(mine),ps=players.filter(mine);
 return panel('My Daily Performance','<p class="muted">Business date: '+esc(day)+' · '+esc(workspace.closing_timezone||'UTC')+' · Cutoff '+esc(workspace.closing_time||'11:00')+'</p><div class="grid">'+metric('My Players Added',ps.length)+metric('My Paid Loads',ls.filter(l=>Number(l.payment)>0).length)+metric('My Free Play Tickets',ls.filter(l=>Number(l.payment)===0).length)+metric('My Payments Received',money(sum(ls,l=>l.payment)))+metric('My Points Loaded',fmt(sum(ls,l=>l.points)))+metric('My Extra Bonus Points',fmt(sum(ls,l=>Number(l.points)-Number(l.payment))))+metric('My Cash Outs',cs.length)+metric('My Player Payouts',money(sum(cs,l=>l.net_paid)))+'</div>')+panel('My Recent Loads',loadTable(loads.filter(r=>r.created_by===user.id).slice(0,12)))+panel('My Recent Cash Outs',tbl(['Date','Player','Backend','Redeemed','Player Received','Status'],cashouts.filter(r=>r.created_by===user.id).slice(0,12).map(r=>[date(r.created_at),esc(playerName(r.player_id)),gameLabel(r.game_id),fmt(r.points),money(r.net_paid),esc(r.review_status)])));
}

const MY_TICKET_PAGE_SIZE=50;
let myTicketState={scope:'',query:'',type:'all',status:'all',from:'',to:'',page:0,selected:null};
function syncMyTicketScope(){
 const scope=(workspace?.id||'')+':'+(user?.id||'');
 if(myTicketState.scope!==scope)myTicketState={scope,query:'',type:'all',status:'all',from:'',to:'',page:0,selected:null};
}
function correctionSeconds(createdAt,now=Date.now()){
 const t=Date.parse(createdAt);return Number.isFinite(t)?Math.max(0,Math.ceil((t+900000-now)/1000)):0;
}
function correctionLabel(createdAt,now=Date.now()){
 const s=correctionSeconds(createdAt,now);return s>0?String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0')+' left · Self-correct':'Manager approval required';
}
function correctionCountdownMarkup(l){
 return '<span class="pill" data-correction-deadline="'+esc(l.created_at)+'" style="white-space:nowrap;color:'+(correctionSeconds(l.created_at)>0?'#86efac':'#fbbf24')+'">'+esc(correctionLabel(l.created_at))+'</span>';
}
function updateCorrectionCountdowns(){
 if(role!=='worker')return;
 for(const el of root.querySelectorAll('[data-correction-deadline]')){
  const label=correctionLabel(el.dataset.correctionDeadline);if(el.textContent!==label)el.textContent=label;
  el.style.color=correctionSeconds(el.dataset.correctionDeadline)>0?'#86efac':'#fbbf24';
 }
 for(const el of root.querySelectorAll('[data-correction-button]')){
  if(el.disabled)continue;const label=correctionSeconds(el.dataset.correctionButton)>0?'Submit Correction':'Request Manager Approval';
  if(el.textContent!==label)el.textContent=label;
 }
}
function myTicketRecords(){
 if(role!=='worker'||!user)return [];
 const requests=new Map();
 for(const r of loadCorrections){if(r.requested_by!==user.id)continue;const old=requests.get(r.load_id);if(!old||Date.parse(r.created_at)>Date.parse(old.created_at))requests.set(r.load_id,r)}
 const mine=r=>r.created_by===user.id;
 const rows=loads.filter(mine).map(r=>{
  const req=requests.get(r.id),status=req?.status==='pending'?'pending':req?.status==='rejected'?'rejected':req?.status==='approved'?'approved':r.correction_reason?'corrected':'recorded';
  return {kind:Number(r.payment)===0?'free':'paid',row:r,status};
 }).concat(cashouts.filter(mine).map(r=>({kind:'cashout',row:r,status:r.review_status||'clear'})));
 return rows.sort((a,b)=>Date.parse(b.row.created_at)-Date.parse(a.row.created_at)||String(b.row.id).localeCompare(String(a.row.id)));
}
function myTicketStatusLabel(s){return ({recorded:'Recorded',corrected:'Corrected',pending:'Correction pending',approved:'Correction approved',rejected:'Correction rejected',clear:'Recorded',review_required:'Owner review required',owner_approved:'Owner approved'})[s]||String(s||'Recorded').replace(/_/g,' ')}
function myTicketTypeLabel(t){return t==='cashout'?'Cash Out':t==='free'?'Free Play':'Paid Load'}
function filterMyTickets(records,state){
 const q=state.query.trim().toLowerCase();
 return records.filter(x=>{
  const r=x.row,d=loaderLocalDate(r.created_at),p=providers.find(v=>v.id===r.provider_id);
  if(multiContext.enabled&&state.pageFilter&&r.page_id!==state.pageFilter)return false;
  if(state.type!=='all'&&x.kind!==state.type)return false;
  if(state.status!=='all'&&!(state.status==='recorded'?['recorded','clear'].includes(x.status):x.status===state.status))return false;
  if((state.from&&d<state.from)||(state.to&&d>state.to))return false;
  return !q||[r.id,playerName(r.player_id),r.player_id,gameName(r.game_id),p?.company,p?.method,r.payment_reference,r.note].some(v=>String(v??'').toLowerCase().includes(q));
 });
}
function myTicketRows(){
 if(myTicketState.from&&myTicketState.to&&myTicketState.from>myTicketState.to)return '<p style="color:#f87171">From date must not be after To date.</p>';
 const matches=filterMyTickets(myTicketRecords(),myTicketState),pages=Math.max(1,Math.ceil(matches.length/MY_TICKET_PAGE_SIZE));myTicketState.page=Math.min(Math.max(0,myTicketState.page),pages-1);
 const rows=matches.slice(myTicketState.page*MY_TICKET_PAGE_SIZE,(myTicketState.page+1)*MY_TICKET_PAGE_SIZE);
 return '<p class="muted">'+matches.length+' matching tickets · Page '+(myTicketState.page+1)+' of '+pages+'</p>'+
 tbl(['Date','Ticket ID','Type','Player','Backend','Method','Payment / Payout','Points','Reference','Status','Correction window','Details'],rows.map(x=>{const r=x.row;return [
 date(r.created_at),'<code title="'+esc(r.id)+'">'+esc(r.id.slice(0,8))+'</code>',myTicketTypeLabel(x.kind),esc(playerName(r.player_id))+(multiContext.enabled?' · '+esc(businessPageName(r.page_id)):''),gameLabel(r.game_id),providerLabel(r.provider_id),money(x.kind==='cashout'?r.net_paid:r.payment),fmt(r.points),esc(r.payment_reference||'—'),esc(myTicketStatusLabel(x.status)),x.kind==='cashout'?'Manager only':correctionCountdownMarkup(r),'<button type="button" class="ghost" data-my-ticket="'+esc(x.kind+':'+r.id)+'">Open</button>']}))+
 '<div class="actions" style="margin-top:12px"><button type="button" class="ghost" data-my-ticket-page="-1" '+(myTicketState.page===0?'disabled':'')+'>Previous</button><button type="button" class="ghost" data-my-ticket-page="1" '+(myTicketState.page+1>=pages?'disabled':'')+'>Next</button></div>';
}
function myTicketDetail(){
 const x=myTicketRecords().find(v=>v.kind+':'+v.row.id===myTicketState.selected);if(!x)return '';
 const r=x.row,load=x.kind!=='cashout',details=[['Ticket ID','<code>'+esc(r.id)+'</code>'],['Type',myTicketTypeLabel(x.kind)],...(multiContext.enabled?[['Business Page',esc(businessPageName(r.page_id))]]:[]),['Recorded at',esc(date(r.created_at))],['Business date',esc(loaderLocalDate(r.created_at))],['Player',esc(playerName(r.player_id))],['Backend',gameLabel(r.game_id)],['Payment method',providerLabel(r.provider_id)],['Payment reference',esc(r.payment_reference||'Not supplied')],['Status',esc(myTicketStatusLabel(x.status))],['Points',fmt(r.points)],...(load?[['Payment received',money(r.payment)],['Extra bonus points',fmt(Number(r.points)-Number(r.payment))]]:[['Cash-out amount before fee',money(r.gross_amount)],['Player received',money(r.net_paid)],['Fee paid by',esc(r.fee_bearer)],['Processing fee',money(r.processing_fee)],['Owner-paid fee',money(r.owner_fee)],['Processor debit',money(r.processor_debit)]]),['Notes',esc(r.note||'—')]];
 return panel('Ticket Details','<button type="button" class="ghost" data-my-ticket-close>Close details</button>'+tbl(['Field','Value'],details)+(load?correctionEditor(r):'<p class="muted">Cash-out corrections must be handled by the Manager or Owner.</p>'));
}
function myTicketHistoryPage(){
 if(role!=='worker')return panel('My Ticket History','Loader access required.');
 syncMyTicketScope();
 const option=(v,label,selected)=>'<option value="'+esc(v)+'" '+(selected===v?'selected':'')+'>'+esc(label)+'</option>';
 return panel('My Ticket History','<p class="muted">Only tickets you submitted. Business dates follow the workspace closing cutoff. Use the filters to find any of your historical tickets.</p><div class="stack"><label class="field">Search<input type="search" data-my-ticket-filter="query" value="'+esc(myTicketState.query)+'" placeholder="Ticket ID, player, backend, merchant, reference or note"></label>'+(multiContext.enabled?'<label class="field">Business Page<select data-my-ticket-filter="pageFilter">'+selectedOptions(businessPages,'All Pages',p=>p.name,myTicketState.pageFilter||'')+'</select></label>':'')+'<label class="field">Ticket type<select data-my-ticket-filter="type">'+[['all','All types'],['paid','Paid Load'],['free','Free Play'],['cashout','Cash Out']].map(([v,l])=>option(v,l,myTicketState.type)).join('')+'</select></label><label class="field">Status<select data-my-ticket-filter="status">'+[['all','All statuses'],['recorded','Recorded'],['corrected','Corrected'],['pending','Correction pending'],['approved','Correction approved'],['rejected','Correction rejected'],['review_required','Owner review required'],['owner_approved','Owner approved']].map(([v,l])=>option(v,l,myTicketState.status)).join('')+'</select></label>'+dateRangeInputs('data-my-ticket-filter',myTicketState)+'<div id="my-ticket-results">'+myTicketRows()+'</div></div>')+'<div id="my-ticket-detail">'+myTicketDetail()+'</div>';
}
function refreshMyTicketResults(){const el=document.getElementById('my-ticket-results');if(el&&role==='worker'){el.innerHTML=myTicketRows();updateCorrectionCountdowns()}}
function refreshMyTicketDetail(){const el=document.getElementById('my-ticket-detail');if(el&&role==='worker'){el.innerHTML=myTicketDetail();updateCorrectionCountdowns();applyPermissionControls()}}
function myTicketFilterChanged(e){if(role!=='worker')return;const k=e.target.dataset?.myTicketFilter;if(!['query','type','status','from','to','pageFilter'].includes(k))return;myTicketState[k]=e.target.value;myTicketState.page=0;refreshMyTicketResults()}
document.addEventListener('input',e=>{if(e.target.dataset?.myTicketFilter==='query')myTicketFilterChanged(e)});
document.addEventListener('change',e=>{if(e.target.dataset?.myTicketFilter!=='query')myTicketFilterChanged(e)});
document.addEventListener('click',e=>{
 if(role!=='worker'||tab!=='my-tickets')return;
 const page=e.target.closest('[data-my-ticket-page]');if(page){myTicketState.page+=Number(page.dataset.myTicketPage);refreshMyTicketResults();return}
 const open=e.target.closest('[data-my-ticket]'),close=e.target.closest('[data-my-ticket-close]');if(!open&&!close)return;
 if(hasUnsavedForm()&&!confirm('Discard unsaved ticket correction?'))return;
 myTicketState.selected=open?open.dataset.myTicket:null;refreshMyTicketDetail();if(open)document.getElementById('my-ticket-detail')?.scrollIntoView({behavior:'smooth',block:'start'});
});
setInterval(updateCorrectionCountdowns,1000);
function loaderDateRange(){const today=loaderLocalDate(new Date());if(loaderFilter.preset==='day')return {from:today,to:today};if(loaderFilter.preset==='week')return {from:expenseBucket(today,'week'),to:today};if(loaderFilter.preset==='month')return {from:expenseBucket(today,'month'),to:today};return loaderFilter.preset==='custom'?{from:loaderFilter.from,to:loaderFilter.to}:{from:'',to:''}}
function loaderFilteredRows(id){const range=loaderDateRange(),within=r=>r.created_by===id&&withinExpenseRange(loaderLocalDate(r.created_at),range);return {players:players.filter(within),loads:loads.filter(within),cashouts:cashouts.filter(within)}}
function loaderStats(id){const x=loaderFilteredRows(id);return {players:x.players.length,loads:x.loads.length,gross:sum(x.loads,l=>l.payment),points:sum(x.loads,l=>l.points),bonus:sum(x.loads,l=>Number(l.points)-Number(l.payment)),cashouts:x.cashouts.length,paid:sum(x.cashouts,l=>l.net_paid),ownerFee:sum(x.cashouts,l=>l.owner_fee),debit:sum(x.cashouts,l=>l.processor_debit)}}
function loaderPortfolioContent(){
 const range=loaderDateRange();if(range.from&&range.to&&range.from>range.to)return '<p style="color:#f87171">Start date must not be after end date.</p>';
 const roster=loaderPerformance.filter(x=>x.role_label==='worker');
 const selected=roster.find(x=>x.worker_id===selectedLoaderId);
 const headers=['Loader','Players Added','Loads','Payments Received','Points Loaded','Extra Bonus','Cash Outs','Player Received',...(owner()?['Owner Cash-Out Fees','Processor Debit']:[])];
 const rows=roster.map(x=>{const s=loaderStats(x.worker_id);return ['<button type="button" class="ghost" data-loader-portfolio="'+esc(x.worker_id)+'">'+esc(x.login_label)+'</button>',s.players,s.loads,money(s.gross),fmt(s.points),fmt(s.bonus),s.cashouts,money(s.paid),...(owner()?[money(s.ownerFee),money(s.debit)]:[])]});
 if(!selected)return roster.length?tbl(headers,rows):'<p class="muted">No Loader accounts created yet.</p>';
 const x=loaderFilteredRows(selected.worker_id),s=loaderStats(selected.worker_id);
 return '<button type="button" class="ghost" data-action="back-loader-list">← Back to Loader List</button><h3>'+esc(selected.login_label)+' · Loader Portfolio</h3><div class="grid">'+metric('Players Added',s.players)+metric('Load Tickets',s.loads)+metric('Payments Received',money(s.gross))+metric('Points Loaded',fmt(s.points))+metric('Extra Bonus',fmt(s.bonus))+metric('Cash-Out Tickets',s.cashouts)+metric('Player Received',money(s.paid))+'</div>'+
 panel('Load Ticket History',tbl(['Date','Ticket','Player','Backend','Method','Received','Points','Extra Bonus','Status','Note'],x.loads.map(l=>[date(l.created_at),esc(l.id),esc(playerName(l.player_id)),gameLabel(l.game_id),providerLabel(l.provider_id),money(l.payment),fmt(l.points),fmt(Number(l.points)-Number(l.payment)),l.correction_reason?'Corrected':'Recorded',esc(l.note||'')])) )+
 panel('Cash-Out Ticket History',tbl(['Date','Ticket','Player','Backend','Method','Redeemed','Before Fee','Player Received','Status','Note'],x.cashouts.map(l=>[date(l.created_at),esc(l.id),esc(playerName(l.player_id)),gameLabel(l.game_id),providerLabel(l.provider_id),fmt(l.points),money(l.gross_amount),money(l.net_paid),esc(l.review_status),esc(l.note||'')])) )+
 panel('Players Created',tbl(['Date','Player','Player ID'],x.players.map(p=>[date(p.created_at),esc(p.name),esc(p.id)])));
}



let multiScope='',walletFilter={query:'',page:''},pageProfile={selected:'',from:'',to:'',bucket:'day'};
function syncMultiScope(){const key=(workspace?.id||'')+':'+(user?.id||'');if(key!==multiScope){multiScope=key;walletFilter={query:'',page:''};pageProfile={selected:'',from:'',to:'',bucket:'day'}}if(!multiContext.enabled){walletFilter.page='';pageProfile.selected=''}else if(walletFilter.page&&!businessPages.some(p=>p.id===walletFilter.page)){walletFilter.page=''}}
function businessPageName(id){return businessPages.find(p=>p.id===id)?.name||'Unassigned / shared'}
function activeBusinessPages(){return businessPages.filter(p=>!p.archived_at)}
function pageField(label,required){return multiContext.enabled?'<label class="field">'+esc(label)+'<select name="page_id" '+(required?'required':'')+'>'+options(activeBusinessPages(),'Select business Page',p=>p.name)+'</select></label>':''}
function expensePageField(id){if(!multiContext.enabled)return '';return '<label class="field">Expense allocation<select name="page_id">'+selectedOptions(businessPages,'Shared business expense',p=>p.name,id||'')+'</select></label>'}
function transactionPlayerField(){return '<label class="field">Player<select name="player_id" required>'+options(multiContext.enabled?[]:players,'Choose player',p=>p.name)+'</select></label>'}
function validatedTicketPage(d){const p=players.find(x=>x.id===d.player_id);if(!p||!d.page_id||p.page_id!==d.page_id||!activeBusinessPages().some(x=>x.id===d.page_id))throw Error('Select a player from the active business Page.');return d.page_id}
function walletNameMatches(p,q){const term=q.trim().toLowerCase();return !term||String(p.name||'').toLowerCase().startsWith(term)||String(p.id||'').toLowerCase().startsWith(term)}
function walletFilteredPlayers(){return players.filter(p=>(!multiContext.enabled||!walletFilter.page||p.page_id===walletFilter.page)&&walletNameMatches(p,walletFilter.query))}
function walletHistoryPlayerIds(){return walletFilter.query.trim()?players.filter(p=>walletNameMatches(p,walletFilter.query)).map(p=>p.id):null}
function walletColumnNames(){return ['Player','Extra Bonus (Total)','Payments','Loaded','Redeemed','Loads','Cash Outs','Player ID']}
function walletPageFilter(){return multiContext.enabled?'<label class="field">Business Page<select id="wallet-page-filter">'+selectedOptions(businessPages,'All Pages',p=>p.name,walletFilter.page)+'</select></label>':''}
function renderLiveWallet(){const matched=walletFilteredPlayers(),target=document.getElementById('wallet-results'),count=document.getElementById('wallet-match-count'),history=document.getElementById('wallet-history');if(count)count.textContent=matched.length+' matching players';if(target)target.innerHTML=tbl(walletColumnNames(),walletSummaryRows(matched));if(history)history.innerHTML=tbl(['Date','Player','Type','Backend','Method','Paid/Received','Points','Extra Bonus','Status','Note','Worker'],walletHistoryRows(walletHistoryPlayerIds(),multiContext.enabled?walletFilter.page:''))}
function businessPageStats(id,range={from:'',to:''}){
 const inPeriod=x=>withinExpenseRange(loaderLocalDate(x.created_at),range),ls=loads.filter(x=>x.page_id===id&&inPeriod(x)),cs=cashouts.filter(x=>x.page_id===id&&inPeriod(x)),ps=players.filter(x=>x.page_id===id),es=expenses.filter(x=>x.page_id===id&&!x.voided_at&&withinExpenseRange(x.expense_date,range));
 const paid=ls.filter(x=>Number(x.payment)>0),free=ls.filter(x=>Number(x.payment)===0),revenue=sum(ls,x=>x.payment),fees=sum(ls,x=>Number(x.incoming_fee??(Number(x.payment)*Number(x.rate)/100+Number(x.fixed_fee)))),payout=sum(cs,x=>x.net_paid),debit=sum(cs,x=>x.processor_debit),cost=sum(ls,x=>Number(x.points)*Number(x.purchase_rate)/100)-sum(cs,x=>Number(x.points)*Number(x.backend_purchase_rate??games.find(g=>g.id===x.game_id)?.purchase_rate??0)/100),expense=sum(es,x=>x.amount);
 return {players:ps.length,regular:ps.filter(p=>loads.filter(l=>l.player_id===p.id&&l.page_id===id&&Number(l.payment)>0).length>=6).length,revenue,fees,payout,debit,cost,expense,net:revenue-fees-debit-cost-expense,points:sum(ls,x=>x.points),redeemed:sum(cs,x=>x.points),free:sum(free,x=>x.points),freeCost:sum(free,x=>Number(x.points)*Number(x.purchase_rate)/100),bonus:sum(paid,x=>Number(x.points)-Number(x.payment)),bonusCost:sum(paid,x=>(Number(x.points)-Number(x.payment))*Number(x.purchase_rate)/100),ownerFees:sum(cs,x=>x.owner_fee),ls,cs,ps,es};
}
function pageProfileContent(){
 const p=businessPages.find(x=>x.id===pageProfile.selected);if(!p)return '<p class="muted">Select a Business Page to view its portfolio.</p>';
 if(pageProfile.from&&pageProfile.to&&pageProfile.from>pageProfile.to)return '<p>Invalid date range.</p>';
 const s=businessPageStats(p.id,pageProfile),labels=[['Players (current)',s.players],['Regular players',s.regular],['Total received',money(s.revenue)],['Player cash-outs',money(s.payout)],['Points loaded',fmt(s.points)],['Points redeemed',fmt(s.redeemed)],['Paid-load extra bonus',fmt(s.bonus)],['Paid-load bonus cost',money(s.bonusCost)],['Free Play points',fmt(s.free)],['Free Play cost',money(s.freeCost)],['Processing fees (business)',money(s.fees+s.ownerFees)],['Direct Page expenses',money(s.expense)],['Estimated contribution before shared expenses',money(s.net)]];
 const buckets=[...new Set([...s.ls,...s.cs].map(x=>expenseBucket(loaderLocalDate(x.created_at),pageProfile.bucket)).concat(s.es.map(x=>expenseBucket(x.expense_date,pageProfile.bucket))))].sort().reverse();
 const bucketRange=d=>({from:pageProfile.from&&pageProfile.from>d?pageProfile.from:d,to:pageProfile.to&&pageProfile.to<bucketEnd(d,pageProfile.bucket)?pageProfile.to:bucketEnd(d,pageProfile.bucket)});
 return panel(p.name+' · Page Portfolio','<div class="grid">'+labels.map(([k,v])=>metric(k,v)).join('')+'</div><p class="muted">Player counts reflect current assignment. Transaction attribution reflects the Page at recording time. Profit is estimated contribution before shared expenses and shared backend purchases; Free Play and paid-load bonus are shown separately, not double-counted.</p>')+
 panel('Page Players (current assignment)',tbl(['Player','ID','Page receipts (selected period)','Page payouts (selected period)'],s.ps.map(p=>[esc(p.name)+playerStatusBadge(p),esc(p.id),money(sum(s.ls.filter(l=>l.player_id===p.id),l=>l.payment)),money(sum(s.cs.filter(x=>x.player_id===p.id),x=>x.net_paid))])))+
 panel('Backend points movement',tbl(['Backend','Loaded','Redeemed','Net points used'],games.map(g=>{const l=sum(s.ls.filter(x=>x.game_id===g.id),x=>x.points),r=sum(s.cs.filter(x=>x.game_id===g.id),x=>x.points);return [gameLabel(g.id),fmt(l),fmt(r),fmt(l-r)]})))+
 panel('Page Transaction History',tbl(['Date','Player','Type','Backend','Method','Paid/Received','Points','Extra Bonus','Status','Note','Worker'],walletHistoryRows(null,p.id,pageProfile)))+
 panel('Page Expenses',tbl(['Date','Expense','Amount','Status'],s.es.map(e=>[esc(e.expense_date),esc(e.description),money(e.amount),esc(e.payment_status)])))+
 panel('Page Report',tbl(['Period','Received','Payout','Free Play points','Expenses','Estimated contribution'],buckets.map(d=>{const a=businessPageStats(p.id,bucketRange(d));return [esc(d),money(a.revenue),money(a.payout),fmt(a.free),money(a.expense),money(a.net)]})));
}
function bucketEnd(d,b){if(b==='week')return offsetDay(d,6);if(b==='month'){const t=new Date(d+'T00:00:00Z');t.setUTCMonth(t.getUTCMonth()+1);t.setUTCDate(0);return t.toISOString().slice(0,10)}return d}
function loaderPageAccessPanel(){
 const roster=opsRoster();
 return panel('Loader Page Assignments','<p class="muted">All Pages is the default. Limited access restricts player lists, wallet data and ticket actions at the database. No selected Pages in Limited mode means no Page access. A transferred player may no longer be visible to a Loader restricted to the previous Page.</p>'+roster.map(r=>{const limited=pageAccessModes.find(x=>x.worker_id===r.worker_id)?.limited===true;return '<form id="business-page-access" class="stack"><b>'+esc(r.login_label)+'</b><input type="hidden" name="worker_id" value="'+esc(r.worker_id)+'"><label class="field">Scope<select name="access_mode"><option value="all" '+(!limited?'selected':'')+'>All Pages</option><option value="limited" '+(limited?'selected':'')+'>Selected Pages only</option></select></label>'+businessPages.map(p=>'<label><input type="checkbox" style="width:auto" name="assigned_'+esc(p.id)+'" '+(pageAssignments.some(a=>a.worker_id===r.worker_id&&a.page_id===p.id)?'checked':'')+'> '+esc(p.name)+(p.archived_at?' (archived)':'')+'</label>').join('')+'<button class="primary">Save Page Access</button></form>'}).join('<hr>')||'<p>No Loaders yet.</p>');
}
function businessPagesPage(){
 if(!owner()||!multiContext.enabled)return panel('Business Pages','Multi-page Owner access required.');
 syncMultiScope();const list=businessPages.map(p=>{const s=businessPageStats(p.id,pageProfile);return [logoLabel(p.name,p.logo_data),p.archived_at?'Archived':'Active',s.players,money(s.revenue),money(s.payout),money(s.net),'<button type="button" data-page-profile="'+esc(p.id)+'" class="ghost">Open Profile</button>']});
 const settings=businessPages.map(p=>'<form id="business-page-save" class="stack"><input type="hidden" name="page_id" value="'+esc(p.id)+'">'+fld('name','Page name','text','maxlength="150" value="'+esc(p.name)+'"')+logoField('Replace Page logo (optional)')+'<label class="field">Status<select name="archived"><option value="no" '+(!p.archived_at?'selected':'')+'>Active</option>'+(p.is_default?'':'<option value="yes" '+(p.archived_at?'selected':'')+'>Archived</option>')+'</select></label><button class="primary">Save Page</button></form>').join('<hr>');
 return panel('My Business Pages','<p class="muted">'+businessPages.length+' / '+multiContext.max_pages+' Pages (archived Pages count toward quota). Shared game backends and payment closing remain combined.</p>'+dateRangeInputs('data-page-profile-filter',pageProfile)+'<label class="field">Report interval<select data-page-profile-filter="bucket">'+[['day','Daily'],['week','Weekly'],['month','Monthly']].map(([v,l])=>'<option value="'+v+'" '+(pageProfile.bucket===v?'selected':'')+'>'+l+'</option>').join('')+'</select></label>'+tbl(['Page','Status','Players','Received','Player payouts','Estimated contribution','Profile'],list)+opsLink('business-health','Combined Business Health'))+
 panel('Shared costs (not allocated to any Page)','<div class="grid">'+metric('Shared expenses',money(sum(expenses.filter(e=>!e.page_id&&!e.voided_at&&withinExpenseRange(e.expense_date,pageProfile)),e=>e.amount)))+metric('Shared backend purchases',money(sum(reloads.filter(x=>withinExpenseRange(loaderLocalDate(x.created_at),pageProfile)),x=>Number(x.points)*Number(x.rate)/100)))+'</div>')+
 '<div id="business-page-profile">'+pageProfileContent()+'</div>'+
 panel('Create Business Page',businessPages.length>=multiContext.max_pages?'<p>Developer quota reached.</p>':'<form id="business-page-save" class="stack">'+fld('name','Page name','text','maxlength="150"')+logoField('Page logo (optional)')+'<input type="hidden" name="archived" value="no"><button class="primary">Create Page</button></form>')+panel('Manage Pages',settings)+loaderPageAccessPanel()+
 panel('Transfer Player','<p class="muted">Transfers affect future tickets only. Past transactions remain on their original Page. Resolve pending player corrections first.</p><form id="business-player-transfer" class="stack"><label class="field">Player<select name="player_id" required>'+options(players,'Choose player',p=>p.name+' · '+businessPageName(p.page_id))+'</select></label><label class="field">Destination Page<select name="to_page" required>'+options(activeBusinessPages(),'Choose Page',p=>p.name)+'</select></label><label class="field">Reason<textarea name="reason" required minlength="3" maxlength="2000"></textarea></label><button class="primary">Transfer Player</button></form>')+
 panel('Player Transfer History',tbl(['Date','Player','From','To','Actor','Reason'],pageTransfers.map(t=>[date(t.created_at),esc(playerName(t.player_id)),esc(businessPageName(t.from_page)),esc(businessPageName(t.to_page)),esc(workerName(t.actor_id)),esc(t.reason)])));
}
document.addEventListener('change',e=>{if(e.target.id==='wallet-page-filter'){walletFilter.page=e.target.value;renderLiveWallet();return}if(e.target.name==='page_id'&&['load','cashout'].includes(e.target.form?.id)){const f=e.target.form;f.elements.player_id.innerHTML=options(players.filter(p=>p.page_id===e.target.value),'Choose player',p=>p.name);return}if(owner()&&multiContext.enabled&&['from','to','bucket'].includes(e.target.dataset?.pageProfileFilter)){pageProfile[e.target.dataset.pageProfileFilter]=e.target.value;if(hasUnsavedForm()){message('Finish your draft before changing report filters.');return}render()}});
document.addEventListener('click',e=>{const b=e.target.closest('[data-page-profile]');if(!b||!owner()||!multiContext.enabled)return;pageProfile.selected=b.dataset.pageProfile;const el=document.getElementById('business-page-profile');if(el){el.innerHTML=pageProfileContent();el.scrollIntoView({behavior:'smooth',block:'start'})}});
const permissionLabels={create_player:'Create players',record_load:'Record paid / Free Play loads',record_cashout:'Record cash-outs',correct_load:'Submit load corrections',review_load:'Review load correction requests',correct_cashout:'Correct cash-outs',finalize_closing:'Finalize backend closing',reconcile_payment:'Record payment reconciliation',manage_shifts:'Manage Loader shifts'};
const permissionForms={player:'create_player',load:'record_load',cashout:'record_cashout','load-correction':'correct_load','review-load-correction':'review_load','correct-cashout':'correct_cashout',closing:'finalize_closing',reconcile:'reconcile_payment','start-loader-shift':'manage_shifts','end-loader-shift':'manage_shifts'};
function permissionKeys(r){return r==='manager'?Object.keys(permissionLabels):r==='worker'?Object.keys(permissionLabels).slice(0,4):[]}
function fixedManagerCreationPermission(r,k){return r==='manager'&&['create_player','record_load','record_cashout'].includes(k)}
function formPermissionAllowed(f){if(role==='manager'&&['player','load','cashout'].includes(f))return false;if(multiContext.has_pages&&!multiContext.enabled&&['player','load','cashout'].includes(f))return false;return owner()||!permissionForms[f]||myPermissions[permissionForms[f]]!==false}
function applyPermissionControls(){for(const f of root.querySelectorAll('form')){const allowed=formPermissionAllowed(f.id);if(allowed){f.querySelector('[data-permission-message]')?.remove();for(const b of f.querySelectorAll('[data-permission-disabled]')){delete b.dataset.permissionDisabled;if(!busy)b.disabled=false}continue}for(const b of f.querySelectorAll('button[type="submit"],button:not([type])')){b.dataset.permissionDisabled='1';b.disabled=true}if(!f.querySelector('[data-permission-message]')){const p=document.createElement('p');p.className='muted';p.dataset.permissionMessage='1';p.textContent=multiContext.has_pages&&!multiContext.enabled?'Multi-page writes locked by developer.':'Action disabled by Owner.';f.appendChild(p)}}}
function ownerPermissionsPage(){if(!owner())return panel('Role Permissions','Owner access required.');return panel('Custom Role Permissions','<p class="muted">Permissions apply to all users of the selected role in this workspace. These switches restrict operational actions only, not shared wallet visibility. Owner-only financial access and existing approval boundaries cannot be expanded here. Manager cannot create players, Loads, Free Play or Cash-Out tickets. These restrictions are fixed; other operational permissions remain configurable.</p>'+['manager','worker'].map(r=>'<form id="owner-permissions" class="stack"><h3>'+ (r==='worker'?'Loader':'Manager')+'</h3><input type="hidden" name="role" value="'+r+'">'+permissionKeys(r).map(k=>fixedManagerCreationPermission(r,k)?'<p class="muted">'+esc(permissionLabels[k])+' — Not available to Manager</p>':'<label><input type="checkbox" style="width:auto" name="'+k+'" '+(rolePermissions.find(x=>x.role===r&&x.permission===k)?.enabled===false?'':'checked')+'> '+esc(permissionLabels[k])+'</label>').join('')+'<button class="primary">Save '+(r==='worker'?'Loader':'Manager')+' Permissions</button></form>').join('<hr>'))}
function balanceAlertRows(){return activeGames().map(g=>{const limit=ownerThresholds.find(t=>t.game_id===g.id),ticker=backendTicker.find(t=>t.game_id===g.id),value=ticker?.estimated_available;return {g,limit,value,low:!!limit&&value!=null&&Number(value)<=Number(limit.threshold)}})}
function balanceAlertsPage(){if(!owner())return panel('Balance Alerts','Owner access required.');const rows=balanceAlertRows();return panel('Low Backend Balance Alerts','<p class="muted">Set a minimum estimated points balance for each backend. Alerts are in-dashboard only. Leave a threshold blank to disable it. An unknown actual balance is not treated as zero.</p>'+tbl(['Backend','Estimated points','Threshold','Status','Configure'],rows.map(x=>[gameLabel(x.g.id),x.value==null?'Baseline needed':fmt(x.value),x.limit?fmt(x.limit.threshold):'Not configured',x.low?'<span style="color:#f87171">Low balance</span>':x.value==null?'Unknown':x.limit?'Above threshold':'Disabled','<form id="owner-threshold" class="stack"><input name="game_id" type="hidden" value="'+esc(x.g.id)+'"><input name="threshold" aria-label="Minimum points" type="number" min="0" max="100000000000" step="0.01" value="'+esc(x.limit?.threshold??'')+'"><button class="primary">Save</button></form>'])));}
function unpaidExpenses(){return expenses.filter(e=>!e.voided_at&&e.payment_status==='unpaid')}
function liabilityStatus(e,today=localExpenseDate()){return !e.due_date?'No due date':e.due_date<today?'Overdue':e.due_date===today?'Due today':'Upcoming'}
function liabilitiesPage(){if(!owner())return panel('Outstanding Expenses','Owner access required.');const rows=unpaidExpenses().sort((a,b)=>(a.due_date||'9999').localeCompare(b.due_date||'9999')),today=localExpenseDate();return panel('Outstanding Expenses','<p class="muted">Unpaid, non-voided business expenses. Due dates are optional and do not change expense recognition or cash-flow dates.</p><div class="grid">'+metric('Total unpaid',money(sum(rows,e=>e.amount)))+metric('Overdue',money(sum(rows.filter(e=>liabilityStatus(e,today)==='Overdue'),e=>e.amount)))+metric('Due today',money(sum(rows.filter(e=>liabilityStatus(e,today)==='Due today'),e=>e.amount)))+metric('Upcoming',money(sum(rows.filter(e=>liabilityStatus(e,today)==='Upcoming'),e=>e.amount)))+'</div>'+tbl(['Expense','Vendor','Category','Amount','Due date','Status','Action'],rows.map(e=>[esc(e.description),esc(e.vendor||'—'),esc(e.category),money(e.amount),esc(e.due_date||'—'),esc(liabilityStatus(e,today)),opsLink('expenses','Open Expenses')])));}
function ownerQuickOverview(){const alerts=balanceAlertRows().filter(x=>x.low);return panel('Owner Controls','<div class="grid">'+metric('Low backend balances',alerts.length)+metric('Unpaid expenses',money(sum(unpaidExpenses(),e=>e.amount)))+'</div>'+(alerts.length?'<p style="color:#f87171">'+esc(alerts.map(x=>x.g.name+' ('+fmt(x.value)+' pts)').join(' · '))+'</p>':'')+'<div class="actions">'+opsLink('business-health','Business Health')+opsLink('balance-alerts','Balance Alerts')+opsLink('merchant-portfolio','Merchant Portfolio')+opsLink('liabilities','Outstanding Expenses')+opsLink('activity','Activity Log')+opsLink('permissions','Role Permissions')+opsLink('recovery','Backup & Recovery')+'</div>');}
let ownerScope='',healthPeriod='30',merchantRange={from:'',to:''},activityFilter={query:'',entity:'',from:'',to:'',page:0};
function syncOwnerScope(){const key=(workspace?.id||'')+':'+(user?.id||'');if(ownerScope!==key){ownerScope=key;healthPeriod='30';merchantRange={from:'',to:''};activityFilter={query:'',entity:'',from:'',to:'',page:0}}}
function offsetDay(d,n){const t=new Date(d+'T00:00:00Z');t.setUTCDate(t.getUTCDate()+n);return t.toISOString().slice(0,10)}
function healthRange(days,today=loaderLocalDate(new Date())){if(days==='all')return {current:{from:'',to:''},previous:null};const n=Number(days);return {current:{from:offsetDay(today,-n+1),to:today},previous:{from:offsetDay(today,-2*n+1),to:offsetDay(today,-n)}}}
function healthTotals(range){const rows=(reportSummaries.day||[]).filter(x=>withinExpenseRange(x.period_label,range));return {revenue:sum(rows,x=>x.gross),net:sum(rows,x=>x.estimated_margin),cash:sum(rows,x=>x.cash_flow),expenses:sum(rows,x=>x.expense_cost),fees:sum(rows,x=>Number(x.provider_fees||0)+Number(x.cashout_owner_fees||0)),purchases:sum(rows,x=>x.reload_cost)}}
function businessHealthContent(){const ranges=healthRange(healthPeriod),a=healthTotals(ranges.current),b=ranges.previous?healthTotals(ranges.previous):null;return '<p class="muted">'+esc(ranges.current.from||'All time')+(ranges.current.to?' to '+esc(ranges.current.to):'')+(ranges.previous?' · Previous: '+esc(ranges.previous.from)+' to '+esc(ranges.previous.to):'')+'</p><div class="grid">'+metric('Received revenue',money(a.revenue))+metric('Estimated net profit',money(a.net))+metric('Cash flow',money(a.cash))+metric('Other expenses',money(a.expenses))+'</div>'+tbl(['Metric','Current period',...(b?['Previous period','Change']:[])],Object.entries({revenue:'Customer payments',net:'Estimated net profit',cash:'Cash flow (not balance)',expenses:'Other expenses',fees:'Processing fees',purchases:'Backend purchases'}).map(([k,label])=>[label,money(a[k]),...(b?[money(b[k]),money(a[k]-b[k])]:[])]));}
function businessHealthPage(){if(!owner())return panel('Business Health','Owner access required.');syncOwnerScope();return panel('Business Health Overview','<p class="muted">Uses existing cutoff-based reports; estimated profit is not audited accounting profit and cash flow is not account balance. Current business day may be incomplete.</p><label class="field">Period<select data-health-period>'+[['7','Last 7 business days'],['30','Last 30 business days'],['all','All time']].map(([v,l])=>'<option value="'+v+'" '+(healthPeriod===v?'selected':'')+'>'+l+'</option>').join('')+'</select></label><div id="health-content">'+businessHealthContent()+'</div>');}
function merchantTotals(p,range=merchantRange){
 const valid=latestSettlements(reconciliations.filter(r=>r.provider_id===p.id)),covered=r=>{const t=Date.parse(r.created_at),match=valid.find(s=>Date.parse(s.period_start)<=t&&t<Date.parse(s.period_end));return !!match&&['matched','owner_approved'].includes(match.review_status)};
 const ls=loads.filter(l=>l.provider_id===p.id&&withinExpenseRange(loaderLocalDate(l.created_at),range)),cs=cashouts.filter(x=>x.provider_id===p.id&&withinExpenseRange(loaderLocalDate(x.created_at),range));
 const fee=l=>Number(l.incoming_fee??(Number(l.payment)*Number(l.rate)/100+Number(l.fixed_fee))),incoming=sum(ls,l=>l.payment),fees=sum(ls,fee),paid=sum(cs,x=>x.net_paid),debit=sum(cs,x=>x.processor_debit);
 return {incoming,fees,paid,debit,expected:incoming-fees-debit,unreconciled:sum(ls.filter(l=>!covered(l)),l=>Number(l.payment)-fee(l))-sum(cs.filter(x=>!covered(x)),x=>x.processor_debit),uncovered:ls.filter(l=>!covered(l)).length+cs.filter(x=>!covered(x)).length,review:valid.filter(x=>['mismatch','stale'].includes(x.review_status)).length};
}
function merchantPortfolioContent(){if(merchantRange.from&&merchantRange.to&&merchantRange.from>merchantRange.to)return '<p>Invalid date range.</p>';const detail=providers.map(p=>({p,...merchantTotals(p)})),companies=new Map();for(const x of detail){const k=companyKey(x.p.company);if(!companies.has(k))companies.set(k,{name:x.p.company,incoming:0,fees:0,paid:0,debit:0,expected:0,unreconciled:0,uncovered:0,review:0});const a=companies.get(k);for(const key of ['incoming','fees','paid','debit','expected','unreconciled','uncovered','review'])a[key]+=x[key]}
 const values=x=>[money(x.incoming),money(x.fees),money(x.paid),money(x.debit),money(x.expected),money(x.unreconciled),x.uncovered,x.review];
 const cols=['Gross received','Incoming fees','Player payouts','Processor debit','Expected net','Unreconciled expected net','Tickets not covered','Open reviews (all dates)'];
 return panel('By company',tbl(['Company',...cols],[...companies.values()].map(x=>[companyLabel(x.name),...values(x)])))+panel('By payment method',tbl(['Company','Method',...cols],detail.map(x=>[companyLabel(x.p.company),esc(x.p.method),...values(x)])))+panel('Latest reconciliation records',tbl(['Merchant','Start','End','Expected','Actual','Difference','Status'],latestSettlements(reconciliations).map(x=>[providerLabel(x.provider_id),esc(opsTime(x.period_start)),esc(opsTime(x.period_end)),money(x.expected_net),money(x.actual_net),money(x.difference),esc(x.review_status)]))); }
function merchantPortfolioPage(){if(!owner())return panel('Merchant Portfolio','Owner access required.');syncOwnerScope();return panel('Merchant Reconciliation Portfolio','<p class="muted">Unreconciled expected net is the signed POS amount for transactions not covered by the newest matched or Owner-approved reconciliation for their timestamps. It is not a confirmed bank balance or amount owed. Review counts and history cover all dates. Overlapping settlement periods are not summed.</p>'+dateRangeInputs('data-merchant-filter',merchantRange)+'<div id="merchant-portfolio-content">'+merchantPortfolioContent()+'</div>'+opsLink('payments','Open Payment Closing'))}
function activityActor(id){return id?workerName(id):'System / service actor not recorded'}
function activityRows(){const q=activityFilter.query.trim().toLowerCase();return activityLog.filter(r=>(!activityFilter.entity||r.entity===activityFilter.entity)&&withinExpenseRange(loaderLocalDate(r.created_at),activityFilter)&&(!q||[r.entity,r.action,r.record_id,activityActor(r.actor_id),(r.changed_fields||[]).join(' ')].some(s=>String(s).toLowerCase().includes(q))))}
function activityContent(){if(activityFilter.from&&activityFilter.to&&activityFilter.from>activityFilter.to)return '<p>Invalid date range.</p>';const rows=activityRows(),pages=Math.max(1,Math.ceil(rows.length/50));activityFilter.page=Math.max(0,Math.min(activityFilter.page,pages-1));return '<p>'+rows.length+' events · Page '+(activityFilter.page+1)+' of '+pages+'</p>'+tbl(['Date','Actor','Module','Action','Record ID','Changed fields'],rows.slice(activityFilter.page*50,activityFilter.page*50+50).map(r=>[esc(opsTime(r.created_at)),esc(activityActor(r.actor_id)),esc(r.entity),esc(r.action),esc(r.record_id),esc((r.changed_fields||[]).join(', ')||'—')]))+'<div class="actions"><button type="button" data-activity-page="-1" '+(activityFilter.page===0?'disabled':'')+'>Previous</button><button type="button" data-activity-page="1" '+(activityFilter.page+1>=pages?'disabled':'')+'>Next</button></div>'}
function masterActivityPage(){if(!owner())return panel('Activity Log','Owner access required.');syncOwnerScope();return panel('Master Activity Log','<p class="muted">Database-recorded changes from this release onward. Shows actor when available, record ID, action and changed column names; does not store passwords or field values. Existing historical correction audits remain in their original sections.</p><label class="field">Search<input type="search" data-activity-filter="query" value="'+esc(activityFilter.query)+'"></label><label class="field">Module<select data-activity-filter="entity"><option value="">All modules</option>'+[...new Set(activityLog.map(r=>r.entity))].sort().map(x=>'<option value="'+esc(x)+'" '+(activityFilter.entity===x?'selected':'')+'>'+esc(x)+'</option>').join('')+'</select></label>'+dateRangeInputs('data-activity-filter',activityFilter)+'<div id="activity-content">'+activityContent()+'</div>');}
function backupRecoveryPage(){if(!owner())return panel('Backup & Recovery','Owner access required.');return panel('Workspace Data Snapshot','<p class="muted">Download a consistent JSON copy of your workspace business records, private player contact details, expense receipts, cash-out receipt metadata, settings, audit records and ticket submission keys. Cash-out receipt file contents are excluded from this size-limited JSON snapshot; use a full database backup to preserve the attachments. It contains sensitive business data. Store offline in encrypted storage and do not share publicly. Maximum snapshot size: 20 MB.</p><button type="button" class="primary" data-action="workspace-snapshot">Download Workspace Snapshot</button>')+panel('Database Recovery','<p>This JSON export is not a complete PostgreSQL backup. It excludes Auth passwords and sessions, schema definitions and external storage objects. There is no one-click import or production restore.</p><p>For full database backups use the Supabase Dashboard backup feature when available on your plan, or the official CLI logical backup process. Restore into an isolated test project first, reconcile records and verify access before any production recovery.</p><p><a href="https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore" target="_blank" rel="noopener noreferrer">Official backup and restore guide</a></p>');}
async function downloadWorkspaceSnapshot(){if(!owner())throw Error('Owner access required');const w=workspace.id,res=await sb.rpc('workspace_data_snapshot',{p_workspace:w});if(res.error)throw res.error;if(!owner()||workspace?.id!==w||res.data?.workspace_id!==w||res.data?.format!=='sweep-workspace-data-v1')throw Error('Workspace snapshot identity mismatch');const url=URL.createObjectURL(new Blob([JSON.stringify(res.data,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='sweep-workspace-'+w.slice(0,8)+'-'+new Date().toISOString().slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);message('Workspace snapshot generated. Verify the downloaded file and store it securely.')}
function renderOwnerSection(id,fn){const el=document.getElementById(id);if(el&&owner())el.innerHTML=fn()}
document.addEventListener('change',e=>{if(!owner())return;if(e.target.hasAttribute('data-health-period')){healthPeriod=e.target.value;renderOwnerSection('health-content',businessHealthContent)}const m=e.target.dataset?.merchantFilter;if(['from','to'].includes(m)){merchantRange[m]=e.target.value;renderOwnerSection('merchant-portfolio-content',merchantPortfolioContent)}const a=e.target.dataset?.activityFilter;if(['entity','from','to'].includes(a)){activityFilter[a]=e.target.value;activityFilter.page=0;renderOwnerSection('activity-content',activityContent)}});
document.addEventListener('input',e=>{if(owner()&&e.target.dataset?.activityFilter==='query'){activityFilter.query=e.target.value;activityFilter.page=0;renderOwnerSection('activity-content',activityContent)}});
document.addEventListener('click',async e=>{if(!owner())return;const p=e.target.closest('[data-activity-page]');if(p){activityFilter.page+=Number(p.dataset.activityPage);renderOwnerSection('activity-content',activityContent);return}const b=e.target.closest('[data-action="workspace-snapshot"]');if(!b||busy)return;if(!confirm('Download sensitive workspace data to this computer?'))return;busy=true;b.disabled=true;try{await downloadWorkspaceSnapshot()}catch(err){message(err.message||String(err))}finally{busy=false;if(b.isConnected)b.disabled=false}});
function opsRoster(){return operationsContext?.roster||[]}
function opsLink(target,label){return '<button type="button" class="ghost" data-tab="'+target+'">'+esc(label)+'</button>'}
function opsName(id){return opsRoster().find(x=>x.worker_id===id)?.login_label||workerName(id)||'Unknown'}
function opsTime(at){return at?gamePeriodDate(at):'—'}
function durationLabel(start,end){const mins=Math.max(0,Math.floor((Date.parse(end||new Date().toISOString())-Date.parse(start))/60000));return Number.isFinite(mins)?Math.floor(mins/60)+'h '+mins%60+'m':'—'}
function loaderShiftsPage(){
 if(!manager())return panel('Loader Shifts','Manager/Owner access required.');
 const open=loaderShifts.filter(s=>!s.ended_at),available=opsRoster().filter(r=>r.active&&!open.some(s=>s.worker_id===r.worker_id));
 const rows=opsRoster().map(r=>{const shift=open.find(s=>s.worker_id===r.worker_id);return [esc(r.login_label),shift?'On shift':r.active?'Off shift':'Disabled',shift?opsTime(shift.started_at):'—',shift?durationLabel(shift.started_at):'—']});
 return panel('Loader Shift Management','<p class="muted">Manager or Owner records actual shift starts and ends. One open shift per Loader. This does not restrict login, ticket entry or create a financial closing.</p><div class="grid">'+metric('Open shifts',open.length)+metric('Active Loaders',opsRoster().filter(r=>r.active).length)+'</div>'+tbl(['Loader','Status','Started','Elapsed'],rows)+(available.length?'<form id="start-loader-shift" class="stack"><label class="field">Loader<select name="worker_id" required>'+options(available.map(r=>({...r,id:r.worker_id})),'Choose available Loader',r=>r.login_label)+'</select></label><label class="field">Start note (optional)<textarea name="note" maxlength="2000"></textarea></label><button class="primary">Start Shift</button></form>':'<p class="muted">No available Loader to start a shift.</p>'))+
 panel('Open Shifts & Handover',open.map(s=>'<section class="card"><h3>'+esc(opsName(s.worker_id))+'</h3><p>Started '+esc(opsTime(s.started_at))+' · '+esc(durationLabel(s.started_at))+'</p><p class="muted">'+esc(s.start_note||'No start note')+'</p><form id="end-loader-shift" class="stack"><input type="hidden" name="shift_id" value="'+esc(s.id)+'"><label class="field">Handover notes<textarea name="handover" required minlength="3" maxlength="2000" placeholder="Pending operational tasks, handover details"></textarea></label><button class="primary">End Shift</button></form></section>').join('')||'<p class="muted">No open shifts.</p>')+
 panel('Shift History',tbl(['Loader','Start','End','Duration','Started by','Ended by','Start notes','Handover'],loaderShifts.map(s=>[esc(opsName(s.worker_id)),esc(opsTime(s.started_at)),esc(opsTime(s.ended_at)),esc(durationLabel(s.started_at,s.ended_at)),esc(workerName(s.started_by)),esc(s.ended_by?workerName(s.ended_by):'—'),esc(s.start_note||'—'),esc(s.handover_note||'—')])));
}
function latestSettlements(rows){
 const seen=new Set();
 return [...rows].sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)||String(b.id).localeCompare(String(a.id))).filter(r=>{const key=r.provider_id+':'+Date.parse(r.period_start)+':'+Date.parse(r.period_end);if(seen.has(key))return false;seen.add(key);return true});
}
function checklistRows(ctx=operationsContext,now=Date.now()){
 if(!ctx)return [];
 const cut=Date.parse(ctx.cutoff),prior=Date.parse(ctx.previous_cutoff),grace=Date.parse(ctx.grace_end);
 if(!Number.isFinite(cut)||!Number.isFinite(prior)||!Number.isFinite(grace))return [];
 const backend=activeGames().map(g=>{
  const history=closings.filter(r=>r.game_id===g.id).sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)||String(b.id).localeCompare(String(a.id)));
  const latest=history[0],scheduled=history.find(r=>Date.parse(r.scheduled_cutoff_at)===cut);
  if(!latest)return {name:g.name,target:'backend',state:'Baseline needed',kind:'attention',detail:'Record the first actual balance.'};
  if(scheduled)return {name:g.name,target:'backend',state:scheduled.review_status==='review_required'?'Owner review required':'Recorded',kind:scheduled.review_status==='review_required'?'review':'done',detail:scheduled.review_reason||'Closing recorded for latest due cutoff.'};
  if(Date.parse(latest.period_end||latest.created_at)>=cut)return {name:g.name,target:'backend',state:'Baseline / balance recorded',kind:latest.review_status==='review_required'?'review':'done',detail:'Actual balance recorded after the cutoff; next scheduled closing follows.'};
  return {name:g.name,target:'backend',state:now>grace?'Overdue':'Due · Grace period',kind:'attention',detail:'Latest scheduled closing has not been recorded.'};
 });
 const payments=activeProviders().map(p=>{
  const active=loads.some(l=>l.provider_id===p.id&&Date.parse(l.created_at)>=prior&&Date.parse(l.created_at)<cut)||cashouts.some(x=>x.provider_id===p.id&&Date.parse(x.created_at)>=prior&&Date.parse(x.created_at)<cut);
  const covering=latestSettlements(reconciliations.filter(r=>r.provider_id===p.id&&Date.parse(r.period_start)<=prior&&Date.parse(r.period_end)>=cut))[0];
  if(covering){const review=['mismatch','stale'].includes(covering.review_status);return {name:p.company+' / '+p.method,target:'payments',state:review?'Review / reconcile again':'Settlement recorded',kind:review?'review':'done',detail:covering.review_reason||'Recorded settlement covers this business period.'}}
  return {name:p.company+' / '+p.method,target:'payments',state:active?'Check settlement':'No recorded activity',kind:active?'attention':'info',detail:active?'No single recorded settlement covers this business period. Verify provider settlement schedule.':'No POS transactions recorded in this period; confirm external statement if needed.'};
 });
 const openRequests=loadCorrections.filter(r=>r.status==='pending').length,cashReviews=cashouts.filter(r=>r.review_status==='review_required').length;
 return [...backend,...payments,{name:'Load corrections',target:'load',state:openRequests?openRequests+' pending':'No pending requests',kind:openRequests?'attention':'done',detail:'Review pending requests from any date.'},{name:'Cash-out reviews',target:'cashout',state:cashReviews?cashReviews+' awaiting Owner':'No pending reviews',kind:cashReviews?'review':'done',detail:'Existing Owner review rules remain unchanged.'}];
}
function dailyClosingChecklistPage(){
 if(!manager())return panel('Daily Closing Checklist','Manager/Owner access required.');
 if(!operationsContext)return panel('Daily Closing Checklist','Business schedule is unavailable. Refresh to load it.');
 const rows=checklistRows(),open=rows.filter(x=>x.kind==='attention'||x.kind==='review');
 return panel('Daily Closing Checklist','<p>Business date: <b>'+esc(operationsContext.business_date)+'</b> · '+esc(opsTime(operationsContext.previous_cutoff))+' to '+esc(opsTime(operationsContext.cutoff))+'</p><p class="muted">Latest due cutoff, 30-minute grace period for backend closings only. Status is derived from actual records; no checkbox can approve or finalize a closing. Payment schedules may differ.</p><div class="grid">'+metric('Recorded / clear',rows.filter(r=>r.kind==='done').length)+metric('Needs action / review',open.length)+'</div>'+tbl(['Task','Status','Details','Open'],rows.map(x=>[esc(x.name),esc(x.state),esc(x.detail),opsLink(x.target,'Open')]))); 
}
function operationsAlerts(){
 const rows=[];
 for(const x of loadCorrections.filter(r=>r.status==='pending'))rows.push({type:'Correction request',detail:opsName(x.requested_by)+' · '+x.load_id.slice(0,8)+' · '+(x.reason||''),at:x.created_at,target:'load'});
 for(const x of closings.filter(r=>r.review_status==='review_required'))rows.push({type:'Closing review',detail:gameName(x.game_id)+' · '+(x.review_reason||'Owner review required'),at:x.created_at,target:'backend'});
 for(const x of cashouts.filter(r=>r.review_status==='review_required'))rows.push({type:'Cash-out review',detail:playerName(x.player_id)+' · '+(x.review_reason||'Owner review required'),at:x.created_at,target:'cashout'});
 for(const x of latestSettlements(reconciliations).filter(r=>['mismatch','stale'].includes(r.review_status)))rows.push({type:'Payment settlement',detail:(providers.find(p=>p.id===x.provider_id)?.company||'Merchant')+' · '+x.review_status+' · '+(x.review_reason||'Investigate settlement difference'),at:x.created_at,target:'payments'});
 if(owner())for(const x of balanceAlertRows().filter(r=>r.low))rows.push({type:'Low balance',detail:x.g.name+' · '+fmt(x.value)+' pts (threshold '+fmt(x.limit.threshold)+')',at:operationsContext?.server_now,target:'balance-alerts'});
 for(const x of checklistRows().filter(r=>r.kind==='attention'&&['backend','payments'].includes(r.target)))rows.push({type:'Closing checklist',detail:x.name+' · '+x.state,at:operationsContext?.cutoff,target:'checklist'});
 return rows.sort((a,b)=>Date.parse(b.at||0)-Date.parse(a.at||0));
}
function operationsNotificationsPage(){
 if(!manager())return panel('Notifications','Manager/Owner access required.');
 const rows=operationsAlerts();
 return panel('Central Notification Center','<p class="muted">Current actionable alerts from actual workflow status. Resolving the source record clears its alert; opening an alert does not approve or change it. No external email or push notifications.</p><div class="grid">'+metric('Open alerts',rows.length)+'</div>'+tbl(['Date','Category','Details','Action'],rows.map(x=>[esc(opsTime(x.at)),esc(x.type),esc(x.detail),opsLink(x.target,'Open section')])));
}
function operationsQuickLinks(){
 if(!manager())return '';
 return panel('Operations Center','<div class="actions">'+opsLink('shifts','Loader Shifts ('+loaderShifts.filter(s=>!s.ended_at).length+' open)')+opsLink('notifications','Notifications ('+operationsAlerts().length+')')+opsLink('checklist','Daily Closing Checklist')+opsLink('corrections','Correction Monitoring')+'</div>');
}
let correctionScope='',correctionRange={from:'',to:'',worker:''};
function syncCorrectionScope(){const scope=(workspace?.id||'')+':'+(user?.id||'');if(scope!==correctionScope){correctionScope=scope;correctionRange={from:'',to:'',worker:''}}}
function correctionEvents(range=correctionRange){
 const ls=new Map(loads.map(r=>[r.id,r])),cs=new Map(cashouts.map(r=>[r.id,r]));
 const rows=[...loadAudit.map(r=>({at:r.created_at,kind:'Load correction',ticket:r.load_id,worker:ls.get(r.load_id)?.created_by,actor:r.actor_id,reason:r.reason,status:'Applied'})),...cashoutAudit.filter(r=>r.action==='corrected').map(r=>({at:r.created_at,kind:'Cash-out correction',ticket:r.cashout_id,worker:cs.get(r.cashout_id)?.created_by,actor:r.actor_id,reason:r.reason,status:'Applied; review workflow'})),...loadCorrections.map(r=>({at:r.created_at,kind:'Correction request',ticket:r.load_id,worker:ls.get(r.load_id)?.created_by||r.requested_by,actor:r.requested_by,reason:r.reason,status:r.status,reviewer:r.reviewed_by,reviewNote:r.review_note}))];
 return rows.filter(r=>withinExpenseRange(loaderLocalDate(r.at),range)&&(!range.worker||r.worker===range.worker)&&(!multiContext.enabled||!range.page||((r.kind==='Cash-out correction'?cs.get(r.ticket):ls.get(r.ticket))?.page_id===range.page))).sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
}
function correctionMonitoringContent(){
 if(correctionRange.from&&correctionRange.to&&correctionRange.from>correctionRange.to)return '<p style="color:#f87171">Invalid date range.</p>';
 const events=correctionEvents(),roster=opsRoster().filter(r=>!correctionRange.worker||r.worker_id===correctionRange.worker);
 const summary=roster.map(r=>{const a=events.filter(e=>e.worker===r.worker_id),applied=a.filter(e=>e.kind!=='Correction request'),requests=a.filter(e=>e.kind==='Correction request');return [esc(r.login_label),new Set(applied.map(x=>x.kind+':'+x.ticket)).size,applied.length,requests.filter(x=>x.status==='pending').length,requests.filter(x=>x.status==='approved').length,requests.filter(x=>x.status==='rejected').length]});
 return '<p class="muted">Attribution is to the original ticket creator, not necessarily the person who made a mistake. Date filters use correction/request creation dates. A correction request and its applied audit event are separate, not two corrected tickets.</p>'+tbl(['Loader','Unique corrected tickets','Applied audit events','Pending requests','Approved requests','Rejected requests'],summary)+panel('Correction Activity',tbl(['Date','Type','Ticket','Original Loader / creator','Actor','Status','Reason / review'],events.map(e=>[esc(opsTime(e.at)),esc(e.kind),esc(e.ticket),esc(e.worker?opsName(e.worker):'Unknown'),esc(workerName(e.actor)),esc(e.status),esc(e.reason||'—')+(e.reviewer?' · Reviewed by '+esc(workerName(e.reviewer))+' · '+esc(e.reviewNote||''):'')])));
}
function correctionMonitoringPage(){
 if(!manager())return panel('Correction Monitoring','Manager/Owner access required.');
 syncCorrectionScope();
 return panel('Correction Monitoring',(role==='manager'?'<div class="actions">'+opsLink('load','Load Reviews')+opsLink('cashout','Cash-Out Reviews')+'</div>':'')+'<label class="field">Loader<select data-correction-filter="worker"><option value="">All creators / Loaders</option>'+opsRoster().map(r=>'<option value="'+esc(r.worker_id)+'" '+(r.worker_id===correctionRange.worker?'selected':'')+'>'+esc(r.login_label)+'</option>').join('')+'</select></label>'+(multiContext.enabled?'<label class="field">Business Page<select data-correction-filter="page">'+selectedOptions(businessPages,'All Pages',p=>p.name,correctionRange.page||'')+'</select></label>':'')+dateRangeInputs('data-correction-filter',correctionRange)+'<div id="correction-monitor-results">'+correctionMonitoringContent()+'</div>');
}
document.addEventListener('change',e=>{const k=e.target.dataset?.correctionFilter;if(!manager()||!['worker','from','to','page'].includes(k))return;correctionRange[k]=e.target.value;const el=document.getElementById('correction-monitor-results');if(el)el.innerHTML=correctionMonitoringContent()});
function managerPerformancePanel(){if(!manager())return '';syncLoaderScope();return panel('Loader-wise Performance','<p class="muted">Only Loader accounts are included. Select a date period and click a Loader name for ticket history. Periods follow workspace business dates, starting at the configured closing cutoff; week starts Monday.</p><label class="field">Performance period<select data-loader-filter="preset">'+[['all','All time'],['day','Today'],['week','This week'],['month','This month'],['custom','Custom date range']].map(([v,l])=>'<option value="'+v+'" '+(loaderFilter.preset===v?'selected':'')+'>'+l+'</option>').join('')+'</select></label><div id="loader-custom-range" '+(loaderFilter.preset==='custom'?'':'hidden')+'>'+dateRangeInputs('data-loader-filter',loaderFilter)+'</div><div id="loader-performance-content">'+loaderPortfolioContent()+'</div>')}
function renderLoaderPerformance(){const el=document.getElementById('loader-performance-content'),range=document.getElementById('loader-custom-range');if(range)range.hidden=loaderFilter.preset!=='custom';if(el&&manager())el.innerHTML=loaderPortfolioContent()}
document.addEventListener('change',e=>{const field=e.target.dataset.loaderFilter;if(!manager()||!['preset','from','to'].includes(field))return;loaderFilter[field]=e.target.value;renderLoaderPerformance()});
document.addEventListener('click',e=>{if(!manager())return;const button=e.target.closest('[data-loader-portfolio]');if(button&&loaderPerformance.some(x=>x.worker_id===button.dataset.loaderPortfolio&&x.role_label==='worker')){selectedLoaderId=button.dataset.loaderPortfolio;renderLoaderPerformance()}else if(e.target.closest('[data-action="back-loader-list"]')){selectedLoaderId=null;renderLoaderPerformance()}});
function reportsPage(){if(!owner())return panel('Reports','Owner access required.');
 const all=[['day','Daily'],['week','Weekly (Monday start)'],['month','Monthly']];
 const reports=all.map(([bucket,title])=>panel(title+' Financial Report',tbl(
 ['Period','Loads','Payments','Incoming Fees','Loaded Points','Bonus','Player Received','Owner Cash-Out Fees','Player Cash-Out Fees','Processor Debit','Reload Cost','Gross Profit','Other Expenses','Paid Other Expenses','Unpaid Other Expenses','Net Point Cost','Est. Net Profit','Cash Flow'],
 (reportSummaries[bucket]||[]).map(x=>[esc(x.period_label),x.loads_count,money(x.gross),money(x.provider_fees),fmt(x.points),fmt(x.bonus_points),
 money(x.cashouts_paid),money(x.cashout_owner_fees),money(x.cashout_player_fees),money(x.cashout_processor_debit),money(x.reload_cost),money(expenseGrossProfit(x)),money(x.expense_cost),money(expensePaidForBucket(x.period_label,bucket)),money(expenseUnpaidForBucket(x.period_label,bucket)),money(x.estimated_point_cost),money(x.estimated_margin),money(x.cash_flow)])))).join('');
 const worker=managerPerformancePanel();
 return panel('CSV Exports · Full Transaction History','<p class="muted">Exports fetch all permitted records directly from the database in pages, beyond the dashboard preview limit.</p><label class="field">Export dataset<select id="export-dataset"><option value="loads">Loads</option><option value="cashouts">Cash Outs</option><option value="players">Player Wallets</option><option value="closings">Backend Closings</option><option value="reloads">Backend Reloads</option><option value="payment_reconciliations">Payment Reconciliations</option><option value="expenses">Other Expenses (no receipt file content)</option><option value="expense_audit">Expense Change History</option><option value="load_correction_audit">Load Correction Audit</option><option value="cashout_audit">Cash-Out Audit</option><option value="closing_audit">Closing Review Audit</option></select></label><button type="button" data-action="export-csv" class="primary">Export All Rows to CSV</button>')+
 expensePeriodPanel()+reports+worker+'<p class="muted">Financial periods follow the configured closing cutoff and workspace timezone: '+esc(workspace.closing_timezone||'UTC')+'. Estimated margin is not an audited profit statement.</p>';
}


const EXPENSE_FIELDS='id,workspace_id,description,category,amount,expense_date,payment_status,payment_date,payment_method,vendor,notes,receipt_name,receipt_mime,created_by,created_at,updated_at,voided_at,voided_by,void_reason,due_date,page_id';
const EXPENSE_CATEGORIES=["Rent/Lease","Marketing","Software/Subscriptions","Internet/Phone","Utilities","Office Supplies","Payroll/Contractors","Professional Services","Shipping/Delivery","Repairs/Maintenance","Taxes/Licenses","Other"];
let expenseEditId=null,expensePeriod={from:'',to:''},expenseFilters={from:'',to:'',category:'',status:''};
function localExpenseDate(){const f=new Intl.DateTimeFormat('en-US',{timeZone:workspace?.closing_timezone||'UTC',year:'numeric',month:'2-digit',day:'2-digit'});const p=Object.fromEntries(f.formatToParts(new Date()).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day}
const withinExpenseRange=(d,r)=>!!d&&(!r.from||d>=r.from)&&(!r.to||d<=r.to);
const activeBusinessExpenses=()=>expenses.filter(x=>!x.voided_at);
const expenseGrossProfit=x=>Number(x.gross||0)-Number(x.estimated_point_cost||0)-Number(x.cashout_processor_debit||0)+Number(x.cashout_owner_fees||0);
function expenseBreakdown(range={from:'',to:''}){const rows=(reportSummaries.day||[]).filter(x=>withinExpenseRange(x.period_label,range)),active=activeBusinessExpenses(),cost=active.filter(e=>withinExpenseRange(e.expense_date,range)),paid=active.filter(e=>e.payment_status==='paid'&&withinExpenseRange(e.payment_date,range)),unpaid=cost.filter(e=>e.payment_status==='unpaid');return {grossProfit:sum(rows,expenseGrossProfit),fees:sum(rows,x=>Number(x.provider_fees||0)+Number(x.cashout_owner_fees||0)),cost:sum(rows,x=>x.expense_cost),paid:sum(paid,x=>x.amount),unpaid:sum(unpaid,x=>x.amount),net:sum(rows,x=>x.estimated_margin),cash:sum(rows,x=>x.cash_flow),categories:EXPENSE_CATEGORIES.map(c=>[c,sum(cost.filter(e=>e.category===c),e=>e.amount)]).filter(x=>x[1]>0)}}
function dateRangeInputs(attr,range){return '<div style="display:flex;gap:12px;flex-wrap:wrap;margin:10px 0"><label class="field" style="flex:1;min-width:140px">From<input type="date" '+attr+'="from" value="'+esc(range.from)+'"></label><label class="field" style="flex:1;min-width:140px">To<input type="date" '+attr+'="to" value="'+esc(range.to)+'"></label></div>'}
function expenseSummaryContent(){if(expensePeriod.from&&expensePeriod.to&&expensePeriod.from>expensePeriod.to)return '<p style="color:#f87171">Start date must not be after end date.</p>';const b=expenseBreakdown(expensePeriod);return '<div class="grid">'+metric('Gross Profit (before fees & Other Expenses)',money(b.grossProfit))+metric('Existing Processing Fees',money(b.fees))+metric('Other Expenses (expense date)',money(b.cost))+metric('Estimated Net Profit (after expenses)',money(b.net))+metric('Other Expenses Paid (payment date)',money(b.paid))+metric('Unpaid Expenses (currently unpaid)',money(b.unpaid))+metric('Cash Flow (not profit or cash balance)',money(b.cash))+'</div><h3>Expense Breakdown by Category</h3>'+tbl(['Category','Other Expenses'],b.categories.map(([c,v])=>[esc(c),money(v)]))+'<p class="muted">Gross profit = received payments minus net point cost and gross cash-outs. Existing fees = incoming fees + owner-paid cash-out fees. Net profit uses the existing estimated margin, less other expenses once. Cash flow deducts only paid expenses in their payment period. Transactions are assigned to workspace business dates using the configured closing cutoff; expense and payment dates remain the business dates entered.</p>'}
function expensePeriodPanel(){if(!owner())return '';return panel('Other Expenses · Profit & Cash', '<p class="muted">Choose the reporting date range, or leave blank for all records.</p>'+dateRangeInputs('data-expense-period',expensePeriod)+'<div id="expense-period-content">'+expenseSummaryContent()+'</div>')}
function expenseBucket(d,b){if(!d)return '';if(b==='month')return d.slice(0,7)+'-01';if(b==='week'){const dt=new Date(d+'T00:00:00Z');dt.setUTCDate(dt.getUTCDate()-((dt.getUTCDay()+6)%7));return dt.toISOString().slice(0,10)}return d}
function expensePaidForBucket(label,b){return sum(activeBusinessExpenses().filter(e=>e.payment_status==='paid'&&expenseBucket(e.payment_date,b)===label),e=>e.amount)}
function expenseUnpaidForBucket(label,b){return sum(activeBusinessExpenses().filter(e=>e.payment_status==='unpaid'&&expenseBucket(e.expense_date,b)===label),e=>e.amount)}
function expenseOption(v,selected){return '<option value="'+esc(v)+'" '+(v===selected?'selected':'')+'>'+esc(v)+'</option>'}
function expenseForm(){const old=expenses.find(x=>x.id===expenseEditId&&!x.voided_at),e=old||{},today=localExpenseDate(),paid=(e.payment_status||'paid')==='paid';const methodOptions=[...new Set(['Cash','Bank transfer','Credit / Debit card','Other',...activeProviders().map(p=>p.company+' / '+paymentMethodLabel(p.method)),...(e.payment_method?[e.payment_method]:[])])];
return panel(old?'Edit Other Business Expense':'Record Other Business Expense','<p class="muted">Business operating expenses only. Do not re-enter inventory purchases, payment processing fees, commissions or cash-outs already recorded elsewhere. Personal costs are not eligible.</p><form id="expense" class="stack"><input type="hidden" name="expense_id" value="'+esc(old?.id||crypto.randomUUID())+'"><input type="hidden" name="editing" value="'+(old?'yes':'no')+'"><input type="hidden" name="version" value="'+esc(old?.updated_at||'')+'">'+expensePageField(e.page_id)+fld('description','Expense name / description','text','maxlength="500" value="'+esc(e.description||'')+'"')+'<label class="field">Category<select name="category" required>'+EXPENSE_CATEGORIES.map(c=>expenseOption(c,e.category||'Other')).join('')+'</select></label>'+fld('amount','Amount ($)','number','min="0.01" max="999999999999.99" step="0.01" value="'+esc(e.amount??'')+'"')+fld('expense_date','Expense date (profit reporting)','date','max="'+today+'" value="'+esc(e.expense_date||today)+'"')+'<label class="field">Due date (optional)<input name="due_date" type="date" value="'+esc(e.due_date||'')+'"></label><label class="field">Payment status<select name="payment_status"><option value="paid" '+(paid?'selected':'')+'>Paid</option><option value="unpaid" '+(!paid?'selected':'')+'>Unpaid</option></select></label><label class="field">Payment date (cash flow)<input type="date" name="payment_date" max="'+today+'" value="'+esc(e.payment_date||(old?'':today))+'" '+(paid?'required':'disabled')+'></label><label class="field">Payment method / account<input name="payment_method" maxlength="250" list="expense-methods" value="'+esc(e.payment_method||'')+'" '+(paid?'required':'')+' placeholder="Choose or enter a method"></label><datalist id="expense-methods">'+methodOptions.map(v=>'<option value="'+esc(v)+'">').join('')+'</datalist><label class="field">Vendor / payee (optional)<input name="vendor" maxlength="250" value="'+esc(e.vendor||'')+'"></label><label class="field">Notes (optional)<textarea name="notes" maxlength="5000" rows="3">'+esc(e.notes||'')+'</textarea></label><label class="field">Receipt / invoice (optional)<input name="receipt" type="file" accept="application/pdf,image/png,image/jpeg,image/webp"><small class="muted">PDF, PNG, JPG or WebP · up to 2 MB · private to the Owner</small></label>'+(e.receipt_name?'<p class="muted">Current receipt: '+esc(e.receipt_name)+'</p><label><input type="checkbox" name="remove_receipt" style="width:auto"> Remove existing receipt</label>':'')+'<label><input required type="checkbox" name="business_confirm" style="width:auto"> I confirm this is a business expense not already recorded as inventory cost, fees, commissions or payouts.</label><div class="actions"><button class="primary" type="submit">'+(old?'Save Expense Changes':'Save Expense')+'</button>'+(old?'<button type="button" class="ghost" data-action="cancel-expense-edit">Cancel</button>':'')+'</div><p id="expense-form-error" role="alert" class="muted"></p></form>')}
function expenseHistoryRows(){const r=expenseFilters;if(r.from&&r.to&&r.from>r.to)return '<p style="color:#f87171">Start date must not be after end date.</p>';return tbl(['Expense date','Expense','Category','Amount','Status','Due date','Payment date','Details'],expenses.filter(e=>withinExpenseRange(e.expense_date,r)&&(!r.category||e.category===r.category)&&(!r.status||(e.voided_at?'voided':e.payment_status)===r.status)).sort((a,b)=>b.expense_date.localeCompare(a.expense_date)||b.created_at.localeCompare(a.created_at)).map(e=>[esc(e.expense_date),esc(e.description),esc(e.category),money(e.amount),e.voided_at?'<span class="pill" style="color:#f87171">Voided</span>':'<span class="pill" style="color:'+(e.payment_status==='paid'?'#4ade80':'#fbbf24')+'">'+esc(e.payment_status==='paid'?'Paid':'Unpaid')+'</span>',esc(e.due_date||'—'),esc(e.payment_date||'—'),'<details><summary>View details</summary><div style="min-width:210px;white-space:normal"><p>Vendor: '+esc(e.vendor||'—')+'</p><p>Method: '+esc(e.payment_method||'—')+'</p><p>Notes: '+esc(e.notes||'—')+'</p><p>Recorded: '+date(e.created_at)+' · '+esc(workerName(e.created_by))+'</p>'+(e.voided_at?'<p>Void reason: '+esc(e.void_reason)+' · '+date(e.voided_at)+'</p>':'')+(e.receipt_name?'<button type="button" class="ghost" data-expense-receipt="'+esc(e.id)+'">Download '+esc(e.receipt_name)+'</button>':'<p>No attachment</p>')+'<button type="button" class="ghost" data-expense-audit="'+esc(e.id)+'">View Change History</button><div id="expense-audit-'+esc(e.id)+'"></div>'+(role==='owner'&&!e.voided_at?'<button type="button" class="ghost" data-expense-edit="'+esc(e.id)+'">Edit</button><form id="expense-void" class="stack"><input type="hidden" name="expense_id" value="'+esc(e.id)+'"><input type="hidden" name="version" value="'+esc(e.updated_at)+'"><label class="field">Void reason<input name="reason" required minlength="3" maxlength="500"></label><button type="submit" class="ghost" style="color:#f87171">Void expense</button><p class="muted">Only void an incorrect record; this does not issue a refund.</p></form>':'')+'</div></details>']))}
function cashoutFeeExpensePanel(){
 if(!owner())return '';
 const rows=cashouts.filter(x=>x.fee_bearer==='owner'&&Number(x.owner_fee)>0);
 return panel('Owner-Paid Cash-Out Fees','<p class="muted">Actual recorded owner-paid processing fees, including historical tickets. These amounts are already included in processor debits and financial reports; do not enter them again as Other Expenses.</p><div class="grid">'+metric('Total owner-paid fees',money(sum(rows,x=>x.owner_fee)))+'</div>'+tbl(['Date','Ticket','Player','Merchant','Fee paid by','Fee expense'],rows.map(x=>[date(x.created_at),esc(x.id.slice(0,8)),esc(playerName(x.player_id)),providerLabel(x.provider_id),'Owner',money(x.owner_fee)])));
}
function expensesPage(){if(!owner())return panel('Other Expenses','Owner access required.');return expensePeriodPanel()+cashoutFeeExpensePanel()+expenseForm()+panel('Expense History','<p class="muted">Filter by expense date. Voided records remain in history but are excluded from totals.</p>'+dateRangeInputs('data-expense-filter',expenseFilters)+'<div class="two"><label class="field">Category<select data-expense-filter="category"><option value="">All categories</option>'+EXPENSE_CATEGORIES.map(c=>expenseOption(c,expenseFilters.category)).join('')+'</select></label><label class="field">Status<select data-expense-filter="status"><option value="">All statuses</option>'+['paid','unpaid','voided'].map(c=>'<option value="'+c+'" '+(expenseFilters.status===c?'selected':'')+'>'+c[0].toUpperCase()+c.slice(1)+'</option>').join('')+'</select></label></div><div id="expense-history-results">'+expenseHistoryRows()+'</div>')}
async function readExpenseReceipt(file){if(!file?.size)return null;if(file.size>2*1024*1024)throw Error('Receipt must be 2 MB or smaller.');const mime=file.type;if(!['application/pdf','image/png','image/jpeg','image/webp'].includes(mime))throw Error('Select a PDF, PNG, JPG or WebP receipt.');const b=new Uint8Array(await file.slice(0,12).arrayBuffer());const ascii=String.fromCharCode(...b);if(!((mime==='application/pdf'&&ascii.startsWith('%PDF-'))||(mime==='image/png'&&b[0]===137&&ascii.slice(1,4)==='PNG')||(mime==='image/jpeg'&&b[0]===255&&b[1]===216&&b[2]===255)||(mime==='image/webp'&&ascii.startsWith('RIFF')&&ascii.slice(8,12)==='WEBP')))throw Error('File content does not match its receipt format.');const result=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(Error('Could not read receipt.'));r.readAsDataURL(file)});return {receipt_name:file.name.slice(0,255),receipt_mime:mime,receipt_base64:String(result).split(',')[1]}}
async function saveExpenseForm(d){if(!owner())throw Error('Owner access required');if(!d.business_confirm)throw Error('Confirm this is a qualifying business expense.');const editing=d.editing==='yes';if(editing&&role!=='owner')throw Error('Owner only');const amount=Number(d.amount);if(!Number.isFinite(amount)||amount<=0||Math.round(amount*100)/100!==amount)throw Error('Enter a positive amount with at most two decimals.');const paid=d.payment_status==='paid';if(!d.expense_date||d.expense_date>localExpenseDate()||!d.description.trim()||!EXPENSE_CATEGORIES.includes(d.category))throw Error('Enter a valid expense date, description and category.');if(paid&&(!d.payment_date||d.payment_date>localExpenseDate()||!d.payment_method.trim()))throw Error('Paid expenses need a valid payment date and payment method.');const row={description:d.description.trim(),category:d.category,amount,...(multiContext.enabled?{page_id:d.page_id||null}:{}),expense_date:d.expense_date,due_date:d.due_date||null,payment_status:d.payment_status,payment_date:paid?d.payment_date:null,payment_method:d.payment_method.trim()||null,vendor:d.vendor.trim()||null,notes:d.notes.trim()||null};const receipt=await readExpenseReceipt(d.receipt);if(receipt)Object.assign(row,receipt);else if(d.remove_receipt)Object.assign(row,{receipt_name:null,receipt_mime:null,receipt_base64:null});const r=editing?await sb.from('expenses').update(row).eq('workspace_id',workspace.id).eq('id',d.expense_id).eq('updated_at',d.version).is('voided_at',null).select('id').maybeSingle():await sb.from('expenses').insert({...row,id:d.expense_id,workspace_id:workspace.id,created_by:user.id}).select('id').single();if(r.error)throw r.error;if(!r.data)throw Error('Expense changed in another session. Refresh and retry.');expenseEditId=null;await completeSave(editing?'Expense Updated Successfully':'Expense Saved Successfully',money(amount)+' · '+d.category+' · '+(paid?'Paid':'Unpaid'))}
async function voidExpense(d){if(role!=='owner')throw Error('Owner only');const wid=workspace.id,uid=user.id;if(!d.reason||d.reason.trim().length<3)throw Error('Enter a void reason.');const r=await sb.from('expenses').update({voided_at:new Date().toISOString(),void_reason:d.reason.trim()}).eq('workspace_id',workspace.id).eq('id',d.expense_id).eq('updated_at',d.version).is('voided_at',null).select('id,voided_at,void_reason,voided_by,updated_at').maybeSingle();if(r.error)throw r.error;if(!r.data)throw Error('Expense already changed. Sync and retry.');if(workspace?.id!==wid||user?.id!==uid)return;const row=expenses.find(x=>x.id===d.expense_id);if(row)Object.assign(row,r.data);if(expenseEditId===d.expense_id)expenseEditId=null;showLiveToast('Expense voided. History preserved.');try{render({live:true})}catch(err){console.warn('Expense void saved; UI sync pending',err)}requestLiveRefresh()}
async function downloadExpenseReceipt(id){if(!owner())throw Error('Owner access required');const r=await sb.from('expenses').select('receipt_name,receipt_mime,receipt_base64').eq('workspace_id',workspace.id).eq('id',id).single();if(r.error)throw r.error;const e=r.data;if(!e?.receipt_base64)throw Error('No receipt available.');const bytes=Uint8Array.from(atob(e.receipt_base64),c=>c.charCodeAt(0)),url=URL.createObjectURL(new Blob([bytes],{type:e.receipt_mime}));const a=document.createElement('a');a.href=url;a.download=e.receipt_name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
async function showExpenseAudit(id){if(!owner())throw Error('Owner access required');const r=await sb.from('expense_audit').select('action,actor_id,created_at,old_record,new_record').eq('workspace_id',workspace.id).eq('expense_id',id).order('created_at',{ascending:false}).limit(1000);if(r.error)throw r.error;const t=document.getElementById('expense-audit-'+id);if(!t)return;t.innerHTML=(r.data||[]).map(x=>'<details><summary>'+esc(x.action)+' · '+date(x.created_at)+' · '+esc(workerName(x.actor_id))+'</summary><p>Before: '+esc(x.old_record?JSON.stringify(x.old_record,null,2):'—')+'</p><p>After: '+esc(JSON.stringify(x.new_record,null,2))+'</p></details>').join('')||'<p>No changes recorded.</p>'}
document.addEventListener('change',e=>{const el=e.target;if(el.dataset.expensePeriod){expensePeriod[el.dataset.expensePeriod]=el.value;const t=document.getElementById('expense-period-content');if(t)t.innerHTML=expenseSummaryContent()}if(el.dataset.expenseFilter){expenseFilters[el.dataset.expenseFilter]=el.value;const t=document.getElementById('expense-history-results');if(t)t.innerHTML=expenseHistoryRows()}if(el.name==='payment_status'&&el.form?.id==='expense'){const paid=el.value==='paid';el.form.elements.payment_date.disabled=!paid;el.form.elements.payment_date.required=paid;el.form.elements.payment_method.required=paid;if(!paid)el.form.elements.payment_date.value='';else if(!el.form.elements.payment_date.value)el.form.elements.payment_date.value=localExpenseDate()}});
document.addEventListener('click',async e=>{const edit=e.target.closest('[data-expense-edit]'),receipt=e.target.closest('[data-expense-receipt]'),audit=e.target.closest('[data-expense-audit]');if(edit&&role==='owner'){expenseEditId=edit.dataset.expenseEdit;render();document.getElementById('expense')?.scrollIntoView({behavior:'smooth'});return}if(e.target.closest('[data-action="cancel-expense-edit"]')){expenseEditId=null;render();return}try{if(receipt)await downloadExpenseReceipt(receipt.dataset.expenseReceipt);if(audit)await showExpenseAudit(audit.dataset.expenseAudit)}catch(err){message(err.message||String(err))}});

const standardPaymentMethods=['Cash App','Chime','Apple Pay','Google Pay','Crypto Payment','Card Payment','PayPal','Zelle'];
function paymentMethodKey(s){const v=String(s||'').trim().toLowerCase().replace(/[\s_-]+/g,'');const known={cashapp:'cash app',chime:'chime',applepay:'apple pay',googlepay:'google pay',crypto:'crypto payment',cryptopayment:'crypto payment',card:'card payment',cardpayment:'card payment',paypal:'paypal',zelle:'zelle'};return Object.hasOwn(known,v)?known[v]:String(s||'').trim().toLowerCase().replace(/\s+/g,' ')}
function paymentMethodLabel(s){return standardPaymentMethods.find(x=>paymentMethodKey(x)===paymentMethodKey(s))||s}
function paymentMethodChip(name,checked=false){return '<label style="display:inline-flex;align-items:center;gap:7px;padding:8px 12px;border:1px solid #64748b;border-radius:10px;cursor:pointer"><input type="checkbox" name="methods" value="'+esc(name)+'" '+(checked?'checked':'')+' style="width:auto;min-width:0;margin:0"> '+esc(paymentMethodLabel(name))+'</label>'}
function methodPicker(){const all=new Map();[...standardPaymentMethods,...activeProviders().map(p=>p.method)].forEach(x=>{const k=paymentMethodKey(x);if(!all.has(k))all.set(k,paymentMethodLabel(x))});return '<fieldset style="min-width:0;border:0;margin:0;padding:0"><legend style="margin-bottom:9px">Payment methods (select one or more)</legend><div class="method-chips" style="display:flex;flex-wrap:wrap;gap:8px">'+[...all.values()].map(x=>paymentMethodChip(x)).join('')+'</div><div style="display:flex;align-items:end;gap:8px;margin-top:10px"><label class="field" style="flex:1">Other wallet / custom method<input name="custom_method" maxlength="80" placeholder="Type a custom method"></label><button type="button" class="ghost" data-action="add-custom-method">Add</button></div></fieldset>'}
function merchantCompanyField(id){return '<label class="field">Company<input name="company" maxlength="100" list="'+id+'" placeholder="Choose an existing company or enter a new one" required></label><datalist id="'+id+'">'+[...new Set(activeProviders().map(p=>p.company))].map(x=>'<option value="'+esc(x)+'"></option>').join('')+'</datalist>'}
function groupProviders(list){const groups=new Map();for(const p of list){const k=String(p.company).trim().toLowerCase();if(!groups.has(k))groups.set(k,{company:p.company,methods:[]});groups.get(k).methods.push(p)}return [...groups.values()].sort((a,b)=>a.company.localeCompare(b.company))}
function groupedMerchantCards(list,section){return groupProviders(list).map(group=>'<details data-live-key="merchant:'+esc(companyKey(group.company))+'" class="card" style="margin-bottom:8px"><summary>'+companyLabel(group.company)+' · '+group.methods.length+' payment method'+(group.methods.length===1?'':'s')+'</summary>'+group.methods.map(p=>section(p)).join('')+'</details>').join('')}
function cashoutMerchantSettings(){if(role!=='owner')return '';const fields=(p={})=>fld('cashout_rate','Cash-out fee (%)','number','min="0" max="100" step="0.001" value="'+esc(p.cashout_rate??'')+'"')+fld('cashout_fixed','Fixed cash-out fee ($)','number','min="0" step="0.01" value="'+esc(p.cashout_fixed_fee??0)+'"');return panel('Cash-Out Payment Methods & Fees','<p class="muted">Each company can offer multiple payment methods. Cash-out fees are independent of receiving fees. Configure individual methods below or select several methods with the same fee.</p>'+groupedMerchantCards(activeProviders(),p=>'<details style="margin:10px 0"><summary>'+esc(paymentMethodLabel(p.method))+' · '+(p.cashout_rate==null?'Not configured':fmt(p.cashout_rate)+'% + '+money(p.cashout_fixed_fee))+'</summary><form id="cashout-merchant" class="stack"><input type="hidden" name="provider_id" value="'+esc(p.id)+'">'+fields(p)+'<button class="primary">Save Method Fee</button></form>'+archiveResourceButton('processor',p.id)+'</details>')+'<h3>Add / Update Cash-Out Payment Methods</h3><form id="cashout-merchant-bulk" class="stack">'+merchantCompanyField('cashout-company-list')+logoField('Company logo (optional)')+methodPicker()+'<p class="muted">The fees below apply to all selected methods. You can edit each method separately after saving.</p>'+fields()+'<button class="primary">Save Cash-Out Methods</button></form>')}
function receivingMerchantSettings(){const fields=(p={})=>fld('rate','Receiving fee (%)','number','min="0" max="100" step="0.001" value="'+esc(p.rate??'')+'"')+fld('fixed_fee','Fixed receiving fee ($)','number','min="0" step="0.01" value="'+esc(p.fixed_fee??0)+'"');return panel('Receiving Payment Providers','<p class="muted">Add multiple wallets under the same payment company, then edit each method separately.</p>'+groupedMerchantCards(activeProviders().filter(p=>p.receive_enabled!==false),p=>'<details style="margin:10px 0"><summary>'+esc(paymentMethodLabel(p.method))+' · '+fmt(p.rate)+'% + '+money(p.fixed_fee)+'</summary><form id="receive-merchant" class="stack"><input type="hidden" name="company" value="'+esc(p.company)+'"><input type="hidden" name="methods" value="'+esc(p.method)+'">'+fields(p)+'<button class="primary">Save Method Fee</button></form>'+archiveResourceButton('processor',p.id)+'</details>')+'<h3>Add / Update Receiving Payment Methods</h3><form id="provider" class="stack">'+merchantCompanyField('receive-company-list')+logoField('Company logo (optional)')+methodPicker()+'<p class="muted">The fees below apply to all selected methods. You can edit each method separately after saving.</p>'+fields()+'<button class="primary">Save Receiving Methods</button></form>')}
let liveToastTimer=null;
function showLiveToast(text,error=false){
 let el=document.getElementById('live-toast');if(!el){el=document.createElement('div');el.id='live-toast';el.setAttribute('role','status');el.setAttribute('aria-live','polite');el.style.cssText='position:fixed;bottom:20px;right:20px;max-width:min(380px,calc(100vw - 40px));z-index:10000;border:1px solid;border-radius:12px;padding:12px 16px;background:#131d30;color:#eaf2ff;box-shadow:0 8px 24px #0005;font-size:.9rem;pointer-events:none';document.body.appendChild(el)}
 el.style.borderColor=error?'#f87171':'#4ade80';el.textContent=text;el.hidden=false;clearTimeout(liveToastTimer);liveToastTimer=setTimeout(()=>{el.hidden=true},5500);
}
function activeGames(){return games.filter(g=>!g.deleted_at)}
function activeProviders(){return providers.filter(p=>!p.deleted_at)}
function correctionGames(id){return games.filter(g=>!g.deleted_at||g.id===id)}
function correctionProviders(id){return providers.filter(p=>(!p.deleted_at&&p.receive_enabled!==false)||p.id===id)}
function archiveResourceButton(kind,id){return '<button type="button" class="ghost" style="color:#f87171" data-archive-kind="'+esc(kind)+'" data-archive-id="'+esc(id)+'">Delete</button>'}
function archivedResourcesPanel(){return panel('Archived Backends & Payment Processors','<p class="muted">Read-only historical records. Archived resources cannot be selected for new tickets or new closing entries. Historical transactions, receipts and accounting remain linked to their original records.</p>'+tbl(['Type','Name','Archived at'],[...games.filter(g=>g.deleted_at).map(g=>['Backend',esc(g.name),date(g.deleted_at)]),...providers.filter(p=>p.deleted_at).map(p=>['Payment processor',esc(p.company+' / '+paymentMethodLabel(p.method)),date(p.deleted_at)])]))}
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-archive-kind][data-archive-id]');if(!b)return;e.preventDefault();if(!owner()||!workspace||busy)return;
 const kind=b.dataset.archiveKind,id=b.dataset.archiveId,record=(kind==='backend'?games:providers).find(x=>x.id===id&&!x.deleted_at);
 if(!record)return;
 const name=kind==='backend'?record.name:record.company+' / '+paymentMethodLabel(record.method);
 if(!confirm('Delete '+name+'?\n\nThis archives the saved '+(kind==='backend'?'backend':'payment processor method')+' and removes it from new transaction and closing selections. Historical accounting, transactions, receipts and player records will remain intact. Complete any outstanding closing or settlement first.'))return;
 const wid=workspace.id,uid=user.id;mutationEpoch++;busy=true;b.disabled=true;
 try{const r=await sb.rpc('archive_workspace_resource',{p_workspace:wid,p_kind:kind,p_id:id});if(r.error)throw r.error;if(workspace?.id!==wid||user?.id!==uid)return;record.deleted_at=new Date().toISOString();showLiveToast('Archived successfully. Historical records are preserved.');try{render({live:true})}catch(err){console.warn('Archive saved; UI sync pending',err)}requestLiveRefresh()}
 catch(err){if(workspace?.id===wid&&user?.id===uid)showLiveToast(err.message||String(err),true)}
 finally{busy=false;if(b.isConnected)b.disabled=false;if(queuedRefresh)requestLiveRefresh()}
});
function settingsPage(){if(!owner())return panel('Settings','Owner access required.');return playerCreationSettingsPanel()+(role==='owner'?panel('Platform Cash-Out Settings',(()=>{const rule=cashoutRules[0]||{};return '<form id="cashout-rules" class="stack">'+fld('min_multiplier','Minimum multiplier','number','min="0" step="0.01" value="'+esc(rule.min_multiplier??3)+'"')+fld('max_points','Maximum points (0 = unlimited)','number','min="0" step="0.01" value="'+esc(rule.max_points??0)+'"')+'<label class="field">Fee paid by<select name="fee_bearer"><option value="player" '+(!['owner','both'].includes(rule.fee_bearer)?'selected':'')+'>Player</option><option value="owner" '+(rule.fee_bearer==='owner'?'selected':'')+'>Owner</option><option value="both" '+(rule.fee_bearer==='both'?'selected':'')+'>Both — select per ticket</option></select></label><button class="primary">Save Platform Rules</button></form>'})()):'')+cashoutMerchantSettings()+'<div class="two">'+panel('Add Backend','<form id="game" class="stack">'+fld('name','Backend name')+logoField('Game / backend logo (optional)')+fld('purchase_rate','Default purchase rate (%)','number','min="0" max="100" step="0.001"')+'<button class="primary">Save Backend</button></form>')+'</div>'+receivingMerchantSettings()+panel('Workspace Schedule','<p class="muted">Daily cutoff: <b>'+esc(workspace.closing_time||'11:00')+' ('+esc(workspace.closing_timezone||'UTC')+')</b>; 30-minute grace.</p>'+(role==='owner'?'<form id="cutoff" class="stack"><label class="field">Closing time<input type="time" name="cutoff" value="'+esc((workspace.closing_time||'11:00').slice(0,5))+'" required></label><label class="field">Time zone<select name="timezone">'+['UTC','Asia/Karachi','America/New_York','America/Chicago','America/Denver','America/Los_Angeles','Europe/London','Asia/Dubai'].map(t=>'<option value="'+t+'" '+((workspace.closing_timezone||'UTC')===t?'selected':'')+'>'+t+'</option>').join('')+'</select></label><button class="primary">Save Schedule</button></form>':''))+panel('Configured Backends',tbl(['Backend','Purchase Rate','Action'],activeGames().map(g=>[gamePortfolioLink(g.id,g.name),fmt(g.purchase_rate)+'%',archiveResourceButton('backend',g.id)])))+panel('Configured Receiving Providers',tbl(['Company','Method','Fee','Fixed','Action'],activeProviders().filter(p=>p.receive_enabled!==false).map(p=>[companyLabel(p.company),esc(paymentMethodLabel(p.method)),fmt(p.rate)+'%',money(p.fixed_fee),archiveResourceButton('processor',p.id)])))+archivedResourcesPanel()}
function teamPage(){if(role!=='owner')return panel('Team','Owner access required.');return panel('Create Manager or Loader','<p class="muted">Username or email-style login ID; no email will be sent. Share the initial password privately.</p><form id="team-create" class="stack">'+fld('login_id','Username or email-style ID')+'<label class="field">Role<select name="role"><option value="manager">Manager</option><option value="worker">Loader</option></select></label>'+fld('password','Initial password','password','minlength="12"')+'<button class="primary">Create account</button></form>')+panel('Manage Team',teamAccounts.map(a=>'<div class="card"><b>'+esc(a.login_id)+'</b> · '+esc(a.role)+' · '+(a.active?'Active':'Disabled')+'<form id="team-reset" class="stack"><input type="hidden" name="user_id" value="'+esc(a.user_id)+'">'+fld('password','New password','password','minlength="12"')+'<button>Reset password</button></form><form id="team-status"><input type="hidden" name="user_id" value="'+esc(a.user_id)+'"><input type="hidden" name="active" value="'+(!a.active)+'"><button>'+(a.active?'Disable':'Enable')+'</button></form></div>').join('')||'<p>No team accounts yet.</p>')}
let queuedRefresh=false;
const dirtyForms=new WeakSet();
function hasUnsavedForm(){return busy||Array.from(root.querySelectorAll('form')).some(f=>dirtyForms.has(f))}
window.addEventListener('beforeunload',e=>{if(workspace&&hasUnsavedForm()){e.preventDefault();e.returnValue=''}});
for(const event of ['input','change'])document.addEventListener(event,e=>{const form=e.target.closest?.('form');if(form&&root.contains(form)&&form.id!=='auth')dirtyForms.add(form)},true);
function requestLiveRefresh(){if(!workspace||!user)return;queuedRefresh=true;if(document.hidden||navigator.onLine===false||liveSyncTimer!==null)return;liveSyncTimer=setTimeout(runQueuedLiveRefresh,busy||refreshInFlight?750:180)}
let liveSyncTimer=null,revisionCheckBusy=false;
async function runQueuedLiveRefresh(){liveSyncTimer=null;if(!workspace||!user||document.hidden||navigator.onLine===false)return;if(busy||refreshInFlight){requestLiveRefresh();return}queuedRefresh=false;await refresh({automatic:true});if(queuedRefresh)requestLiveRefresh()}
async function subscribe(){const wid=workspace?.id,uid=user?.id;if(!wid||!uid)return;if(channel)await sb.removeChannel(channel);if(workspace?.id!==wid||user?.id!==uid)return;channel=sb.channel('workspace-'+wid).on('postgres_changes',{event:'*',schema:'public',table:'loads',filter:'workspace_id=eq.'+workspace.id},()=>requestLiveRefresh()).on('postgres_changes',{event:'*',schema:'public',table:'players',filter:'workspace_id=eq.'+workspace.id},()=>requestLiveRefresh()).on('postgres_changes',{event:'*',schema:'public',table:'cashouts',filter:'workspace_id=eq.'+workspace.id},()=>requestLiveRefresh()).on('postgres_changes',{event:'*',schema:'public',table:'cashout_notifications',filter:'workspace_id=eq.'+workspace.id},()=>requestLiveRefresh()).on('postgres_changes',{event:'*',schema:'public',table:'load_correction_requests',filter:'workspace_id=eq.'+workspace.id},()=>requestLiveRefresh()).on('postgres_changes',{event:'*',schema:'public',table:'closings',filter:'workspace_id=eq.'+workspace.id},()=>requestLiveRefresh()).on('postgres_changes',{event:'*',schema:'public',table:'reloads',filter:'workspace_id=eq.'+workspace.id},()=>requestLiveRefresh()).on('postgres_changes',{event:'*',schema:'public',table:'payment_reconciliations',filter:'workspace_id=eq.'+workspace.id},()=>requestLiveRefresh()).on('postgres_changes',{event:'*',schema:'public',table:'cashout_audit',filter:'workspace_id=eq.'+workspace.id},()=>requestLiveRefresh()).on('postgres_changes',{event:'*',schema:'public',table:'closing_audit',filter:'workspace_id=eq.'+workspace.id},()=>requestLiveRefresh()).subscribe(status=>{if(status==='SUBSCRIBED'&&workspace?.id===wid&&user?.id===uid)requestLiveRefresh()})}
function addCustomMethod(f){const input=f.elements.custom_method,chips=f.querySelector('.method-chips'),name=input.value.trim();if(!name){input.focus();return}if(name.length>80){message('Method name must be 80 characters or less.');return}const existing=[...chips.querySelectorAll('input[name="methods"]')].find(el=>paymentMethodKey(el.value)===paymentMethodKey(name));if(existing)existing.checked=true;else chips.insertAdjacentHTML('beforeend',paymentMethodChip(name,true));input.value='';input.focus()}
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.name==='custom_method'&&e.target.form){e.preventDefault();addCustomMethod(e.target.form)}});
document.addEventListener('click',async e=>{const gameBtn=e.target.closest('[data-game-portfolio]');if(gameBtn&&role==='owner'){selectedGameId=gameBtn.dataset.gamePortfolio;tab='overview';render();return}if(e.target.closest('[data-action="back-game-overview"]')){selectedGameId=null;tab='overview';render();return}const add=e.target.closest('[data-action="add-custom-method"]');if(add){addCustomMethod(add.closest('form'));return}if(e.target.closest('[data-action="refresh"]')){if(busy){requestLiveRefresh();return}if(await refresh({preserve:true}))message('Dashboard synced.');return}const tabBtn=e.target.closest('[data-tab]');if(tabBtn){if(hasUnsavedForm()&&!confirm('Leave this page and discard unsaved changes?'))return;selectedGameId=null;tab=tabBtn.dataset.tab;render();if(queuedRefresh)requestLiveRefresh();return}if(e.target.closest('[data-action="signout"]')){if(hasUnsavedForm()&&!confirm('Sign out and discard unsaved changes?'))return;await sb.auth.signOut();if(channel)await sb.removeChannel(channel);workspace=null;selectedGameId=null;gamePortfolioStats=[];boot()}});
let cashoutQuoteTimer=null,cashoutQuoteSequence=0;
function cashoutPayerFields(){
 const both=cashoutBearer==='both',player=cashoutBearer==='player';
 return (player?'<p style="color:#f87171;font-weight:800" role="alert">Cashout Fee Must be Deducted By Player</p>':'')+
 (both?'<label class="field">Fee paid by<select name="fee_payer" required><option value="">Select fee payer</option><option value="player">Player</option><option value="owner">Owner</option></select></label>':'<input type="hidden" name="fee_payer" value="'+esc(cashoutBearer)+'"><p class="muted">Fee paid by: '+esc(cashoutBearer)+'</p>')+
 '<div data-confirm-sent '+(player?'':'hidden style="display:none"')+'><p style="color:#f87171;font-weight:700" role="alert">Please confirm the sent amount</p><label class="field">Actual amount sent to player ($)<input name="confirmed_sent" type="number" min="0" step="0.01" '+(player?'required':'disabled')+' placeholder="Enter net amount actually sent"></label></div>';
}
function syncCashoutPayer(form){
 const player=form.elements.fee_payer.value==='player',box=form.querySelector('[data-confirm-sent]'),input=form.elements.confirmed_sent;
 if(box){box.hidden=!player;box.style.display=player?'':'none'}
 if(input){input.disabled=!player;input.required=player;if(!player)input.value=''}
}
function scheduleCashoutQuote(form){
 const sequence=++cashoutQuoteSequence;
 clearTimeout(cashoutQuoteTimer);
 syncCashoutPayer(form);
 const preview=form.querySelector('#cashout-preview'),provider=form.elements.provider_id.value,gross=Number(form.elements.gross.value),wid=workspace?.id,payer=form.elements.fee_payer.value;
 if(!['player','owner'].includes(payer)){preview.textContent='Select who pays the cash-out fee.';return}
 if(!provider||!Number.isFinite(gross)||gross<=0||!wid){preview.textContent='Choose a configured merchant and enter the cash-out amount.';return}
 preview.textContent='Calculating processing fee…';
 cashoutQuoteTimer=setTimeout(async()=>{try{const r=await sb.rpc('workspace_cashout_quote_v2',{p_workspace:wid,p_provider:provider,p_gross:gross,p_fee_payer:payer});if(sequence!==cashoutQuoteSequence||!form.isConnected||workspace?.id!==wid)return;if(r.error)throw r.error;const q=r.data?.[0];if(!q)throw Error('No quote available');preview.textContent='Fee: '+money(q.processing_fee)+' · Player receives: '+money(q.net_paid)+' · Processor debit: '+money(q.processor_debit)+(payer==='owner'?' · Owner expense: '+money(q.processing_fee):' · Please confirm the sent amount: '+money(q.net_paid))}catch(err){if(sequence===cashoutQuoteSequence&&form.isConnected)preview.textContent=err.message||'Unable to calculate fee.'}},250);
}

document.addEventListener('input',e=>{const cf=e.target.closest('form#cashout');if(cf){if(e.target.name!=='confirmed_sent'){if(['fee_payer','gross','provider_id'].includes(e.target.name)&&cf.elements.confirmed_sent)cf.elements.confirmed_sent.value='';scheduleCashoutQuote(cf)}return}
 const form=e.target.closest('form#load');
 if(form){
  const payInput=form.querySelector('[name=payment]'),pointsInput=form.querySelector('[name=points]');
  const payment=Number(payInput?.value),points=Number(pointsInput?.value);
  const preview=document.getElementById('load-preview');
  if(preview){
   if(form.elements.load_type.value==='free'){preview.textContent=points>0?'Free Play: '+fmt(points)+' points · $0 received · No processing fee.':'Enter Free Play points.';return}
   if(!payInput?.value||!pointsInput?.value||!Number.isFinite(payment)||!Number.isFinite(points)||payment<=0||points<=0)
    preview.textContent='Enter the amount received and the actual points loaded to calculate the extra bonus.';
   else if(points<payment)
    preview.textContent='Loaded points cannot be less than the received amount. Please check the values.';
   else
    preview.textContent='Received: '+money(payment)+' · Points loaded: '+fmt(points)+' · Extra bonus: '+fmt(Math.round((points-payment)*100)/100)+' points';
  }
  return;
 }
 if(e.target.id!=='wallet-search')return;
 walletFilter.query=e.target.value;renderLiveWallet();
});

document.addEventListener('change',async e=>{if(e.target.name==='brand_logo'){const input=e.target,preview=input.closest('label')?.querySelector('.logo-preview'),file=input.files[0];if(!preview)return;preview.textContent='';try{const logo=await readLogo(file);if(input.files[0]===file&&logo)preview.innerHTML=logoLabel('Logo preview',logo)}catch(err){if(input.files[0]===file){input.value='';preview.textContent=err.message}}return}if(e.target.name==='load_type'&&e.target.form?.id==='load'){const f=e.target.form,free=e.target.value==='free';for(const el of f.querySelectorAll('[data-paid-load-field]')){el.hidden=free;el.style.display=free?'none':'';for(const input of el.querySelectorAll('input,select'))input.disabled=free}}if(e.target.closest('form#load, form#cashout'))e.target.dispatchEvent(new Event('input',{bubbles:true}))});
const ticketRetries=new Map();
async function submitTicket(kind,payload,receipt=null){
 const key='sweep-ticket:'+workspace.id+':'+user.id+':'+kind,body=JSON.stringify(receipt?{...payload,receiptName:receipt.name,receiptType:receipt.type,receiptHash:receipt.hash}:payload);
 let pending=ticketRetries.get(key);try{pending=JSON.parse(sessionStorage.getItem(key)||'null')||pending}catch{}
 if(!pending||pending.body!==body){pending={body,id:crypto.randomUUID()};ticketRetries.set(key,pending);try{sessionStorage.setItem(key,JSON.stringify(pending))}catch{}}
 const rpc=payload.p_page?(kind==='load'?'record_page_load_ticket':'record_page_cashout_ticket_v3'):(kind==='load'?'record_load_ticket':'record_cashout_ticket_v3');const r=await sb.rpc(rpc,{...payload,p_request_id:pending.id,...(receipt?{p_receipt_name:receipt.name,p_receipt_type:receipt.type,p_receipt_base64:receipt.base64}:{})});
 if(!r.error){ticketRetries.delete(key);try{sessionStorage.removeItem(key)}catch{}}
 return r;
}
document.addEventListener('submit',async e=>{const f=e.target,form=f.id;if(!['auth','workspace','player','game','game-opening-balance','provider','load','reload','expense','expense-void','closing','cashout','approve-cashout','cashout-rules','cashout-merchant','cashout-merchant-bulk','receive-merchant','correct-cashout','team-create','team-reset','team-status','cutoff','reconcile','load-correction','review-load-correction','review-closing','review-payment','start-loader-shift','end-loader-shift','owner-threshold','owner-permissions','business-page-save','business-player-transfer','business-page-access','player-creation-settings'].includes(form))return;e.preventDefault();if(busy)return;if(!formPermissionAllowed(form)){message(multiContext.has_pages&&!multiContext.enabled?'Multi-page writes are locked by the developer.':'This action is disabled by the Owner.');return}const d=Object.fromEntries(new FormData(f));const submitter=e.submitter;mutationEpoch++;busy=true;f.querySelectorAll('button').forEach(b=>b.disabled=true);
try{if(form==='player-creation-settings'){if(!owner())throw Error('Owner access required');const wid=workspace.id,uid=user.id,epoch=sessionEpoch;const next=Object.fromEntries(Object.keys(DEFAULT_PLAYER_CREATION_FIELDS).map(k=>[k,d[k]==='on']));const result=await sb.rpc('set_player_creation_settings',{p_workspace:wid,p_other_socials:next.other_socials,p_number_or_mail:next.number_or_mail,p_facebook_profile_link:next.facebook_profile_link});if(result.error)throw result.error;if(workspace?.id!==wid||user?.id!==uid||epoch!==sessionEpoch)return;playerCreationFields=next;dirtyForms.delete(f);showLiveToast('Create Player field settings saved.');if(!await refresh({preserve:true}))requestLiveRefresh();return}if(form==='business-page-access'){if(!owner()||!multiContext.enabled)throw Error('Multi-page Owner access required');const result=await sb.rpc('set_loader_page_access',{w:workspace.id,p_worker:d.worker_id,p_limited:d.access_mode==='limited',p_pages:businessPages.filter(p=>d['assigned_'+p.id]==='on').map(p=>p.id)});if(result.error)throw result.error;await completeSave('Loader Page Access Saved','Database permissions updated. The Loader dashboard will sync automatically.');return}if(form==='business-page-save'||form==='business-player-transfer'){if(!owner()||!multiContext.enabled)throw Error('Multi-page Owner access required');const result=form==='business-page-save'?await sb.rpc('save_business_page_profile',{w:workspace.id,p_id:d.page_id||null,p_name:d.name,p_archive:d.archived==='yes',p_logo:await readLogo(d.brand_logo)}):await sb.rpc('transfer_business_player',{w:workspace.id,p_player:d.player_id,p_page:d.to_page,p_reason:d.reason});if(result.error)throw result.error;if(form==='business-page-save'&&d.page_id&&d.archived==='yes'){dirtyForms.delete(f);showLiveToast('Business Page archived. History preserved.');await refresh({preserve:true});requestLiveRefresh();return}await completeSave(form==='business-page-save'?'Business Page Saved':'Player Transferred','Historical tickets remain attributed to their original Pages.');return}if(form==='owner-threshold'||form==='owner-permissions'){if(!owner())throw Error('Owner only');let result;if(form==='owner-threshold'){result=await sb.rpc('set_backend_alert_threshold',{p_workspace:workspace.id,p_game:d.game_id,p_threshold:d.threshold.trim()===''?null:Number(d.threshold)})}else{const keys=permissionKeys(d.role);const selected=Object.fromEntries(keys.map(k=>[k,!fixedManagerCreationPermission(d.role,k)&&d[k]==='on']));result=await sb.rpc('set_workspace_role_permissions',{p_workspace:workspace.id,p_role:d.role,p_permissions:selected})}if(result.error)throw result.error;await completeSave(form==='owner-threshold'?'Balance Threshold Saved':'Role Permissions Saved','Changes saved for this workspace.');return}if(form==='start-loader-shift'||form==='end-loader-shift'){if(!manager())throw Error('Manager/Owner only');const start=form==='start-loader-shift';const res=await sb.rpc(start?'start_loader_shift':'end_loader_shift',start?{p_workspace:workspace.id,p_worker:d.worker_id,p_note:d.note||''}:{p_workspace:workspace.id,p_shift:d.shift_id,p_handover:d.handover});if(res.error)throw res.error;await completeSave(start?'Loader Shift Started Successfully':'Loader Shift Ended Successfully',start?'Shift start recorded.':'Shift and handover saved.');return}if(form==='expense'){await saveExpenseForm(d);return}if(form==='expense-void'){try{await voidExpense(d)}catch(err){showLiveToast(err.message||String(err),true)}return}if(['team-create','team-reset','team-status'].includes(form)){if(role!=='owner')throw Error('Owner only');const body={workspace_id:workspace.id,action:form==='team-create'?'create':form==='team-reset'?'reset_password':'set_active',...d};if(form==='team-status')body.active=d.active==='true';const result=await sb.functions.invoke('manage-team',{body});if(result.error)throw result.error;if(result.data?.error)throw Error(result.data.error);await completeSave(form==='team-create'?'Team Account Created Successfully':form==='team-reset'?'Password Updated Successfully':'Team Status Updated Successfully','Team account changes have been saved.');return}if(form==='auth'){if(Date.now()<authCooldown)throw Error('Please wait before retrying.');const loginId=String(d.email||'').trim();const isOwnerEmail=/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(loginId);let expectedEmail=isOwnerEmail?loginId.toLowerCase():await teamEmail(loginId);const signup=submitter?.value==='signup';let res=signup?await sb.auth.signUp({email:loginId,password:d.password,emailRedirectTo:'https://sweep-calculator-02.vercel.app/cloud.html'}):await sb.auth.signInWithPassword({email:expectedEmail,password:d.password});if(!signup&&isOwnerEmail&&(res.error?.code==='invalid_credentials'||res.error?.message==='Invalid login credentials')){expectedEmail=await teamEmail(loginId);res=await sb.auth.signInWithPassword({email:expectedEmail,password:d.password})}if(!res.error&&res.data?.user&&res.data.user.email?.toLowerCase()!==expectedEmail){await sb.auth.signOut();throw Error('Login identity mismatch. Please contact the Owner.')};if(res.error)throw res.error;if(!res.data.session){if(submitter?.value==='signup')showSaveConfirmation('Registration Submitted Successfully','Check your inbox to confirm your email, then sign in.');else message('Check your inbox to confirm your email, then sign in.');return}await boot();if(submitter?.value==='signup')showSaveConfirmation('Account Created Successfully','Your owner account has been created.');return}
if(form==='workspace'){const r=await sb.rpc('create_my_workspace',{workspace_name:d.name});if(r.error)throw r.error;await completeSave('Workspace Created Successfully','Your business workspace is ready.',boot);return}
if(form==='load'){const free=d.load_type==='free',payment=free?0:Number(d.payment),points=Number(d.points);if(!Number.isFinite(payment)||!Number.isFinite(points)||(!free&&payment<=0)||points<=0||points<payment)throw Error('Enter valid received amount and loaded points.');const payload={p_player:d.player_id,p_game:d.game_id,p_provider:free?null:d.provider_id,p_payment:payment,p_points:points,p_note:d.note||'',p_reference:free?null:(d.payment_reference||'').trim()||null};if(multiContext.enabled)payload.p_page=validatedTicketPage(d);const r=await submitTicket('load',payload);if(r.error)throw r.error;await completeSave(free?'Free Play Submitted Successfully':'Load Submitted Successfully','Player: '+playerName(d.player_id)+' · Received '+money(payment)+' · Loaded '+fmt(points)+' points · Extra bonus '+fmt(Math.round((points-payment)*100)/100)+' points.');return}
if(form==='load-correction'){const payment=Number(d.payment),points=Number(d.points);if(!Number.isFinite(payment)||!Number.isFinite(points)||payment<0||points<=0||points<payment)throw Error('Corrected loaded points must be at least payment received.');const r=await sb.rpc('submit_load_points_correction',{p_load:d.load_id,p_player:d.player_id,p_game:d.game_id,p_provider:d.provider_id||null,p_payment:payment,p_points:points,p_note:d.note||'',p_reason:d.reason});if(r.error)throw r.error;await completeSave(r.data==='applied'?'Load Correction Saved Successfully':'Correction Request Submitted Successfully',r.data==='applied'?'Correction applied and audited.':'Correction sent to the Manager for approval.');return}
if(form==='review-load-correction'){if(!manager())throw Error('Manager only');const r=await sb.rpc('review_load_correction',{p_request:d.request_id,p_approve:submitter?.value==='approve',p_review_note:d.note});if(r.error)throw r.error;await completeSave('Correction Review Saved Successfully',submitter?.value==='approve'?'Correction approved.':'Correction rejected.');return}
if(form==='review-payment'){if(role!=='owner')throw Error('Owner only');const r=await sb.rpc('review_payment_reconciliation',{p_reconciliation:d.reconciliation_id,p_reason:d.reason});if(r.error)throw r.error;await completeSave('Settlement Review Saved Successfully','Settlement difference approved.');return}
if(form==='review-closing'){if(role!=='owner')throw Error('Owner only');const r=await sb.rpc('review_backend_closing',{p_closing:d.closing_id,p_corrected_balance:d.decision==='correct'?Number(d.balance):null,p_reason:d.note});if(r.error)throw r.error;await completeSave('Closing Review Saved Successfully','Closing review saved and audited.');return}
if(form==='reconcile'){if(!manager())throw Error('Manager/Owner only');const x=await sb.rpc('record_payment_reconciliation',{p_provider:d.provider_id,p_start:new Date(d.start).toISOString(),p_end:new Date(d.end).toISOString(),p_actual:Number(d.actual),p_note:d.note});if(x.error)throw x.error;await completeSave('Reconciliation Submitted Successfully','Provider reconciliation recorded.');return}
if(form==='cutoff'){if(role!=='owner')throw Error('Owner only');const x=await sb.rpc('update_workspace_schedule',{p_workspace:workspace.id,p_cutoff:d.cutoff,p_timezone:d.timezone});if(x.error)throw x.error;workspace.closing_time=d.cutoff;workspace.closing_timezone=d.timezone;await completeSave('Closing Schedule Saved Successfully','The new closing time and timezone have been saved.',refresh);return}
if(form==='game-opening-balance'){if(role!=='owner')throw Error('Owner only');const r=await sb.rpc('record_game_opening_balance',{p_game:d.game_id,p_balance:Number(d.balance)});if(r.error)throw r.error;await completeSave('Opening Balance Saved Successfully','Live point tracking is now active.');return}
 if(form==='cashout-rules'){if(role!=='owner')throw Error('Owner only');const result=await sb.rpc('update_platform_cashout_rules',{p_workspace:workspace.id,p_min_multiplier:Number(d.min_multiplier),p_max_points:Number(d.max_points),p_fee_rate:0,p_fee_fixed:0,p_fee_bearer:d.fee_bearer});if(result.error)throw result.error;await completeSave('Platform Rules Saved Successfully','Cash-out rules have been updated.');return}
if(['provider','receive-merchant','cashout-merchant-bulk'].includes(form)){const cash=form==='cashout-merchant-bulk';if(!owner())throw Error('Owner only');const methods=new FormData(f).getAll('methods').map(String);if(d.custom_method?.trim())methods.push(d.custom_method.trim());if(!methods.length)throw Error('Select at least one payment method or enter a custom method.');const logo=await readLogo(d.brand_logo);const r=await sb.rpc('save_provider_methods_with_logo',{p_workspace:workspace.id,p_company:d.company,p_methods:methods,p_direction:cash?'cashout':'receive',p_rate:Number(cash?d.cashout_rate:d.rate),p_fixed:Number(cash?d.cashout_fixed:d.fixed_fee),p_logo:logo});if(r.error)throw r.error;await completeSave('Payment Methods Saved Successfully',r.data+' payment method(s) saved for '+d.company+'.');return}
 if(form==='cashout-merchant'){if(role!=='owner')throw Error('Owner only');const r=await sb.rpc('save_cashout_merchant',{p_workspace:workspace.id,p_provider:d.provider_id||null,p_company:d.company||'',p_method:d.method||'',p_rate:Number(d.cashout_rate),p_fixed:Number(d.cashout_fixed)});if(r.error)throw r.error;await completeSave('Cash-Out Fee Saved Successfully','Merchant cash-out fee has been updated.');return}
 if(form==='cashout'){const receipt=await readCashoutReceipt(d.cashout_receipt);const payer=String(d.fee_payer||'');if(!['player','owner'].includes(payer)||cashoutBearer!=='both'&&payer!==cashoutBearer)throw Error('Select the correct fee payer.');const confirmed=payer==='player'?Number(d.confirmed_sent):Number(d.gross);if(payer==='player'&&(!String(d.confirmed_sent||'').trim()||!Number.isFinite(confirmed)||confirmed<0))throw Error('Please confirm the sent amount');const r=await submitTicket('cashout',{p_fee_payer:payer,p_confirmed_amount:confirmed,...(multiContext.enabled?{p_page:validatedTicketPage(d)}:{}),p_player:d.player_id,p_game:d.game_id,p_provider:d.provider_id,p_points:Number(d.points),p_gross:Number(d.gross),p_note:d.note||'',p_reference:(d.payment_reference||'').trim()||null},receipt);if(r.error)throw r.error;await completeSave('Cash-Out Submitted Successfully',()=>{const ticket=cashouts.find(x=>x.id===r.data);return ticket?'Player receives '+money(ticket.net_paid)+' · Processor debit '+money(ticket.processor_debit)+' · Processing fee '+money(ticket.processing_fee)+(ticket.review_status==='review_required'?' · Owner review required.':''):'Your cash-out ticket has been recorded.'});return}
if(form==='correct-cashout'){if(!manager())throw Error('Manager/Owner only');const r=await sb.rpc('correct_cashout',{p_cashout:d.cashout_id,p_points:Number(d.points),p_gross:Number(d.gross),p_reason:d.reason});if(r.error)throw r.error;await completeSave('Cash-Out Correction Submitted Successfully','Correction audited; Owner review required.');return}
if(form==='approve-cashout'){if(role!=='owner')throw Error('Owner only');const r=await sb.rpc('approve_cashout',{p_cashout:d.cashout_id,p_reason:d.reason});if(r.error)throw r.error;await completeSave('Cash-Out Approved Successfully','Owner approval recorded.');return}
if(form==='closing'){const r=await sb.rpc('finalize_backend_closing',{p_game:d.game_id,p_balance:Number(d.balance),p_note:d.note});if(r.error)throw r.error;await completeSave('Backend Closing Submitted Successfully','The closing balance has been recorded.');return}
let row={workspace_id:workspace.id},tableName=form;
if(form==='player'){const normalized=String(d.name||'').trim().replace(/\s+/g,' ').toLowerCase();if(!normalized)throw Error('Player name is required.');if(players.some(p=>(!multiContext.enabled||p.page_id===d.page_id)&&String(p.name||'').trim().replace(/\s+/g,' ').toLowerCase()===normalized))throw Error('Duplicate player name/ID. Open the existing wallet instead.');const wid=workspace.id,uid=user.id,epoch=sessionEpoch;const result=await sb.rpc('create_player_with_contacts',playerCreatePayload(d));if(result.error)throw result.error;if(workspace?.id!==wid||user?.id!==uid||epoch!==sessionEpoch)return;
 // Clear all submitted values immediately, even if the subsequent live sync fails.
 f.reset();dirtyForms.delete(f);for(const key of ['social_platform','social_handle','number_or_mail','facebook_profile_link'])delete d[key];
 showLiveToast('Player created successfully. Contact information is private to the Owner.');if(!await refresh({preserve:true}))requestLiveRefresh();return;}
if(form==='game'){if(!owner())throw Error('Owner only');Object.assign(row,{name:d.name,purchase_rate:Number(d.purchase_rate),logo_data:await readLogo(d.brand_logo)});tableName='games';}


if(form==='reload'&&!owner())throw Error('Owner access required');
if(form==='reload')Object.assign(row,{game_id:d.game_id,points:Number(d.points),rate:Number(d.rate),distributor:d.distributor,created_by:user.id}),tableName='reloads';

const result=await sb.from(tableName).insert(row);if(result.error)throw result.error;const labels={player:['Player Profile Created Successfully','Player '+String(d.name||'').trim()+' has been added.'],game:['Backend Added Successfully','Game '+d.name+' has been added.'],expense:['Expense Submitted Successfully','The expense has been recorded.'],reload:['Backend Reload Submitted Successfully',fmt(d.points)+' points have been added to the backend reload history.']};const confirmation=labels[form]||['Saved Successfully','Your data has been saved.'];await completeSave(confirmation[0],confirmation[1]);
}catch(err){const msg=err.message||String(err);if(form==='auth'&&/after \d+ seconds|rate limit|too many requests/i.test(msg)){const seconds=Number(msg.match(/after (\d+) seconds/)?.[1]||60);authCooldown=Date.now()+seconds*1000}if(form==='expense'){const el=document.getElementById('expense-form-error');if(el)el.textContent=msg}message(msg)}finally{busy=false;if(f.isConnected)f.querySelectorAll('button').forEach(b=>b.disabled=!formPermissionAllowed(form));applyPermissionControls();if(queuedRefresh)requestLiveRefresh()}});

async function exportFullCsv(){
 if(!owner())throw Error('Owner access required');
 const allowed=['loads','cashouts','players','closings','reloads','payment_reconciliations','expenses','expense_audit','load_correction_audit','cashout_audit','closing_audit'];
 const dataset=document.getElementById('export-dataset')?.value;
 if(!allowed.includes(dataset))throw Error('Invalid export dataset');
 const table=dataset==='cashouts'?'cashouts_visible':['loads','load_correction_audit','cashout_audit'].includes(dataset)?dataset+'_role_view':dataset;
 const result=[];let start=0;
 while(true){
  const page=await sb.from(table).select(dataset==='expenses'?EXPENSE_FIELDS:'*').eq('workspace_id',workspace.id).order('created_at',{ascending:true}).range(start,start+499);
  if(page.error)throw page.error;
  const rows=page.data||[];result.push(...rows);
  message('Preparing '+dataset+' CSV: '+result.length+' rows');
  if(rows.length<500)break;
  start+=500;
 }
 const columns=Array.from(new Set(result.flatMap(row=>Object.keys(row))));
 const safeCell=value=>{
  let s=value===null||value===undefined?'':typeof value==='object'?JSON.stringify(value):String(value);
  if(/^[=+\-@\t\r]/.test(s))s="'"+s;
  return '"'+s.replace(/"/g,'""')+'"';
 };
 const csv=[columns.map(safeCell).join(','),...result.map(row=>columns.map(k=>safeCell(row[k])).join(','))].join('\r\n');
 const blob=new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'});
 const url=URL.createObjectURL(blob);
 const link=document.createElement('a');
 link.href=url;link.download='sweep-'+dataset+'-'+new Date().toISOString().slice(0,10)+'.csv';document.body.appendChild(link);link.click();link.remove();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
 message('Export prepared: '+result.length+' rows from '+dataset+'.');
}
document.addEventListener('click',async e=>{
 const control=e.target.closest('[data-action="export-csv"]');
 if(!control)return;
 if(busy)return;
 busy=true;control.disabled=true;
 try{await exportFullCsv()}catch(err){message(err.message||String(err))}
 finally{busy=false;if(control.isConnected)control.disabled=false}
});

// Realtime events prompt immediate sync; a 10-second opaque revision check covers missed events
// and changes on restricted/non-published tables. Reconcile periodically even if the marker is unchanged.
async function checkLiveRevision(){
 if(document.hidden||navigator.onLine===false||!workspace||!user||busy||refreshInFlight||revisionCheckBusy)return;
 const wid=workspace.id,uid=user.id,epoch=sessionEpoch;revisionCheckBusy=true;updateDashboardSyncIndicator();
 try{const r=await sb.rpc('workspace_live_revision',{p_workspace:wid});
  if(document.hidden||workspace?.id!==wid||user?.id!==uid||epoch!==sessionEpoch)return;
  if(r.error){liveSyncFailure=true;requestLiveRefresh()}else if(liveSyncFailure||r.data!==lastLiveRevision||Date.now()-lastLiveSync>=60000)requestLiveRefresh();
 }catch{if(workspace?.id===wid&&user?.id===uid&&epoch===sessionEpoch){liveSyncFailure=true;requestLiveRefresh()}}finally{revisionCheckBusy=false;updateDashboardSyncIndicator()}
}
setInterval(checkLiveRevision,10000);
function cancelQueuedLiveTimer(){if(liveSyncTimer!==null){clearTimeout(liveSyncTimer);liveSyncTimer=null}}
function resumeVisibleLiveSync(){updateDashboardSyncIndicator();if(document.hidden||navigator.onLine===false||!workspace||!user)return;cancelQueuedLiveTimer();queuedRefresh=true;runQueuedLiveRefresh()}
document.addEventListener('visibilitychange',()=>{updateDashboardSyncIndicator();if(document.hidden)cancelQueuedLiveTimer();else resumeVisibleLiveSync()});
window.addEventListener('offline',()=>{cancelQueuedLiveTimer();updateDashboardSyncIndicator()});
window.addEventListener('online',resumeVisibleLiveSync);
setInterval(()=>{if(!document.hidden)updateDashboardSyncIndicator()},1000);
sb.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT')boot()});
boot();