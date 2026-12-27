import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { runInNewContext } from 'node:vm';
import { encodeSnapshot, decodeSnapshot } from '../../client/src/offlineScore.mjs';
import { buildOfflineWorker } from '../../client/pwa/buildWorker.mjs';
const makeView=()=>({match:{id:'demo',lastSeq:90,scoreboard:{runs:12},batters:[],teams:[],overTotals:[]},balls:Array.from({length:90},(_,i)=>({seq:i+1,matchId:'demo',score:{runs:1},striker:{name:'A'}})),lastSeq:90,latestBall:null,recovered:3,token:'never-store',chat:['private']});
test('offline snapshot round-trips bounded public score only and resets recovered counter',()=>{
  const saved=encodeSnapshot(makeView(),100);assert.ok(!saved.includes('never-store')&&!saved.includes('private'));const view=decodeSnapshot(saved,200);assert.equal(view.lastSeq,90);assert.equal(view.balls.length,80);assert.equal(view.cachedAt,100);assert.equal(view.recovered,0);
});
test('offline snapshot rejects expired, corrupted and wrong-match data',()=>{
  assert.equal(decodeSnapshot('bad'),null);assert.equal(decodeSnapshot(encodeSnapshot(makeView(),0),46*86400000),null);const view=makeView();view.match.id='bad';assert.equal(decodeSnapshot(encodeSnapshot(view,100),200),null);
});
test('worker builds a coherent versioned shell from actual hashed assets and never handles APIs',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'krik-pwa-'));
  try{
    const dist=path.join(dir,'dist');await mkdir(path.join(dist,'assets'),{recursive:true});
    for(const file of ['index.html','manifest.webmanifest','icon-192.png','icon-512.png','assets/index-abc.js','assets/index-def.css'])await writeFile(path.join(dist,file),file);
    const plugin=buildOfflineWorker();plugin.configResolved({root:dir,build:{outDir:'dist'}});await plugin.closeBundle();const code=await readFile(path.join(dist,'sw.js'),'utf8');assert.match(code,/krikbuzz-shell-[a-f0-9]{16}/);assert.match(code,/assets\/index-abc\.js/);
    const events={};runInNewContext(code,{self:{addEventListener:(type,fn)=>events[type]=fn,location:{origin:'https://example.com'}},URL});
    let responses=0;for(const url of ['/api/auth/me','/api/matches','/ws','https://other.example/'])events.fetch({request:{url:new URL(url,'https://example.com').href,method:'GET',mode:'navigate'},respondWith:()=>responses++});assert.equal(responses,0);
    await writeFile(path.join(dist,'assets/index-abc.js'),'changed');await plugin.closeBundle();assert.notEqual((await readFile(path.join(dist,'sw.js'),'utf8')).split('\n')[0],code.split('\n')[0]);
  }finally{await rm(dir,{recursive:true,force:true});}
});
