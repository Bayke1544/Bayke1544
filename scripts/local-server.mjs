/* Local-only test environment. Does not connect to the live database. */
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync, mkdirSync, writeFileSync, unlinkSync, existsSync } from 'node:fs';
import worker from '../dist/server/index.js';
mkdirSync('.local-test',{recursive:true});
const sqlite=new DatabaseSync('.local-test/kahve.sqlite');
sqlite.exec('CREATE TABLE IF NOT EXISTS local_migrations (name TEXT PRIMARY KEY)');
for (const f of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort()) {
 if(sqlite.prepare('SELECT 1 FROM local_migrations WHERE name=?').get(f))continue;
 sqlite.exec('BEGIN');
 try {sqlite.exec(readFileSync('drizzle/'+f,'utf8'));sqlite.prepare('INSERT INTO local_migrations VALUES (?)').run(f);sqlite.exec('COMMIT');}catch(e){sqlite.exec('ROLLBACK');throw e}
}
const DB={prepare(sql){const p=sqlite.prepare(sql);return {bind(...params){return {async first(){return p.get(...params)},async all(){return {results:p.all(...params)}},async run(){return {meta:{changes:Number(p.run(...params).changes)}}}}}}}};
// Local preview R2 adapter stores files only in the ignored test directory.
mkdirSync('.local-test/turkubox',{recursive:true});
const bucketPath=key=>{if(!/^turkubox\/[0-9a-f]{32}$/.test(key))throw Error('Invalid local bucket key');return '.local-test/'+key};
const BUCKET={async put(key,data){writeFileSync(bucketPath(key),Buffer.from(data))},async get(key){const p=bucketPath(key);return existsSync(p)?{body:readFileSync(p)}:null},async delete(key){const p=bucketPath(key);if(existsSync(p))unlinkSync(p)}};
const OWNER_EMAIL='local-test@example.invalid';
const portArg=process.argv.indexOf('--port');
const port=Number(portArg>=0?process.argv[portArg+1]:process.env.KAHVE_LOCAL_PORT||process.env.PORT||8080);
const server=createServer(async(req,res)=>{
 try{
  const host=req.headers.host||'';
  if(!/^(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/.test(host)){console.error('Local preview rejected non-loopback Host:',host);res.writeHead(403);res.end('Local only');return}
  const url=new URL(req.url,'http://'+host);
  const headers=new Headers();
  for(const [k,v] of Object.entries(req.headers))if(v&&!k.startsWith('oai-authenticated-'))headers.set(k,Array.isArray(v)?v.join(','):v)
  // Test administrator is intentionally only available from this loopback server.
  // Use ?member=1 for member mode; the cookie keeps member mode across API requests.
  if(url.searchParams.has('member')){res.setHeader('Set-Cookie','kahve_local_member='+ (url.searchParams.get('member')==='1'?'1':'0')+'; Path=/; SameSite=Strict');res.writeHead(302,{Location:'/'});res.end();return}
  const memberMode=(req.headers.cookie||'').split(';').some(c=>c.trim()==='kahve_local_member=1');
  if(!memberMode){headers.set('oai-authenticated-user-id','local-owner');headers.set('oai-authenticated-user-email',OWNER_EMAIL)}
  if(url.pathname==='/signout-with-chatgpt'){res.writeHead(302,{Location:'/?member=1'});res.end();return}
  let chunks=[],size=0;for await(const c of req){size+=c.length;if(size>(url.pathname==='/api/turkubox-upload'?15*1024*1024+65536:145000)){res.writeHead(413);res.end();return}chunks.push(c)}
  const request=new Request(url,{method:req.method,headers,...(!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(chunks)}:{})});
  const r=await worker.fetch(request,{DB,BUCKET,OWNER_EMAIL});
  res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));
 }catch(e){console.error(e);if(!res.headersSent)res.writeHead(500);res.end('Local test error')}
});
server.listen(port,'127.0.0.1',()=>console.log('Kahve Zamanı yerel test: http://127.0.0.1:'+port));
