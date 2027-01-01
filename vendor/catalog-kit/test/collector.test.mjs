import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { collectCatalog } from '../src/collector.mjs';
import { createGitHubClient } from '../src/github.mjs';
import { memoryCheckpoint } from '../src/round.mjs';
const config={topics:['covel-plugin','covel-plugins'],officialRepositories:[],seedRepositories:[],excludeRepositories:{},maxPluginsPerRepository:100};
test('shared collector revalidates all resumed membership and only acknowledges successful publication',async()=>{
  const checkpoint=memoryCheckpoint(),releaseCheckpoint=memoryCheckpoint();let publicNow=true,publications=0;
  const repo={id:42,full_name:'author/demo',private:false,disabled:false,archived:false,default_branch:'main',owner:{id:7,login:'author'},topics:['covel-plugin'],stargazers_count:0};
  const get=async endpoint=>{
    if(endpoint.startsWith('/search/'))return {incomplete_results:false,total_count:1,items:[repo]};
    if(endpoint==='/repos/author/demo')return repo;
    if(endpoint==='/repositories/42')return {...repo,private:!publicNow};
    if(endpoint.includes('/commits/'))return {sha:'a'.repeat(40),commit:{tree:{sha:'b'.repeat(40)}}};
    if(endpoint.includes('/git/trees/'))return {truncated:false,tree:[]};
    throw new Error(endpoint);
  };
  await assert.rejects(collectCatalog({kind:'plugins',config,get,checkpoint,releaseCheckpoint,onComplete:async()=>{publications++;throw new Error('ingestion offline');}}));
  assert.equal((await checkpoint.load()).acknowledged,false);
  publicNow=false;
  const result=await collectCatalog({kind:'plugins',config,get,checkpoint,releaseCheckpoint,onComplete:async catalog=>{publications++;assert.equal(catalog.entries.length,0);}});
  assert.equal(result.entries.length,0);assert.equal(publications,2);assert.equal((await checkpoint.load()).acknowledged,true);
});

test('protocol 2 invalidates stale pre-0.4.0 protocol 1 checkpoints',async()=>{
  const checkpoint=memoryCheckpoint(),releaseCheckpoint=memoryCheckpoint();
  await checkpoint.save({configHash:'old-protocol-1-hash',names:['author/demo'],completed:{'author/demo':{repo:{id:42,full_name:'author/demo',owner:{id:7}},entries:[{id:'old-legacy'}],issues:[]}},acknowledged:false});
  const repo={id:42,full_name:'author/demo',private:false,disabled:false,archived:false,default_branch:'main',owner:{id:7,login:'author'},topics:['covel-plugin'],stargazers_count:0};
  let fetchedRepo=0;
  const get=async endpoint=>{
    if(endpoint.startsWith('/search/'))return {incomplete_results:false,total_count:1,items:[repo]};
    if(endpoint==='/repos/author/demo'){fetchedRepo++;return repo;}
    if(endpoint==='/repositories/42')return repo;
    if(endpoint.includes('/commits/'))return {sha:'a'.repeat(40),commit:{tree:{sha:'b'.repeat(40)}}};
    if(endpoint.includes('/git/trees/'))return {truncated:false,tree:[]};
    if(endpoint.includes('/tags?'))return [];
    throw new Error(endpoint);
  };
  await collectCatalog({kind:'plugins',config,get,checkpoint,releaseCheckpoint,onComplete:async catalog=>{assert.equal(catalog.entries[0].problems[0],'missing-manifest');}});
  assert.equal(fetchedRepo,1);
});

