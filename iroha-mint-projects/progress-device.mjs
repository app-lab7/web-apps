const DATABASE='iroha-minto-progress-device';
const STORE='credentials';

export function browserDeviceStore(index=globalThis.indexedDB) {
  let opening;
  function open() {
    return opening ??= new Promise((resolve,reject)=>{
      const r=index.open(DATABASE,1);
      r.onupgradeneeded=()=>r.result.createObjectStore(STORE);
      r.onsuccess=()=>{ const db=r.result; db.onversionchange=()=>{db.close();opening=undefined}; resolve(db); };
      r.onerror=()=>{opening=undefined;reject(r.error);};
      r.onblocked=()=>{opening=undefined;reject(new Error('ブラウザの進捗共有データを開けません。'));};
    });
  }
  async function perform(mode,operation) {
    const db=await open();
    return new Promise((resolve,reject)=>{
      const tr=db.transaction(STORE,mode);
      const req=operation(tr.objectStore(STORE));
      tr.oncomplete=()=>resolve(req.result);
      tr.onabort=()=>reject(tr.error || req.error);
      tr.onerror=()=>reject(tr.error || req.error);
    });
  }
  return {get:()=>perform('readonly',s=>s.get('device')),create:v=>perform('readwrite',s=>s.add(v,'device'))};
}

export function progressDevice({store=browserDeviceStore(),cryptoImpl=globalThis.crypto,send=globalThis.fetch,now=Date.now}={}) {
  let last=0;
  async function pair() {
    let identity=await store.get();
    if (!identity) {
      const key=await cryptoImpl.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
      const publicJwk=await cryptoImpl.subtle.exportKey('jwk',key.publicKey);
      identity={privateKey:key.privateKey,publicJwk};
      try { await store.create(identity); }
      catch(error) {
        const concurrent=await store.get();
        if(!concurrent) throw error;
        identity=concurrent;
      }
    }
    return identity.publicJwk;
  }
  async function submit(endpoint,projection) {
    const url=new URL(endpoint);
    if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash) throw Error('HTTPSの同期先を確認してください。');
    const identity=await store.get();
    if(!identity?.privateKey) throw Error('このブラウザの初回登録が必要です。');
    const at=Math.max(now(),last+1);
    last=at;
    // Projection is the nine-column allowlisted table; the server recalculates balance.
    const rows=projection.slice(1).map(row=>row.slice(0,8));
    const body=JSON.stringify({v:1,at,rows});
    const sig=new Uint8Array(await cryptoImpl.subtle.sign({name:'ECDSA',hash:'SHA-256'},identity.privateKey,new TextEncoder().encode(body)));
    const signed=btoa(String.fromCharCode(...sig)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
    const res=await send(url.href,{method:'POST',credentials:'omit',redirect:'error',headers:{'Content-Type':'application/json','X-Iroha-Signature':signed},body,signal:AbortSignal.timeout(15000)});
    if(!res.ok) throw Error('同期できませんでした（'+res.status+'）。');
  }
  return {pair,submit};
}

