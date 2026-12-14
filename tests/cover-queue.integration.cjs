// Run separately with @electric-sql/pglite installed. No network or production data.
const {PGlite}=require('@electric-sql/pglite'),assert=require('node:assert/strict'),fs=require('node:fs');
(async()=>{
const db=new PGlite(),read=id=>fs.readFileSync('supabase/migrations/'+id+'.sql','utf8');
const uid='11111111-1111-4111-8111-111111111111';
await db.exec(`
create role anon;create role authenticated; create role service_role;
create schema auth;create function auth.uid() returns uuid language sql as $$select '${uid}'::uuid$$;
create table auth.users(id uuid primary key);insert into auth.users values('${uid}');
create table public.profiles(id uuid,role text,membership_active boolean,membership_valid_until timestamptz);
insert into profiles values('${uid}','admin',true,null);
create table user_comics(id uuid primary key default gen_random_uuid(),user_id uuid,local_id text,status text,metadata jsonb,cover_locked boolean,custom_cover_path text,updated_at timestamptz default now());
create schema net;
create table net._http_response(id bigint,status_code int,headers jsonb,content text);
create sequence net.seq;
create function net.http_get(url text,headers jsonb,timeout_milliseconds integer) returns bigint language sql as $$select nextval('net.seq')$$;
`);
for(const f of ['20261213195000_master_source_cache','20261213195100_master_contributions','20261214080100_background_covers','20261214080200_process_cover_queue'])await db.exec(read(f));
const rows=async q=>(await db.query(q)).rows;
const item={id:'a',publisher:'Test',issueNr:'2',catalogHeader:'Name',masterSourceId:'gcd_777',notes:'private'};
const ins=async r=>db.query("insert into user_comics(user_id,local_id,status,metadata) values(auth.uid(),$1,'owned',$2)",['comics:'+r.id,{kind:'comics',record:r}]);
const call=async (action,r)=>(await db.query('select mc_cover_queue($1,$2) items',[action,JSON.stringify([r])])).rows[0].items;
const work=async()=>rows('select mc_run_cover_jobs()');
const state=async()=> (await rows("select state from mc_cover_jobs join user_comics on comic=id where local_id='comics:a'"))[0].state;
await ins(item);assert.deepEqual(await call('add',item),['a']);assert.deepEqual(await call('add',item),['a']);await work();assert.equal(await state(),'fetching');
await db.exec("insert into net._http_response values(1,429,'{\"retry-after\":\"3600\"}','');update mc_cover_jobs set due=now()");
await work();assert.equal(await state(),'waiting');
assert((await rows("select due>now()+interval '59 minutes' paused from mc_cover_jobs"))[0].paused);
await db.exec("update mc_master_source_gate set next_request=now();update mc_cover_jobs set due=now()");
await work();const cover='https://files1.comics.org/img/gcd/covers_by_id/1/w400/123.jpg';
await db.query('insert into net._http_response values(2,200,null,$1)',[JSON.stringify({api_url:'https://www.comics.org/api/issue/777/?format=json',cover,story_set:[]})]);
await db.exec('update mc_cover_jobs set due=now()');await work();
assert.equal(await state(),'done');const r=(await rows("select metadata from user_comics"))[0].metadata.record;
assert.equal(r.coverUrl,cover);assert.equal(r.notes,'private');
for(const id of ['b','c','d','e','f']){const x={...item,id};await ins(x);await call('add',x)}
await call('cancel',{id:'e'});
await db.exec(`update user_comics set metadata=jsonb_set(metadata,'{record,coverKey}','"manual"') where local_id='comics:b';
update user_comics set metadata=jsonb_set(metadata,'{record,issueNr}','"3"') where local_id='comics:c';
update user_comics set metadata=jsonb_set(metadata,'{deleted}','true') where local_id='comics:d';`);
await work();
assert.equal((await rows("select count(*)::int n from mc_cover_jobs where state='cancelled'"))[0].n,4);
assert.equal((await rows("select count(*)::int n from mc_cover_jobs where state='done'"))[0].n,2);
console.log('PASS: HTTP 429, server retry, cache, cancellation, deletion, manual replacement, edition changes');await db.close();
})().catch(e=>{console.error(e.message,e.where,e.detail);process.exitCode=1});
