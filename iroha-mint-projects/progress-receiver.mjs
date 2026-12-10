import { createPublicKey, verify } from 'node:crypto';

const stages = new Set(['ご相談・見積もり','素材・情報待ち','制作中','お客様確認中','修正中','公開準備','公開済み','保留']);
const plans = new Set(['未定','ライト','スタンダード','プレミアム','その他']);
const tasks = new Set(['','見積もりを作成','素材を確認','初稿を作成','確認状況をチェック','修正を反映','公開前チェック','入金を確認']);
const header = ['案件の呼び名','制作段階','公開予定日','次にやること','制作プラン','見積額（円）','確定額（円）','入金額（円）','未入金額（円）'];
const MAX_ROWS = 500;
const money = v => v === '' || (Number.isSafeInteger(v) && v >= 0 && v < 1e12);
const day = d => typeof d === 'string' && (d === '' || (/^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10)===d));
export function acceptedRows(rows) {
  if (!Array.isArray(rows) || rows.length>MAX_ROWS) return false;
  const seen = new Set();
  for (const row of rows) {
    if (!Array.isArray(row) || row.length!==8) return false;
    const [alias,stage,date,task,plan,q,a,r]=row;
    if (typeof alias!=='string' || !/^案件-[a-f0-9]{12}$/.test(alias) || seen.has(alias) ||
        !stages.has(stage)||!day(date)||!tasks.has(task)||!plans.has(plan)||![q,a,r].every(money)) return false;
    seen.add(alias);
  }
  return true;
}
export function createReceiver({origin, trustedPublicJwk, publish, now=Date.now}) {
  const key = createPublicKey({key:trustedPublicJwk,format:'jwk'});
  if(key.asymmetricKeyType!=='ec'||key.asymmetricKeyDetails.namedCurve!=='prime256v1') throw Error('Use a P-256 device key');
  let lastAt = 0;
  let tail = Promise.resolve();
  const handle = async req => {
    if(req.headers.get('origin')!==origin) return new Response(null,{status:403});
    const headers={'Access-Control-Allow-Origin':origin,'Vary':'Origin','Cache-Control':'no-store'};
    const reply=(status)=>new Response(null,{status,headers});
    if(req.method==='OPTIONS') return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Methods':'POST','Access-Control-Allow-Headers':'content-type,x-iroha-signature'}});
    if(req.method!=='POST'||!req.headers.get('content-type')?.startsWith('application/json')) return reply(405);
    let raw;
    try {
      const stream=req.body?.getReader();
      if (!stream) return reply(400);
      const chunks=[];let size=0;
      while(true){const next=await stream.read();if(next.done)break;size+=next.value.byteLength;if(size>150000){await stream.cancel();return reply(413)}chunks.push(next.value);}
      raw=Buffer.concat(chunks);
    } catch {return reply(400);}
    const sig=req.headers.get('x-iroha-signature')||'';
    if(!/^[A-Za-z0-9_-]{86}$/.test(sig) || !verify('sha256',raw,{key,dsaEncoding:'ieee-p1363'},Buffer.from(sig,'base64url'))) return reply(401);
    let body;
    try {body=JSON.parse(raw.toString('utf8'));} catch {return reply(400);}
    if(!body || Object.keys(body).sort().join(',')!=='at,rows,v' || body.v!==1 ||
       !Number.isSafeInteger(body.at)||Math.abs(now()-body.at)>30000||!acceptedRows(body.rows)) return reply(400);
    const persist=async()=>{
      if(body.at<=lastAt || Math.abs(now()-body.at)>30000) return reply(409);
      const sheet=[header,...body.rows.map(row=>[...row,row[6]===''?'':Math.max(0,row[6]-(row[7]||0))])];
      try { await publish(sheet,body.at); } catch {return reply(502);}
      lastAt=body.at;
      return reply(204);
    };
    const pending=tail.then(persist);
    tail=pending.catch(()=>{});
    return pending;
  };
  return handle;
}

