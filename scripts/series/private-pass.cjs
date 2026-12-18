function privatePass(owner,rows,write=false){
 if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(owner)||!Array.isArray(rows)||!rows.length||rows.length>100)throw Error('Cuenta o lote no válido');
 return `with u as materialized (select id,local_id,metadata->'record' r,updated_at,custom_cover_path,cover_locked from user_comics where user_id='${owner}' and status='owned' and coalesce(metadata->>'deleted','false')<>'true' and metadata->>'kind'='comics' and metadata#>>'{record,status}'='In Collection') ,
s as materialized (select j->0 g,j->>1 nr,j->2 fields,j->3 authors,j->>4 url,j->>5 gid from jsonb_array_elements('${JSON.stringify(rows).replaceAll("'","''")}'::jsonb) j),
hits as materialized (
select u.*,s.*,count(*)over(partition by u.id) choices
from u join s on s.g=jsonb_build_array(r->>'publisher',r->>'catalogHeader',r->>'volume',r->>'stage',r->>'startYear') and s.nr=r->>'issueNr'
where coalesce(r->>'isbn','')='' and coalesce(r->>'barcode','')='' and coalesce(r->>'gcdId','')='' and coalesce(r->>'coverKey','')='' and coalesce(r->>'coverUrl','')='' and custom_cover_path is null and coalesce(r->>'edition','')='' and coalesce(r->>'masterSourceId','')='' and coalesce(r->>'masterReconciledId','')='' and mc_master_book(r,false) is null
and (coalesce(r->>'title','')='' or lower(r->>'title') in (lower(r->>'catalogHeader'),lower(fields->>'title')))
and (coalesce(r->>'publicationDate','')='' or fields->>'publicationDate' is null or left(r->>'publicationDate',7)=fields->>'publicationDate' or length(r->>'publicationDate')=4 and left(fields->>'publicationDate',4)=r->>'publicationDate')
), p as materialized (
select h.*,
(select jsonb_object_agg(k,v) from jsonb_each(fields) f(k,v) where k in ('publicationDate','pages','format','color','title','creditSource') and coalesce(trim(r->>k),'')='' and length(v#>>'{}') between 1 and 350) meta,
(select jsonb_object_agg(k,v) from jsonb_each(authors) a(k,v) where k in ('artist','colorist','writer','cover_artist','inker','letterer','translator','unspecified') and coalesce(trim(r->'authors'->>k),'')='' and coalesce(trim(r->>k),'')='' and length(v#>>'{}') between 1 and 400 and coalesce(jsonb_typeof(r->'authors'),'object')='object') au,
case when (url like 'https://fichas.universomarvel.com/esp/portadas/%' or url like 'https://www.tebeosfera.com/T3content/img/T3_numeros/%' or url like 'https://d2pd4uvlyc8xm2.cloudfront.net/es/%') and not coalesce(cover_locked,false) and custom_cover_path is null and not exists(select from unnest(array['coverUrl','cover_url','coverKey','coverSourceUrl','coverSha256','coverRejectedAt','coverRejectedSource']) k where coalesce(r->>k,'')<>'') and coalesce(r->'coverUrls','[]')='[]' then url end cv
from hits h where choices=1 and not exists (select from jsonb_each_text(fields) v(k,val) where k='creditSource' and val !~ '^https://(fichas[.]universomarvel[.]com/esp/|www[.]tebeosfera[.]com/numeros/|marvex[.]es/public/comic/es/)')
),changes as materialized (
 select p.*,coalesce(meta,'{}')||case when au is null then '{}'::jsonb else jsonb_build_object('authors',coalesce(r->'authors','{}')||au) end||case when cv is null then '{}'::jsonb else jsonb_build_object('coverUrl',cv,'coverUrls',jsonb_build_array(cv),'coverSourceUrl',cv,'coverRemotePending',true) end delta from p
), eligible as materialized (
 select * from changes where delta<>'{}' and mc_master_book(r||delta,false) is null
), result as (${write ? `update user_comics t set metadata=jsonb_set(t.metadata,'{record}',e.r||e.delta)
from eligible e where t.id=e.id and t.user_id='${owner}' and t.status='owned' and t.updated_at=e.updated_at and t.metadata->'record'=e.r and t.custom_cover_path is not distinct from e.custom_cover_path and t.cover_locked is not distinct from e.cover_locked returning e.*,t.metadata->'record' saved` : `select e.*,r||delta saved from eligible e`})
select count(*) n,count(cv) covers,count(au) credits,count(meta) meta,count(*)filter(where delta ? 'authors' or meta is not null) enriched,count(*)filter(where meta?'pages') pages,count(*)filter(where meta?'title') title,count(*)filter(where meta?'publicationDate') dates,count(*)filter(where meta?'color') colors,count(*)filter(where au?'writer') writers,count(*)filter(where au?'artist') artists,count(*)filter(where au?'colorist') colorists,count(*)filter(where au?'cover_artist') portadistas,count(*)filter(where au?'inker') inkers,count(*)filter(where au?'letterer') lettering,count(*)filter(where saved<>r||delta) unexpected from result`;
}
module.exports=privatePass;
