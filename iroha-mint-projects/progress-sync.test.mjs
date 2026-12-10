import assert from 'node:assert/strict';
import { rowsFor,writeRequest,mountProgressSync } from './progress-sync.js';
const controls = new Map();
const get = id=>{
  if(!controls.has(id)) controls.set(id,{
    handlers:{}, value:'',checked:false,textContent:'',add(){},addEventListener(k,f){this.handlers[k]=f},
    showModal(){}, close(){}
  });
  return controls.get(id);
};
const storage=new Map();
const records=[{id:'a',customer:'PRIVATE NAME',title:'PRIVATE TITLE',preview:'https://example.invalid/private',notes:'PRIVATE NOTES',next:'PRIVATE NEXT',stage:'review',deadline:'2026-12-12',plan:'プレミアム',quoted:'9800',agreed:'9800',received:'1000'},{id:'b',stage:'ready',deadline:'2026-12-11'}];
Object.assign(globalThis,{
  localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
  Option: class {},
  document:{getElementById:get,createElement:()=>({}),head:{append:s=>s.onload()}},
  google:{accounts:{oauth2:{hasGrantedAllScopes:()=>true,initTokenClient:x=>({requestAccessToken:()=>x.callback({access_token:'mock',expires_in:3600})})}}}
});
Object.defineProperty(globalThis,'navigator',{value:{locks:{request:(_,f)=>f()}}});
const wire=[];
globalThis.fetch=async (url,request)=>{
  assert.equal(request.headers.Authorization,'Bearer mock');
  wire.push(JSON.parse(request.body));
  return {ok:true,json:async()=>({spreadsheetId:'example_test_id_only'})};
};
const stage=mountProgressSync(async()=>records);
assert.equal(wire.length,0);
stage.showProject('a');
assert.equal(get('sync-opt').checked,false);
get('sync-opt').checked=true;get('sync-task').value='review';
assert(stage.saved('a'));
assert.equal(wire.length,0);
get('sync-client').value='example.apps.googleusercontent.com';
await get('sync-connect').handlers.click();
assert.equal(wire.length,2);
const snapshot=()=>wire.at(-1).requests[0].updateCells;
const values=()=>snapshot().rows[1].values.map(x=>Object.values(x.userEnteredValue)[0]);
assert.match(values()[0],/^案件-[a-f0-9]{12}$/);
assert.deepEqual(values().slice(1),['お客様確認中','2026-12-12','確認状況をチェック','プレミアム',9800,9800,1000,8800]);
assert(!JSON.stringify(wire).includes('PRIVATE'));
assert(!JSON.stringify(wire).includes('example.invalid'));
assert(![...storage.values()].join('').includes('mock'));
const alias=values()[0];
records[0].received='9800';stage.showProject('a');assert(stage.saved('a'));
await new Promise(r=>setImmediate(r));
assert.equal(values()[0],alias);assert.equal(values()[8],0);
get('sync-opt').checked=false;assert(stage.saved('a'));
await new Promise(r=>setImmediate(r));
assert.equal(snapshot().rows.length,1);
assert.equal(snapshot().range.endRowIndex,501);
assert.equal(rowsFor(records,{}).length,1);
assert.equal(writeRequest(rowsFor(records,{})).requests.length,1);
console.log('PASS: consent, explicit sharing, projection, update, partial payment, opt-out and credential handling (mocked DOM/Google).');
