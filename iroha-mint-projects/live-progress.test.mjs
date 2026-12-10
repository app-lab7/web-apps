import test from 'node:test';
import assert from 'node:assert/strict';
import { projectLiveRows, signingClient } from './live-progress.mjs';
test('only approved fields leave the project and the key remains local',async()=>{
 const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
 const r=projectLiveRows([{id:'a',stage:'review',plan:'プレミアム',customer:'PRIVATE PERSON',preview:'https://private.invalid',title:'PRIVATE TITLE',notes:'PRIVATE NOTES',next:'PRIVATE FREEFORM',deadline:'2026-12-29',quoted:'9800',agreed:'9800',received:'7000'}],{a:{alias:'案件-123456abcdef',task:'review'}});
 assert(!JSON.stringify(r).includes('PRIVATE'));
 assert.equal(r[0].paid_yen,7000);
 const sent=[];
 const call=signingClient({get:async()=>pair},'https://test.invalid',async (u,req)=>{
    assert.equal(req.credentials,'omit');
    assert.equal(req.headers['Content-Type'],'text/plain;charset=UTF-8');
    const envelope=JSON.parse(req.body);
    const sig=Buffer.from(envelope.sig,'base64url');
    assert(await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},pair.publicKey,sig,new TextEncoder().encode(envelope.body)));
    const b=JSON.parse(envelope.body);sent.push(b);
    return Response.json({state:b.kind==='ping'?'paired':'saved'});
 });
 await call('ping');await call('save',{rows:r,bulk:true});
 assert(!Object.hasOwn(sent[0],'rows'));
 assert.equal(sent[1].bulk,true);
 assert.equal(pair.privateKey.extractable,false);
});

