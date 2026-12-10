import { stages,plans } from './model.js?v=project-status';
import { browserDeviceStore,progressDevice } from './progress-device.mjs?v=3';
import { candidates,mountBulk,prepareBulk } from './bulk-share.mjs?v=2';

const SYNC='https://sqtgtzouaodytpkapmqn.supabase.co/functions/v1/iroha-minto-progress-v1';
const KEY='iroha-minto-projects:live-progress-v1';
const PENDING=KEY+':pairing';
const PAIR='https://iroha-owner-connect.baystars1899.chatgpt.site/';
const labels=new Map(stages.map(([key,label])=>[key,label]));
const tasks={none:'',quote:'見積もりを作成',assets:'素材を確認',draft:'初稿を作成',review:'確認状況をチェック',revision:'修正を反映',publish:'公開前チェック',payment:'入金を確認'};
const yen=v=>/^\d{1,12}$/.test(String(v??''))?Number(v):null;
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v?v:null;
const alias=()=> '案件-'+crypto.randomUUID().replaceAll('-','').slice(0,12);

export function projectLiveRows(projects,entries){
 return projects.filter(p=>Object.hasOwn(entries,p.id)).map(p=>{
  const entry=entries[p.id];
  if(!entry||!/^案件-[0-9a-f]{12}$/.test(entry.alias)||!labels.has(p.stage)||!Object.hasOwn(tasks,entry.task))
    throw Error('共有項目が正しくありません。');
  return {alias:entry.alias,stage:labels.get(p.stage),publish_by:day(p.deadline),next_action:tasks[entry.task],plan:plans.includes(p.plan)?p.plan:'未定',quoted_yen:yen(p.quoted),agreed_yen:yen(p.agreed),paid_yen:yen(p.received)};
 });
}
export function signingClient(store,url=SYNC,fetcher=fetch){
 let now=0;
 return async (kind,option={})=>{
  const identity=await store.get();
  if(!identity?.privateKey)throw Error('この端末を登録してください。');
  let response;
  for(let attempt=0;attempt<2;attempt++){
    now=Math.max(Date.now(),now+1);
    const body=JSON.stringify(kind==='ping'?{v:1,kind,at:now}:{v:1,kind,at:now,bulk:option.bulk===true,rows:option.rows});
    const signed=new Uint8Array(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},identity.privateKey,new TextEncoder().encode(body)));
    const sig=btoa(String.fromCharCode(...signed)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
    try{
      // CORS simple POST. Safari no longer needs a custom-header preflight.
      response=await fetcher(url,{method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8'},body:JSON.stringify({body,sig}),credentials:'omit',redirect:'error',signal:AbortSignal.timeout(15000)});
      break;
    }catch(error){
      if(attempt===1)throw Error('接続が一時的に切れました。元の案件は端末に保存されています。');
      await new Promise(resolve=>setTimeout(resolve,400));
    }
  }
  if(!response.ok){
    if(response.status===401||response.status===403)throw Error('この端末はまだ登録されていません。');
    throw Error('同期を確認できませんでした。元の案件は端末に残っています。');
  }
  const result=await response.json();
  if(result.state!==(kind==='ping'?'paired':'saved'))throw Error('同期先の応答を確認できませんでした。');
 };
}
export function mountLive(listProjects){
 const $=id=>document.getElementById(id);
 const open=$('sync-open'),dialog=$('sync-dialog'),status=$('sync-status'),opt=$('sync-opt'),task=$('sync-task');
 const keybox=$('device-public-code'),stamp=$('sync-visible-status');
 for(const [k,v] of Object.entries(tasks))task.add(new Option(v||'共有しない',k));
 const read=()=>{const e=JSON.parse(localStorage.getItem(KEY)||'{}');return {paired:e.paired===true,active:e.active===true,entries:e.entries||{},dirty:e.dirty===true,revision:Number.isSafeInteger(e.revision)?e.revision:0};};
 const save=s=>localStorage.setItem(KEY,JSON.stringify(s));
 const store=browserDeviceStore();
 const send=signingClient(store);
 let tail=Promise.resolve();
 function locked(f){tail=tail.catch(()=>{}).then(()=>navigator.locks?navigator.locks.request(KEY,f):f());return tail;}
 function say(text){status.textContent=text;stamp.textContent=text;}
 function refresh(){
  try{const s=read();if(s.active)say(s.dirty?'保存済み・同期を確認中':'選択した案件の自動共有はオンです。');else if(s.paired)say('端末を確認できました。初回の一括共有を行ってください。');}
  catch{}
 }
 open.addEventListener('click',()=>{refresh();dialog.showModal();});
 $('sync-close').addEventListener('click',()=>dialog.close());
 $('device-generate').addEventListener('click',async()=>{
   try{
    const pub=await progressDevice({store}).pair();
    keybox.value='IROHA1.'+pub.x+'.'+pub.y;
    keybox.hidden=false;$('device-copy').hidden=false;
    say('登録コードをShineのチャットに送ってください。実案件はまだ送信されません。');
   }catch{say('登録コードを作れませんでした。このページをSafariで開き直してください。');}
 });
 $('device-copy').addEventListener('click',async()=>{
   try{await navigator.clipboard.writeText(keybox.value);say('登録コードをコピーしました。Shineのチャットに送ってください。');}
   catch{keybox.focus();keybox.select();say('選択した登録コードをコピーしてください。');}
 });
 $('device-auto').addEventListener('click',async()=>{
   const button=$('device-auto');
   button.disabled=true;
   try {
    const cfg=read();
    if(cfg.active){say('この端末の自動共有はすでにオンです。');return;}
    const projects=await listProjects();
    const review=candidates(projects,cfg.entries);
    if(!review.length){say('このブラウザに移せる案件がありません。案件が入っているブラウザで開いてください。');return;}
    if(review.length>500){say('500件を超えるため、一括共有から対象を選んでください。');return;}
    const pub=await progressDevice({store}).pair();
    localStorage.setItem(PENDING,JSON.stringify(review.map(({id,updatedAt})=>[id,updatedAt])));
    location.assign(PAIR+'#IROHA1.'+pub.x+'.'+pub.y);
   }catch {say('連携を始められませんでした。端末の案件はそのままです。');}
   finally{button.disabled=false;}
 });
 $('device-confirm').addEventListener('click',()=>void locked(async()=>{
   try{await send('ping');save({...read(),paired:true});refresh();}
   catch(e){say(e.message);}
 }));
 async function auto(){
   try{await locked(async()=>{
    const s=read();if(!s.paired||!s.active||!s.dirty)return;
    const records=await listProjects();
    await send('save',{rows:projectLiveRows(records,s.entries)});
    const newest=read();if(s.revision===newest.revision)save({...newest,dirty:false});
    say('共有案件の更新を同期しました。');
   });}catch(e){say(e.message);}
 }
 mountBulk({listProjects,getEntries:()=>read().entries,ready:()=>{try{return read().paired;}catch{return false;}},
  apply:reviewed=>locked(async()=>{
   const cfg=read();if(!cfg.paired)throw Error('この端末を登録してください。');
   const records=await listProjects();
   const {entries,added}=prepareBulk(records,cfg.entries,reviewed);
   if(!added)return 0;
   await send('save',{bulk:true,rows:projectLiveRows(records,entries)});
   const newest=read();
   const addedEntries=Object.fromEntries(Object.entries(entries).filter(([k])=>!Object.hasOwn(cfg.entries,k)));
   save({...newest,active:true,dirty:newest.revision!==cfg.revision,entries:{...newest.entries,...addedEntries}});
   refresh();if(newest.revision!==cfg.revision)void auto();return added;
  })});
 let pairingInFlight=false;
 async function finishPair(){
  if(pairingInFlight)return;
  pairingInFlight=true;
  try{
   const pending=JSON.parse(localStorage.getItem(PENDING)||'null');
   if(!Array.isArray(pending)||pending.length===0)return;
   say('端末を確認して、共有対象だけを一括で同期しています。');
   await locked(async()=>{
    const cfg=read();
    if(cfg.active){localStorage.removeItem(PENDING);refresh();return;}
    await send('ping');
    const projects=await listProjects(), review=new Map(pending);
    const {entries,added}=prepareBulk(projects,cfg.entries,review);
    if(!added)throw Error('同期する案件が見つかりませんでした。');
    await send('save',{bulk:true,rows:projectLiveRows(projects,entries)});
    save({...cfg,paired:true,active:true,dirty:false,entries});
    localStorage.removeItem(PENDING);
    say(added+'件を共有しました。次からは「保存」だけで自動で共有します。');
   });
  }catch(e){
   say(e.message);
  }finally{pairingInFlight=false;}
 }
 const here=new URL(location.href);
 const returned=here.hash==='#iroha-connected';
 if(returned){here.hash='';here.searchParams.delete('iroha');history.replaceState(null,'',here);}
 let interrupted=false;
 try{interrupted=localStorage.getItem(PENDING)!==null;}catch{}
 if(returned||interrupted||here.searchParams.get('iroha')==='setup'){
   queueMicrotask(()=>{if(!dialog.open)dialog.showModal();if(returned||interrupted)void finishPair();});
 }
 globalThis.addEventListener('online',()=>{void finishPair();void auto();});
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')void auto();});
 refresh();void auto();
 return {
  showProject(id){
   try{const cfg=read(),v=Object.hasOwn(cfg.entries,id)?cfg.entries[id]:null;opt.checked=!!v;task.value=v?.task||'none';opt.disabled=!cfg.active;task.disabled=!cfg.active;}
   catch{opt.checked=false;task.value='none';opt.disabled=true;task.disabled=true;}
  },
  saved(id){
   try{
    const cfg=read();if(!cfg.active)return true;
    const entries=Object.assign(Object.create(null),cfg.entries);
    if(!opt.checked&&!Object.hasOwn(entries,id))return true;
    if(opt.checked)entries[id]={alias:entries[id]?.alias||alias(),task:task.value};else delete entries[id];
    save({...cfg,entries,dirty:true,revision:cfg.revision+1});void auto();return true;
   }catch{return false;}
  },
  deleted(id){
   try{const cfg=read();if(!cfg.active||!Object.hasOwn(cfg.entries,id))return true;delete cfg.entries[id];save({...cfg,dirty:true,revision:cfg.revision+1});void auto();return true;}
   catch{return false;}
  }
 };
}


