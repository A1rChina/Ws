export const day=(offset=0)=>new Date(Date.now()+28800000+offset*86400000).toISOString().slice(0,10)
export const blank=()=>({orders:[],items:[],logs:[],version:0})
export function sample(){
 const s=blank()
 const names=['精密轴承 6204','铝合金外壳','传动齿轮 M2','电机支架','定位销 Φ8','密封圈 25mm','连接法兰','滑轨组件','冷轧钢板','铝坯','轴承钢坯']
 s.items=names.map((name,i)=>({sku:(i<8?'CP-':'YL-')+(1001+i),name,min:i<8?20:100,stock:[240,120,500,130,300,600,250,300,60,400,900][i],bom:i<8?[{sku:'YL-'+[1011,1010,1009][i%3],rate:1}]:[]}))
 const clients=['华辰精工','远航科技','恒信机械','创联电子','嘉和实业','博锐自动化','启明机电','云帆制造']
 s.orders=Array.from({length:16},(_,i)=>{
 const due=day([-2,-1,0,0,1,2,3,4,5,6,7,8,9,10,12,14][i]),qty=[600,400,500,350,800,600,400,300][i%8],done=[360,120,500,100,300,600,200,300][i]||0
 return {id:(i>13?'BF':'SO')+'-'+day().slice(2,7).replace('-','')+String(128-i),customer:i>13?'':clients[i%8],sku:s.items[i%8].sku,qty,due,plan:i===4||i===9||i===12?'':day(Math.floor((i-4)/2)),target:qty,done,sent:i===0?120:0,owner:['李明','陈晓','王磊'][i%3]}
 })
 for(let i=0;i<14;i++){
 for(const [kind,q] of [['完工入库',[260,410,330,520,260,400,280,320,540,420,680,510,830,720][i]],['交付出库',[120,210,270,180,320,230,180,160,320,250,430,340,580,460][i]]]){
 s.logs.unshift({date:day(i-13),kind,sku:s.items[i%8].sku,delta:kind==='完工入库'?q:-q,ref:'历史演示',who:'李明'})
 }}
 return s
}
export function analyze(s){
 const available=new Map(s.items.map(i=>[i.sku,i.stock])),needs=new Map(available)
 const rows=s.orders.map(o=>({...o,item:s.items.find(i=>i.sku===o.sku)})).sort((a,b)=>a.due.localeCompare(b.due))
 for(const r of rows){
 r.left=r.customer?r.qty-r.sent:r.qty-r.done
 r.ready=r.customer?Math.min(r.left,available.get(r.sku)):0
 available.set(r.sku,available.get(r.sku)-r.ready)
 r.pending=r.plan?Math.max(0,r.target-r.done):0
 r.gap=Math.max(0,r.left-r.ready-r.pending)
 r.late=r.left>0&&r.due<day()
 r.missing=[]
 }
 for(const r of [...rows].sort((a,b)=>a.plan.localeCompare(b.plan))){
 if(!r.left||!r.pending)continue
 for(const m of r.item.bom){
 const n=needs.get(m.sku)
 if(n<r.pending*m.rate)r.missing.push(m.sku+' 缺 '+(r.pending*m.rate-Math.max(0,n)))
 needs.set(m.sku,n-r.pending*m.rate)
 }}
 return rows
}
function check(ok,msg){if(!ok)throw Error(msg)}
function str(v,optional=false){check(typeof v==='string'&&v.length<=80&&(optional||v.trim()),'请填写完整，文字最多 80 字');return v.trim()}
function date(v){check(/^\d{4}-\d\d-\d\d$/.test(v)&&isFinite(Date.parse(v))&&new Date(v).toISOString().startsWith(v),'日期无效');return v}
function num(v,min=1){check(Number.isInteger(v)&&v>=min&&v<=10000000,'数量须为 '+min+' 至 10000000 的整数');return v}
export function apply(s,a){
 const get=k=>s.items.find(i=>i.sku===k)
 const move=(i,delta,kind,ref,who)=>{
 check(i.stock+delta>=0,'库存不足，无法出库 '+i.sku)
 i.stock+=delta
 s.logs.unshift({date:day(),kind,sku:i.sku,delta,ref,who:str(who)})
 }
 if(a.type==='item'){
 const sku=str(a.sku)
 check(!get(sku),'物料编码已存在')
 const i={sku,name:str(a.name),stock:0,min:num(a.min,0),bom:[]}
 s.items.push(i)
 if(a.qty)move(i,num(a.qty),'期初入库','期初',a.owner)
 }else if(a.type==='bom'){
 const i=get(a.sku)
 check(i&&Array.isArray(a.bom)&&a.bom.length<=50,'物料清单无效')
 i.min=num(a.min,0)
 i.bom=a.bom.map(m=>{check(get(m.sku)&&m.sku!==i.sku&&a.bom.filter(b=>b.sku===m.sku).length===1,'请检查物料编码或重复用料');return {sku:m.sku,rate:num(m.rate)}})
 }else if(a.type==='order'){
 check(Array.isArray(a.rows)&&a.rows.length&&a.rows.length<=500,'每次可导入 1 至 500 行')
 for(const r of a.rows){
 const id=str(r.id),sku=str(r.sku),qty=num(r.qty)
 check(!s.orders.some(o=>o.id===id),'单号重复 '+id)
 check(get(sku),'请先建立物料 '+sku)
 const customer=str(r.customer,r.reserve===true)
 s.orders.push({id,customer,sku,qty,due:date(r.due),owner:str(r.owner),done:0,sent:0,plan:'',target:qty})
 }
 }else if(a.type==='in'||a.type==='out'){
 check(get(a.sku),'物料不存在')
 move(get(a.sku),num(a.qty)*(a.type==='in'?1:-1),a.type==='in'?'其他入库':'其他出库',str(a.ref),a.owner)
 }else{
 const r=analyze(s).find(r=>r.id===a.id),o=s.orders.find(r=>r.id===a.id)
 check(r?.left,'订单不存在或已完成')
 if(a.type==='plan'){
 o.plan=date(a.plan);o.target=num(a.target,o.done+1);o.owner=str(a.owner)
 check(o.target<=o.qty&&(o.customer||o.target===o.qty),'请核对计划数量，备货须全量排产')
 }else if(a.type==='finish'){
 const q=num(a.qty)
 check(q<=r.pending,'超出待生产数量')
 for(const m of r.item.bom)move(get(m.sku),-q*m.rate,'生产耗用',o.id,a.owner)
 move(r.item,q,'完工入库',o.id,a.owner);o.done+=q
 }else if(a.type==='ship'){
 const q=num(a.qty)
 check(q<=r.ready,'超过按交期分配的可发量')
 move(r.item,-q,'交付出库',o.id,a.owner);o.sent+=q
 }else throw Error('未知操作')
 }
 s.version++
 return s
}