test('850-repo fixture completes final reconciliation and publishes across bounded 850-request runs',async()=>{
  const totalRepos=850;
  const manifestText=JSON.stringify({id:'author.demo',version:'1.0.0',covel:'>=0.1.0-0',license:'MIT',title:{en:'Demo'},summary:{en:'Demo plugin'}});
  const manifestSha=createHash('sha1').update(`blob ${Buffer.byteLength(manifestText)}\0${manifestText}`).digest('hex');
  const manifestB64=Buffer.from(manifestText).toString('base64');
  const indexText='export default {};\n';
  const indexSha=createHash('sha1').update(`blob ${Buffer.byteLength(indexText)}\0${indexText}`).digest('hex');
  const repos=Array.from({length:totalRepos},(_,i)=>({
    id:i+1,
    full_name:`author/repo-${String(i+1).padStart(4,'0')}`,
    private:false,disabled:false,archived:false,default_branch:'main',
    owner:{id:1000+i,login:'author'},topics:['covel-plugin'],stargazers_count:0,
  }));
  const byName=new Map(repos.map(r=>[r.full_name,r]));
  const byId=new Map(repos.map(r=>[r.id,r]));
  const reconcileCalls=new Map();

  const fetchImpl=async(url)=>{
    const u=new URL(url);
    const json=(body)=>new Response(JSON.stringify(body),{status:200,headers:{'content-type':'application/json'}});
    if(u.pathname==='/search/repositories'){
      const q=u.searchParams.get('q')??'';
      if(q.includes('topic:covel-plugins'))return json({incomplete_results:false,total_count:0,items:[]});
      const page=Number(u.searchParams.get('page')??'1');
      const start=(page-1)*100;
      return json({incomplete_results:false,total_count:totalRepos,items:repos.slice(start,start+100)});
    }
    const repoMatch=/^\/repos\/(author\/repo-\d+)$/.exec(u.pathname);
    if(repoMatch)return json(byName.get(repoMatch[1]));
    const liveMatch=/^\/repositories\/(\d+)$/.exec(u.pathname);
    if(liveMatch){
      const id=Number(liveMatch[1]);
      reconcileCalls.set(id,(reconcileCalls.get(id)??0)+1);
      return json(byId.get(id));
    }
    const commitMatch=/^\/repos\/author\/repo-(\d+)\/commits\/main$/.exec(u.pathname);
    if(commitMatch){
      const sha=commitMatch[1].padStart(40,'0');
      return json({sha,commit:{tree:{sha:commitMatch[1].padStart(40,'1')}}});
    }
    if(u.pathname.includes('/git/trees/')){
      return json({truncated:false,tree:[
        {path:'plugin.json',type:'blob',mode:'100644',size:Buffer.byteLength(manifestText),sha:manifestSha},
        {path:'index.ts',type:'blob',mode:'100644',size:Buffer.byteLength(indexText),sha:indexSha},
      ]});
    }
    if(u.pathname.includes(`/git/blobs/${manifestSha}`)){
      return json({encoding:'base64',size:Buffer.byteLength(manifestText),content:manifestB64});
    }
    if(u.pathname.endsWith('/tags'))return json([]);
    throw new Error(`Unexpected GitHub endpoint: ${u.pathname}${u.search}`);
  };

  const checkpoint=memoryCheckpoint(),releaseCheckpoint=memoryCheckpoint();
  const baseTime=Date.parse('2026-10-29T12:00:00.000Z');
  let published=null,runs=0;
  while(!published&&runs<20){
    runs++;
    const get=createGitHubClient({token:'test',fetchImpl,maxRequests:850,maxWaitMs:1000});
    try{
      published=await collectCatalog({
        kind:'plugins',config,get,checkpoint,releaseCheckpoint,
        now:new Date(baseTime+runs*60_000),
        onComplete:async(catalog)=>{assert.equal(catalog.entries.length,totalRepos);},
      });
    }catch(error){
      if(error.status!==429)throw error;
    }
  }
  assert.ok(published,'Expected 850-repo collection to complete and publish across bounded runs');
  assert.equal(published.entries.length,totalRepos);
  assert.equal(reconcileCalls.size,totalRepos);
  assert.ok(runs>1&&runs<20,`Expected multi-run bounded completion, got ${runs} runs`);
  assert.equal((await checkpoint.load()).acknowledged,true);
  assert.equal((await releaseCheckpoint.load()).acknowledged,true);

  // Freshness expiry forces stale reconciled entries to be re-fetched live.
  const freshCheckpoint=memoryCheckpoint(),freshReleaseCheckpoint=memoryCheckpoint();
  const singleConfig={...config,topics:['covel-plugin']};
  const singleRepo=repos[0];
  let liveChecks=0,failSecondRepo=true;
  const twoRepos=[repos[0],repos[1]];
  const freshGet=async(endpoint)=>{
    if(endpoint.startsWith('/search/'))return {incomplete_results:false,total_count:2,items:twoRepos};
    if(endpoint.startsWith('/repos/')&&!endpoint.includes('/commits/')&&!endpoint.includes('/git/')&&!endpoint.includes('/tags'))return byName.get(endpoint.slice('/repos/'.length));
    if(endpoint===`/repositories/${singleRepo.id}`){liveChecks++;return singleRepo;}
    if(endpoint===`/repositories/${repos[1].id}`){
      if(failSecondRepo){const err=new Error('budget');err.status=429;throw err;}
      return repos[1];
    }
    if(endpoint.includes('/commits/'))return {sha:'a'.repeat(40),commit:{tree:{sha:'b'.repeat(40)}}};
    if(endpoint.includes('/git/trees/'))return {truncated:false,tree:[]};
    if(endpoint.includes('/tags'))return [];
    throw new Error(endpoint);
  };
  await assert.rejects(collectCatalog({kind:'plugins',config:singleConfig,get:freshGet,checkpoint:freshCheckpoint,releaseCheckpoint:freshReleaseCheckpoint,now:new Date(baseTime),reconcileMaxAgeMs:60_000,onComplete:async()=>{}}));
  assert.equal(liveChecks,1);
  // Advance past reconcileMaxAgeMs: repo 1 must be revalidated live rather than reused.
  failSecondRepo=false;
  await collectCatalog({kind:'plugins',config:singleConfig,get:freshGet,checkpoint:freshCheckpoint,releaseCheckpoint:freshReleaseCheckpoint,now:new Date(baseTime+120_000),reconcileMaxAgeMs:60_000,onComplete:async(c)=>{assert.equal(c.entries.length,2);}});
  assert.equal(liveChecks,2);
});
