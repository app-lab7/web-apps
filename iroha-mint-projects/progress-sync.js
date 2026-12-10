import { mountBulk, prepareBulk } from './bulk-share.mjs?v=1';
import { progressDevice } from './progress-device.mjs?v=1';
import { stages, plans } from './model.js?v=project-status';

const HEADER = ['案件の呼び名','制作段階','公開予定日','次にやること','制作プラン','見積額（円）','確定額（円）','入金額（円）','未入金額（円）'];
const LABELS = new Map(stages.map(([key,label]) => [key,label]));
const TASKS = {none:'',quote:'見積もりを作成',assets:'素材を確認',draft:'初稿を作成',review:'確認状況をチェック',revision:'修正を反映',publish:'公開前チェック',payment:'入金を確認'};
const KEY = 'iroha-mint-projects:progress-sync-v1';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const API = 'https://sheets.googleapis.com/v4/spreadsheets';
const LIMIT = 500;
const CLIENT_ID = /^[a-z0-9-]+\.apps\.googleusercontent\.com$/i;
const FILE_ID = /^[A-Za-z0-9_-]{10,150}$/;
const AMOUNT = /^\d{1,12}$/;
const amount = value => AMOUNT.test(String(value ?? '')) ? Number(value) : '';
const tab = '進捗同期';

export function rowsFor(projects, preferences) {
  const rows = [HEADER];
  for (const p of projects) {
    if (!Object.hasOwn(preferences, p.id) || !LABELS.has(p.stage)) continue;
    const entry = preferences[p.id];
    if (!entry || !/^案件-[0-9a-f]{12}$/.test(entry.alias) || !Object.hasOwn(TASKS, entry.task)) continue;
    if (rows.length > LIMIT) throw new Error('同期できる案件は500件までです。');
    let day = '';
    if (typeof p.deadline === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.deadline)) {
      const date = new Date(p.deadline);
      if (Number.isFinite(date.valueOf()) && date.toISOString().slice(0,10) === p.deadline) day = p.deadline;
    }
    const [q,a,r] = [p.quoted,p.agreed,p.received].map(amount);
    rows.push([entry.alias,LABELS.get(p.stage),day,TASKS[entry.task],plans.includes(p.plan) ? p.plan : '未定',q,a,r,a===''?'':Math.max(0,a-(r||0))]);
  }
  return rows;
}

export function writeRequest(rows) {
  if (rows.length > LIMIT + 1) throw new Error('同期できる案件は500件までです。');
  return {requests:[{updateCells:{range:{sheetId:0,startRowIndex:0,endRowIndex:LIMIT+1,startColumnIndex:0,endColumnIndex:HEADER.length},fields:'userEnteredValue',
    rows:rows.map(row=>({values:row.map(v=>({userEnteredValue:typeof v==='number'?{numberValue:v}:{stringValue:v}}))}))}}]};
}

