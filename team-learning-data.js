/* Shared sales-only directory and paginated reads for the Team pages. */
(()=>{
'use strict';
const isSales=p=>!!p&&(String(p.role||'').toUpperCase()==='SALES'||p.sales_enabled===true)&&p.listed!==false;
const inactive=p=>p.permission?.active===false||!!p.disabled_at;
const name=p=>p.display_name||p.email||'Sales associate';
async function read(client,table,fields,apply=q=>q,order='user_id'){
 const rows=[];for(let offset=0;;){const {data,error}=await apply(client.from(table).select(fields)).order(order,{ascending:true}).range(offset,offset+499);if(error)throw error;if(!data?.length)return rows;rows.push(...data);offset+=data.length;}
}
async function forMembers(client,table,fields,key,ids,apply=q=>q,order=key){
 const rows=[];for(let i=0;i<ids.length;i+=100)rows.push(...await read(client,table,fields,q=>apply(q.in(key,ids.slice(i,i+100))),order));return rows;
}
async function directory(client){
 const permissions=(await read(client,'team_permissions','user_id,role,sales_enabled,listed,active',q=>q.or('role.eq.SALES,sales_enabled.eq.true'))).filter(isSales);
 const byId=new Map(permissions.map(p=>[String(p.user_id),p]));
 const profiles=await forMembers(client,'callcenter_profiles','user_id,display_name,email,disabled_at','user_id',[...byId.keys()]);
 return profiles.filter(p=>byId.has(String(p.user_id))).map(p=>({...p,user_id:String(p.user_id),permission:byId.get(String(p.user_id))})).sort((a,b)=>name(a).localeCompare(name(b)));
}
const lessons=['Welcome to Steady Hands','Client Experience & Portal','Using the Outreach Platform','Commissions & Expectations'];
function lessonProgress(records){
 const byId=new Map();for(const r of records){const id=Number(r.lesson_id);if(r.lesson_id==null||!Number.isInteger(id)||id<0||id>=lessons.length)continue;const old=byId.get(id);if(!old||String(r.updated_at||'')>=String(old.updated_at||''))byId.set(id,r);}
 const rows=lessons.map((name,id)=>({name,record:byId.get(id)}));const completed=rows.filter(x=>x.record?.completed===true).length;
 return {rows,completed,status:completed===lessons.length?'complete':byId.size?'progress':'not-started'};
}
window.TeamLearningData={isSales,inactive,name,read,forMembers,directory,lessons,lessonProgress};
})();
