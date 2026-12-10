import test from 'node:test';
import assert from 'node:assert/strict';
import {candidates,mountBulk,prepareBulk} from './bulk-share.mjs';
import {rowsFor} from './progress-sync.js';

const fixtures=[
{id:'first',title:'PRIVATE TITLE',customer:'PRIVATE CUSTOMER',stage:'review',plan:'プレミアム',deadline:'2026-12-30',preview:'https://private.invalid/preview',notes:'PRIVATE NOTE',next:'PRIVATE FREEFORM',quoted:'9800',agreed:'9800',received:'6000',updatedAt:'v1'},
{id:'second',title:'Another',stage:'working',plan:'ライト',updatedAt:'v1'},
{id:'third',title:'Not selected',stage:'working',updatedAt:'v1'},
];
const base=structuredClone(fixtures);

test('filtered bulk projection keeps local records intact and repeated import does not duplicate',()=>{
 const review=new Map([['first','v1'],['second','v1']]);
 const aliases=['案件-111111111111','案件-222222222222'];
 const {entries,added}=prepareBulk(fixtures,{},review,()=>aliases.shift());
 assert.equal(added,2);assert.deepEqual(fixtures,base);
 const rows=rowsFor(fixtures,entries);
 assert.equal(rows.length,3);assert.equal(rows[1][8],3800);
 assert(!JSON.stringify(rows).includes('PRIVATE'));assert(!JSON.stringify(rows).includes('private.invalid'));
 assert.equal(candidates(fixtures,entries)[0].id,'third');
 const repeat=prepareBulk(fixtures,entries,review,()=>{throw Error('must not regenerate identity');});
 assert.equal(repeat.added,0);assert.deepEqual(rowsFor(fixtures,repeat.entries),rows);
});
test('stale previews stop, without changing selection or preferences',()=>{
 const preview=new Map([['first','v0']]);
 const entries={};
 assert.throws(()=>prepareBulk(fixtures,entries,preview),/更新されました/);
 assert.deepEqual(entries,{});
});
test('UI starts unchecked, supports select all and cancel, and requires a live connection to send',async()=>{
 class Element {
  constructor(){this.handlers={};this.children=[];}
  addEventListener(n,f){this.handlers[n]=f;}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(){this.children=[];}
  showModal(){this.open=true;}
  close(){this.open=false;}
 }
 const elements=new Map();
 globalThis.document={getElementById(id){if(!elements.has(id))elements.set(id,new Element());return elements.get(id);},createElement(){return new Element();}};
 const get=id=>document.getElementById(id);
 let linked=false, applied=[];
 mountBulk({listProjects:async()=>fixtures,getEntries:()=>({}),ready:()=>linked,apply:async p=>{applied.push([...p]);return p.size;}});
 await get('bulk-open').handlers.click();
 assert.equal(get('bulk-send').disabled,true);
 get('bulk-all').handlers.click();
 assert.match(get('bulk-status').textContent,/3件/);
 await get('bulk-send').handlers.click();
 assert.match(get('bulk-status').textContent,/未接続/);
 assert.equal(applied.length,0);
 get('bulk-none').handlers.click();assert.equal(get('bulk-send').disabled,true);
 get('bulk-close').handlers.click();assert.equal(get('bulk-dialog').open,false);
 await get('bulk-open').handlers.click();
 get('bulk-candidates').children[0].children[0].checked=true;
 get('bulk-candidates').children[0].children[0].handlers.change();
 linked=true;
 await get('bulk-send').handlers.click();
 assert.deepEqual(applied,[[['first','v1']]]);
 assert.match(get('sync-status').textContent,/1件を一括共有/);
});
