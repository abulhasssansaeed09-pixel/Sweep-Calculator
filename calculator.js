// Shared, local-only floating calculator. No financial records or network writes.
const OPS={'+':'+','-':'−','*':'×','/':'÷'};
const MAX_ENTRY_DIGITS=15,MAX_TOKENS=120;
const QUICK_BONUSES=[10,20,50];
function calcNumber(n){
 if(!Number.isFinite(n))throw Error('Number out of range');
 const rounded=Number(n.toPrecision(15));
 return Object.is(rounded,-0)?'0':String(rounded);
}
function calculate(tokens){
 if(!tokens.length||tokens.length%2===0)throw Error('Incomplete expression');
 let total=0,term=Number(tokens[0]),sign=1;
 if(!Number.isFinite(term))throw Error('Number out of range');
 for(let i=1;i<tokens.length;i+=2){
  const op=tokens[i],n=Number(tokens[i+1]);
  if(!Number.isFinite(n))throw Error('Number out of range');
  if(op==='*')term*=n;
  else if(op==='/'){if(n===0)throw Error('Cannot divide by zero');term/=n}
  else if(op==='+'||op==='-'){total+=sign*term;term=n;sign=op==='+'?1:-1}
  else throw Error('Invalid operator');
  if(!Number.isFinite(total)||!Number.isFinite(term))throw Error('Number out of range');
 }
 return calcNumber(total+sign*term);
}
const expressionText=tokens=>tokens.map(t=>Object.hasOwn(OPS,t)?OPS[t]:t).join(' ');
export function createCalculatorEngine(){
 let entry='0',tokens=[],waiting=false,finished=false,error='',expression='',history=[];
 function reset(){entry='0';tokens=[];waiting=false;finished=false;error='';expression=''}
 function fail(err){error=err.message||String(err);expression=expressionText(waiting?tokens:[...tokens,entry]);tokens=[];waiting=false;finished=false;entry='0'}
 function beginEntry(){if(finished||error)reset();if(waiting){entry='0';waiting=false}}
 function digit(key){
  beginEntry();
  if(/[eE]/.test(entry))entry='0';
  if(key==='.'){if(!entry.includes('.'))entry+='.';return}
  if(entry.replace(/[^0-9]/g,'').length>=MAX_ENTRY_DIGITS&&entry!=='0'&&entry!=='-0')return;
  entry=entry==='0'?key:entry==='-0'?'-'+key:entry+key;
 }
 function operator(key){
  if(error)return;
  if(finished){tokens=[];finished=false;expression=''}
  if(waiting){tokens[tokens.length-1]=key;return}
  if(tokens.length>=MAX_TOKENS){fail(Error('Expression too long'));return}
  tokens.push(entry,key);waiting=true;
 }
 function remember(label,result){history.unshift({expression:label,result});history=history.slice(0,5)}
 function equals(){
  if(error||waiting||finished)return;
  const parts=[...tokens,entry];
  try{
   const result=calculate(parts),label=expressionText(parts)+' =';
   if(tokens.length)remember(label,result)
   expression=label;entry=result;tokens=[];waiting=false;finished=true;
  }catch(err){fail(err)}
 }
 function percent(){
  if(error||waiting)return;
  try{
   let n=Number(entry)/100;
   const op=tokens[tokens.length-1];
   // Familiar calculator behavior: 200 + 10% = 220, 200 × 10% = 20.
   if(op==='+'||op==='-')n*=Number(calculate(tokens.slice(0,-1)));
   entry=calcNumber(n);finished=false;expression='';
  }catch(err){fail(err)}
 }
 // A quick bonus is a standalone calculation on the displayed value,
 // not an operation on the entire unfinished expression.
 function bonus(percent){
  if(!QUICK_BONUSES.includes(percent))return;
  const base=Number(entry);
  if(error||!Number.isFinite(base)){reset();return}
  const label=calcNumber(base)+' + '+percent+'%';
  try{
   const result=calcNumber(base+base*(percent/100));
   reset();entry=result;expression=label;finished=true;
   remember(label,result);
  }catch{reset()}
 }
 function sign(){
  if(error)return;
  if(finished){finished=false;expression=''}
  if(waiting){entry='0';waiting=false}
  entry=entry.startsWith('-')?entry.slice(1):'-'+entry;
 }
 function backspace(){
  if(error){reset();return}
  if(waiting)return;
  if(finished){finished=false;expression=''}
  entry=/[eE]/.test(entry)?'0':entry.slice(0,-1);
  if(!entry||entry==='-')entry='0';
 }
 function press(key){
  if(/^[0-9.]$/.test(key))digit(key);
  else if(Object.hasOwn(OPS,key))operator(key);
  else if(key==='=')equals();
  else if(key==='%')percent();
  else if(/^bonus:(10|20|50)$/.test(key))bonus(Number(key.slice(6)));
  else if(key==='sign')sign();
  else if(key==='backspace')backspace();
  else if(key==='AC')reset();
  else if(key==='C'){if(error||finished)reset();else{entry='0';waiting=false}}
  return state();
 }
 function state(){return {value:error?'Error':entry,expression:error?expression:finished?expression:expressionText(waiting?tokens:[...tokens,entry]),error,history:history.map(x=>({...x}))}}
 function recall(index){const row=history[index];if(row){reset();entry=row.result;expression=row.expression;finished=true}return state()}
 function clearAll(){reset();history=[];return state()}
 return {press,state,recall,clearAll};
}
export function mountFloatingCalculator(){
 const engine=createCalculatorEngine();
 let scope=null,popup=null,opened=false,historyOpen=false,dragged=null,drag=null,copyEpoch=0,feedbackTimer=null;
 const toggle=()=>document.getElementById('dashboard-calculator-toggle');
 const updateToggle=()=>{const b=toggle();if(b){b.setAttribute('aria-expanded',String(opened));b.classList.toggle('calc-toggle-active',opened)}};
 const triggerMarkup=()=>'<button type="button" id="dashboard-calculator-toggle" class="ghost calc-toggle'+(opened?' calc-toggle-active':'')+'" aria-controls="floating-calculator" aria-expanded="'+opened+'" title="Open calculator"><span aria-hidden="true">▦</span> Calculator</button>';
 function showFeedback(text){if(!popup)return;popup.querySelector('[data-calc-feedback]').textContent=text;clearTimeout(feedbackTimer);feedbackTimer=setTimeout(()=>{if(popup)popup.querySelector('[data-calc-feedback]').textContent=''},2500)}
 function render(){
  if(!popup)return;
  const s=engine.state();
  const exp=popup.querySelector('[data-calc-expression]'),val=popup.querySelector('[data-calc-value]');
  exp.textContent=s.expression||'0';exp.title=s.expression;exp.scrollLeft=exp.scrollWidth;
  val.textContent=s.value;val.title=s.value;val.scrollLeft=val.scrollWidth;val.classList.toggle('calc-error',!!s.error);
  popup.querySelector('[data-calc-error]').textContent=s.error;
  popup.querySelector('[data-calc-copy]').disabled=!!s.error;
  const h=popup.querySelector('[data-calc-history]'),hb=popup.querySelector('[data-calc-history-toggle]');
  h.hidden=!historyOpen;hb.setAttribute('aria-expanded',String(historyOpen));hb.textContent=historyOpen?'Hide history':'History';
  const list=h.querySelector('[data-calc-history-list]');list.replaceChildren();
  if(!s.history.length){const p=document.createElement('p');p.className='calc-empty';p.textContent='No calculations yet';list.append(p)}
  s.history.forEach((row,i)=>{const b=document.createElement('button');b.type='button';b.className='calc-history-row';b.dataset.calcRecall=String(i);
   const a=document.createElement('span'),v=document.createElement('strong');a.textContent=row.expression;v.textContent=row.result;b.append(a,v);list.append(b)});
 }
 function clampPosition(x,y){
  const margin=8,w=popup.offsetWidth,h=popup.offsetHeight;
  return {x:Math.max(margin,Math.min(x,window.innerWidth-w-margin)),y:Math.max(margin,Math.min(y,window.innerHeight-h-margin))};
 }
 function position(){
  if(!opened||!popup)return;
  if(dragged){const p=clampPosition(dragged.x,dragged.y);popup.style.left=p.x+'px';popup.style.top=p.y+'px';return}
  const b=toggle(),r=b?.getBoundingClientRect(),w=popup.offsetWidth,h=popup.offsetHeight;
  let x=r?r.right-w:window.innerWidth-w-8,y=r?r.bottom+8:8;
  if(!r||r.bottom<0||r.top>window.innerHeight){x=window.innerWidth-w-8;y=8}
  else if(y+h>window.innerHeight-8&&r.top-h-8>=8)y=r.top-h-8;
  const p=clampPosition(x,y);popup.style.left=p.x+'px';popup.style.top=p.y+'px';
 }
 function mount(){
  if(popup)return;
  popup=document.createElement('section');popup.id='floating-calculator';popup.className='floating-calculator';popup.hidden=true;
  popup.setAttribute('role','dialog');popup.setAttribute('aria-modal','false');popup.setAttribute('aria-labelledby','floating-calculator-title');popup.tabIndex=-1;
  const keys=[['AC','AC','utility','All clear'],['C','C','utility','Clear entry'],['backspace','⌫','utility','Backspace'],['/','÷','operator','Divide'],['7','7','','7'],['8','8','','8'],['9','9','','9'],['*','×','operator','Multiply'],['4','4','','4'],['5','5','','5'],['6','6','','6'],['-','−','operator','Subtract'],['1','1','','1'],['2','2','','2'],['3','3','','3'],['+','+','operator','Add'],['sign','+/−','utility','Toggle sign'],['0','0','','0'],['.','.','','Decimal point'],['%','%','utility','Percent'],['=','=','equals','Equals']];
  popup.innerHTML='<div class="calc-header" data-calc-drag><strong id="floating-calculator-title">Calculator</strong><button type="button" class="calc-close" data-calc-close aria-label="Close calculator">×</button></div>'+
   '<div class="calc-screen"><div class="calc-expression" data-calc-expression>0</div><div class="calc-value" data-calc-value aria-live="polite">0</div><div class="calc-error-text" data-calc-error role="status"></div></div>'+
   '<div class="calc-quick-bonuses" role="group" aria-label="Quick bonus amounts">'+QUICK_BONUSES.map(p=>'<button type="button" data-calc-bonus="'+p+'" aria-label="Add '+p+' percent bonus">+'+p+'%</button>').join('')+'</div>'+
   '<div class="calc-keypad">'+keys.map(([key,label,cls,aria])=>'<button type="button" class="calc-key '+cls+'" data-calc-key="'+key+'" aria-label="'+aria+'">'+label+'</button>').join('')+'</div>'+
   '<div class="calc-footer"><button type="button" data-calc-copy>Copy result</button><button type="button" data-calc-history-toggle aria-expanded="false" aria-controls="floating-calculator-history">History</button></div>'+
   '<div class="calc-feedback" data-calc-feedback role="status" aria-live="polite"></div><div id="floating-calculator-history" data-calc-history hidden><div data-calc-history-list></div></div>';
  document.body.append(popup);
  popup.addEventListener('click',e=>{
   const b=e.target.closest('button');if(!b)return;
   if(b.hasAttribute('data-calc-close')){close(true);return}
   if(b.hasAttribute('data-calc-copy')){copy();return}
   if(b.hasAttribute('data-calc-history-toggle')){historyOpen=!historyOpen;render();position();return}
   if(b.hasAttribute('data-calc-recall')){engine.recall(Number(b.dataset.calcRecall));render();return}
   if(b.hasAttribute('data-calc-bonus')){engine.press('bonus:'+b.dataset.calcBonus);render();return}
   if(b.hasAttribute('data-calc-key')){engine.press(b.dataset.calcKey);render()}
  });
  const handle=popup.querySelector('[data-calc-drag]');
  handle.addEventListener('pointerdown',e=>{if(e.button!==0||e.target.closest('button'))return;const r=popup.getBoundingClientRect();drag={id:e.pointerId,dx:e.clientX-r.left,dy:e.clientY-r.top};handle.setPointerCapture(e.pointerId)});
  handle.addEventListener('pointermove',e=>{if(!drag||drag.id!==e.pointerId)return;dragged=clampPosition(e.clientX-drag.dx,e.clientY-drag.dy);position()});
  for(const event of ['pointerup','pointercancel','lostpointercapture'])handle.addEventListener(event,e=>{if(drag?.id===e.pointerId)drag=null});
 }
 function open(){
  if(!scope)return;
  mount();opened=true;popup.hidden=false;render();updateToggle();position();popup.focus({preventScroll:true});
 }
 function close(restoreFocus=false){
  if(!opened)return;opened=false;drag=null;copyEpoch++;if(popup)popup.hidden=true;updateToggle();if(restoreFocus)toggle()?.focus({preventScroll:true});
 }
 async function copy(){
  const s=engine.state(),epoch=++copyEpoch;if(s.error)return;
  try{
   if(!navigator.clipboard?.writeText)throw Error('Clipboard API unavailable');
   await navigator.clipboard.writeText(s.value);
   if(epoch===copyEpoch&&opened)showFeedback('Copied '+s.value);
  }catch{
   if(epoch!==copyEpoch||!opened)return;
   // A permission-denied Clipboard API may still allow a local selection copy.
   const focus=document.activeElement,field=document.createElement('textarea');field.value=s.value;field.readOnly=true;field.style.cssText='position:fixed;left:0;top:0;width:1px;height:1px;opacity:0';popup.append(field);field.focus({preventScroll:true});field.select();let copied=false;
   try{copied=!!document.execCommand?.('copy')}catch{}finally{field.remove();if(focus?.isConnected)focus.focus({preventScroll:true})}
   if(copied){showFeedback('Copied '+s.value);return}
   const sel=window.getSelection();if(sel){const range=document.createRange();range.selectNodeContents(popup.querySelector('[data-calc-value]'));sel.removeAllRanges();sel.addRange(range)}
   showFeedback('Copy unavailable. Use Ctrl+C / Cmd+C.');
  }
 }
 function setScope(next){
  if(scope===next)return;
  close();copyEpoch++;clearTimeout(feedbackTimer);scope=next;engine.clearAll();historyOpen=false;dragged=null;drag=null;
  if(popup){popup.querySelector('[data-calc-feedback]').textContent='';render()}
 }
 function afterRender(){updateToggle();position()}
 document.addEventListener('click',e=>{const b=e.target.closest('#dashboard-calculator-toggle');if(!b||!scope)return;e.preventDefault();if(opened)close(true);else open()});
 document.addEventListener('keydown',e=>{
  if(!opened||e.defaultPrevented||e.isComposing||document.querySelector('dialog[open]'))return;
  if(e.key==='Escape'){e.preventDefault();close(popup.contains(document.activeElement));return}
  // Never intercept someone entering an amount, searching, or using other form controls.
  const target=e.target;
  if(e.ctrlKey||e.metaKey||e.altKey||target?.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"])'))return;
  if(e.key==='Enter'&&target?.closest?.('button:not([data-calc-key])'))return;
  const key=e.key==='Enter'||e.key==='='?'=':e.key==='Backspace'?'backspace':e.key==='Delete'?'C':e.key;
  if(!/^[0-9.+*/%-]$/.test(key)&&!['=','backspace','C'].includes(key))return;
  e.preventDefault();engine.press(key);render();
 });
 window.addEventListener('resize',position);window.addEventListener('scroll',position,{passive:true});
 return {triggerMarkup,setScope,afterRender};
}