export function mountProgressSync(listProjects) {
  const $ = id => document.getElementById(id);
  const dialog = $('sync-dialog'), input = $('sync-client'), status = $('sync-status'), link = $('sync-sheet');
  const opt = $('sync-opt'), task = $('sync-task'), open = $('sync-open');
  const endpoint = $('sync-server'), pairButton = $('sync-pair'), serverKey = $('sync-public-key');
  let device;
  const getDevice = () => device ??= progressDevice();
  for (const [key,label] of Object.entries(TASKS)) task.add(new Option(label || '共有しない',key));
  let token = '', expires = 0, gis;
  let tail = Promise.resolve();
  const read = () => { const x = JSON.parse(localStorage.getItem(KEY) || '{}'); return {file: x.file || '', client: x.client || '', entries: x.entries || {}, server: x.server || ''}; };
  const save = v => localStorage.setItem(KEY,JSON.stringify(v));
  function say(message) {
    status.textContent = message;
    try {
      const indicator = $('sync-indicator');
      indicator.hidden = !read().file && !read().server;
      indicator.textContent = message;
      if (read().server) open.textContent = '進捗共有';
      else if (read().file) open.textContent = token && Date.now() < expires ? '進捗共有' : '進捗共有（要再接続）';
    } catch { /* Keep local editing independent from sync preferences. */ }
  }
  function configureView(c) {
    input.value = c.client;
    endpoint.value = c.server;
    input.readOnly = Boolean(c.file);
    link.hidden = !FILE_ID.test(c.file);
    if (!link.hidden) link.href = 'https://docs.google.com/spreadsheets/d/' + c.file + '/edit';
  }
  async function api(path,body) {
    if (!token || Date.now() >= expires) throw new Error('Googleへの再接続が必要です。');
    const r = await fetch(API+path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
    if(r.status===401){ token=''; expires=0; throw new Error('Googleへの再接続が必要です。'); }
    if(!r.ok) throw new Error('シートに同期できませんでした（'+r.status+'）。');
    return r.json();
  }
  function serialize(work) {
    tail=tail.catch(()=>{}).then(()=>navigator.locks ? navigator.locks.request(KEY,work) : work());
    return tail;
  }
  function ready(c=read()) {
    return Boolean(c.server||(FILE_ID.test(c.file)&&token&&Date.now()<expires));
  }
  async function sendRows(c,rows) {
    if (c.server) await getDevice().submit(c.server,rows);
    else await api('/'+c.file+':batchUpdate',writeRequest(rows));
  }
  function run() {
    const work = async () => {
      const c = read();
      if (!c.server && !FILE_ID.test(c.file)) return;
      if (!c.server && (!token || Date.now() >= expires)) {
        say('案件は端末に保存済みです。Googleに再接続すると、最新の内容を同期します。');
        return;
      }
      try {
        const rows = rowsFor(await listProjects(), read().entries);
        await sendRows(c,rows);
        say((rows.length-1)+'件の共有情報を同期しました。');
      } catch(error) { say(error.message+' 端末の案件データは変更されていません。'); }
    };
    return serialize(work);
  }
  function identity() {
    if (!gis) gis = new Promise((resolve,reject) => {
      const script = document.createElement('script');
      script.src='https://accounts.google.com/gsi/client';
      script.onload=()=>resolve(globalThis.google.accounts.oauth2);
      script.onerror=()=>{ gis=undefined; script.remove(); reject(new Error('Googleの接続画面を読み込めませんでした。')); };
      document.head.append(script);
    });
    return gis;
  }
  open.addEventListener('click', () => {
    try {
      configureView(read());
      dialog.showModal();

    } catch { say('接続設定を読み込めません。'); dialog.showModal(); }
  });
  $('sync-close').addEventListener('click', ()=>dialog.close());
  pairButton.addEventListener('click', async () => {
    pairButton.disabled=true;
    try {
      const url = new URL(endpoint.value.trim());
      if (url.protocol!=='https:' || url.username || url.password || url.search || url.hash) throw Error('HTTPSの同期先を確認してください。');
      const publicJwk=await getDevice().pair();
      serverKey.hidden=false;
      serverKey.value=JSON.stringify(publicJwk);
      say('初回だけ、表示した公開情報を同期先の管理者に登録します。秘密鍵はこの端末から出ません。');
    } catch(error) { say(error.message); } finally { pairButton.disabled=false; }
  });
  $('sync-server-apply').addEventListener('click', async () => {
    try {
      const url=new URL(endpoint.value.trim());
      if (url.protocol!=='https:' || url.username || url.password || url.search || url.hash) throw Error('HTTPSの同期先を確認してください。');
      const c=read();
      c.server=url.href;
      save(c);
      await run();
    } catch(error) { say(error.message); }
  });

  $('sync-connect').addEventListener('click', async () => {
    const button = $('sync-connect');
    const client = input.value.trim();
    if (!CLIENT_ID.test(client)) { say('Google OAuthのウェブクライアントIDを入力してください。'); return; }
    button.disabled = true;
    try {
      const oauth = await identity();
      const response = await new Promise((resolve,reject) => {
        const clientObject = oauth.initTokenClient({
          client_id:client,scope:SCOPE,include_granted_scopes:false,callback:resolve,
          error_callback:()=>reject(new Error('Googleへの接続が完了しませんでした。'))
        });
        clientObject.requestAccessToken({prompt:read().file?'':'consent'});
      });
      if (response.error || !response.access_token || !oauth.hasGrantedAllScopes(response,SCOPE)) throw new Error('専用シートへのアクセスが許可されませんでした。');
      token = response.access_token;
      expires = Date.now() + Math.max(0,Number(response.expires_in)-60)*1000;
      const provision = async () => {
        const c = read();
        c.client = client;
        if (!c.file) {
          const sheet = await api('',{properties:{title:'イロハミント｜案件進捗（非公開）',locale:'ja_JP',timeZone:'Asia/Tokyo'},
            sheets:[{properties:{sheetId:0,title:tab,gridProperties:{rowCount:LIMIT+1,columnCount:HEADER.length,frozenRowCount:1}}}]});
          if (!FILE_ID.test(sheet.spreadsheetId)) throw new Error('専用シートを確認できませんでした。');
          c.file = sheet.spreadsheetId;
        }
        save(c); configureView(c);
      };
      if (navigator.locks) await navigator.locks.request(KEY,provision); else await provision();
      await run();
    } catch(error) { say(error.message); } finally { button.disabled=false; }
  });
  mountBulk({
    listProjects, getEntries:()=>read().entries, ready:()=>{try{return ready();}catch{return false;}},
    apply: reviewed=>serialize(async()=>{
      const settings=read();
      if(!ready(settings))throw Error('共有先が未接続です。先に接続してください。');
      const projects=await listProjects();
      const {entries,added}=prepareBulk(projects,settings.entries,reviewed);
      if(!added)return 0;
      const rows=rowsFor(projects,entries);
      const currentIds=new Set(projects.map(p=>p.id));
      if(rows.length-1!==Object.keys(entries).filter(id=>currentIds.has(id)).length)
        throw Error('共有前の件数確認に失敗しました。案件は送信していません。');
      try{await sendRows(settings,rows);}catch{throw Error('送信結果を確認できませんでした。案件の本体は端末に残っています。接続確認後にもう一度お試しください。');}
      const current=read();
      const addedEntries=Object.fromEntries(Object.entries(entries).filter(([id])=>!Object.hasOwn(settings.entries,id)));
      try{save({...current,entries:{...current.entries,...addedEntries}});}
      catch{throw Error('送信は完了しましたが、この端末に共有設定を保存できませんでした。再送前に接続先を確認してください。');}
      return added;
    })
  });
  try { if (read().server) void run(); else if (read().file) say('Googleに再接続すると最新の案件を同期します。'); } catch { /* Optional sync is unavailable. */ }
  return {
    showProject(id) {
      try {
        const v=read().entries[id];
        opt.checked=Boolean(v);
        task.value=v && Object.hasOwn(TASKS,v.task) ? v.task : 'none';
      } catch { opt.checked=false; task.value='none'; }
    },
    saved(id) {
      try {
        const c=read();
        if (opt.checked) c.entries[id]={alias:c.entries[id]?.alias || '案件-'+crypto.randomUUID().replaceAll('-','').slice(0,12),task:task.value};
        else delete c.entries[id];
        save(c); void run();
      } catch { return false; }
      return true;
    },
    deleted(id) {
      try { const c=read(); delete c.entries[id]; save(c); void run(); }
      catch { return false; }
      return true;
    }
  };
}


