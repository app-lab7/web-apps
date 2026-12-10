import test from 'node:test';
import assert from 'node:assert/strict';
import { progressDevice } from './progress-device.mjs';
import { createReceiver } from './progress-receiver.mjs';
import { sheetsSink } from './sheets-sink.mjs';

test('same enrolled device works in a fresh client session; recipient receives only projections',async ()=>{
  let stored, clock=Date.parse('2026-12-10T04:00:00Z'), captured;
  const store={get:async()=>structuredClone(stored),create:async v=>{if(stored)throw Error('exists');stored=structuredClone(v);}};
  const writes=[];
  const sink=sheetsSink({spreadsheetId:'dedicated_dummy_sheet',getAccessToken:async()=>'mock-service-token',fetchImpl:async(url,req)=>{
    assert.equal(req.headers.Authorization,'Bearer mock-service-token');
    writes.push(JSON.parse(req.body));
    return new Response('{}');
  }});
  let receiver;
  const origin='https://tracker.example.test';
  function openNewClient(){
    return progressDevice({store,now:()=>clock,send:async(url,req)=>{
      captured={url,req};
      return receiver(new Request(url,{...req,headers:{...req.headers,Origin:origin}}));
    }});
  }
  const first=openNewClient();
  const publicJwk=await first.pair();
  assert.equal(stored.privateKey.extractable,false);
  receiver=createReceiver({origin,trustedPublicJwk:publicJwk,publish:sink,now:()=>clock});
  const endpoint='https://sync.example.test/progress';
  let table=[[],['案件-000000000001','お客様確認中','2026-12-12','確認状況をチェック','プレミアム',9800,9800,1000,8800]];
  await first.submit(endpoint,table);
  assert.equal(writes[0].requests[0].updateCells.rows[1].values[8].userEnteredValue.numberValue,8800);
  const second=openNewClient(); // New session, no live client memory and no invocation of pair().
  clock+=5000;
  table[1][7]=9800;
  await second.submit(endpoint,table);
  assert.equal(writes.length,2);
  assert.equal(writes[1].requests[0].updateCells.rows[1].values[8].userEnteredValue.numberValue,0);
  assert.equal(writes[1].requests[1].updateCells.rows[1].values[0].userEnteredValue.stringValue,new Date(clock).toISOString());
  const replay=await receiver(new Request(captured.url,{...captured.req,headers:{...captured.req.headers,Origin:origin}}));
  assert.equal(replay.status,409);
  const altered=await receiver(new Request(captured.url,{...captured.req,body:captured.req.body.replace('9800','9801'),headers:{...captured.req.headers,Origin:origin}}));
  assert.equal(altered.status,401);
  clock+=5000; await second.submit(endpoint,[[]]);
  assert.equal(writes.at(-1).requests[0].updateCells.rows.length,1);
  clock+=1000;
  await assert.rejects(()=>second.submit(endpoint,[[],['REAL NAME','お客様確認中','2026-12-12','','ライト',1,1,0]]),/400/);
  assert.equal(writes.length,3);
});

test('HTTP adapter responds to preflight and route checks',async()=>{
 const {createProgressServer}=await import('./serve-progress.mjs');
 const server=createProgressServer(async r=>new Response(null,{status:r.method==='OPTIONS'?204:401}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try {
   const base='http://127.0.0.1:'+server.address().port;
   assert.equal((await fetch(base+'/progress',{method:'OPTIONS'})).status,204);
   assert.equal((await fetch(base+'/progress',{method:'POST',body:'test'})).status,401);
   assert.equal((await fetch(base+'/not-this-route')).status,404);
 } finally {await new Promise((r,j)=>server.close(e=>e?j(e):r()));}
});
