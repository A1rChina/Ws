import {DurableObject} from 'cloudflare:workers'
import {blank,sample,apply} from './domain.mjs'
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}})
export class Ledger extends DurableObject{
 constructor(ctx,env){
 super(ctx,env)
 this.sql=ctx.storage.sql
 this.sql.exec('CREATE TABLE IF NOT EXISTS ledger (id INTEGER PRIMARY KEY, content TEXT)')
 }
 async fetch(req){
 const a=req.method==='POST'?await req.json():null
 const chunks=this.sql.exec('SELECT content FROM ledger ORDER BY id').toArray()
 let s=chunks.length?JSON.parse(chunks.map(c=>c.content).join('')):this.env.DEMO==='yes'?sample():blank()
 if(a){
 if(a.version!==s.version)return reply({error:'数据已更新，请刷新后重新操作'},409)
 try{apply(s,a)}catch(e){return reply({error:e.message},400)}
 }
 if(a||!chunks.length)this.ctx.storage.transactionSync(()=>{
 this.sql.exec('DELETE FROM ledger')
 const raw=JSON.stringify(s)
 for(let i=0;i<raw.length;){
 let end=Math.min(i+200000,raw.length)
 if(/[\uD800-\uDBFF]/.test(raw[end-1]))end--
 this.sql.exec('INSERT INTO ledger(content) VALUES(?)',raw.slice(i,end));i=end
 }
 })
 return reply({...s,demo:this.env.DEMO==='yes'})
 }
}
export default {async fetch(req,env){
 if(new URL(req.url).pathname!=='/api')return env.ASSETS.fetch(req)
 if(!['GET','POST'].includes(req.method))return reply({},405)
 if(env.DEMO!=='yes'){
 if(!env.APP_PASSWORD)return reply({error:'尚未配置应用密码'},503)
 const hash=s=>crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))
 if(!crypto.subtle.timingSafeEqual(await hash(req.headers.get('Authorization')||''),await hash('Bearer '+encodeURIComponent(env.APP_PASSWORD))))return reply({error:'请输入正确的访问密码'},401)
 }
 return env.STORE.getByName(env.DEMO==='yes'?'demo':'company').fetch(req)
}}
