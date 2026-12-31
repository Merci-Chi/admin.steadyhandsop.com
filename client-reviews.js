(()=>{
'use strict';
const $=id=>document.getElementById(id),db=()=>window.steadyHandsCRMClient;
const state={reviews:[],clients:[],sites:[],links:new Map(),edit:null,busy:false,selected:new Set()};
function el(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;}
const notice=(m='',err=false)=>{$('reviewNotice').textContent=m;$('reviewNotice').classList.toggle('ops-error',err)};
const formNotice=(m='',err=false)=>{$('reviewFormNotice').textContent=m;$('reviewFormNotice').classList.toggle('ops-error',err)};
const name=c=>c?[c.company_name,c.contact_name].filter(Boolean).filter((v,i,a)=>a.indexOf(v)===i).join(' · '):'Unlinked';
const date=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
function safe(raw){try{const s=String(raw||'').trim();if(!s||/\s/.test(s)||(/^[a-z][a-z0-9+.-]*:/i.test(s)&&!/^https?:\/\//i.test(s)))return null;const u=new URL(/^https?:\/\//i.test(s)?s:'https://'+s);return /^https?:$/.test(u.protocol)&&!u.username&&!u.password&&u.hostname.includes('.')?u:null;}catch{return null;}}
async function all(table,fields,active=false){const result=[];for(let n=0;;n+=500){let q=db().from(table).select(fields).order(fields.split(',')[0],{ascending:true}).range(n,n+499);if(active)q=q.is('deleted_at',null);const r=await q;if(r.error)throw r.error;result.push(...(r.data||[]));if((r.data||[]).length<500)return result;}}
function render(){
 const q=$('reviewSearch').value.toLowerCase().trim(),filter=$('reviewFilter').value;
 const reviews=state.reviews.filter(r=>{const client=state.clients.find(c=>c.id===state.links.get(r.id));return (filter==='all'||filter==='published'&&r.published||filter==='hidden'&&!r.published||filter==='unlinked'&&!client)&&(!q||[r.author,r.body,name(client),...(r.site_urls||[])].join(' ').toLowerCase().includes(q));});
 $('reviewCount').textContent=state.reviews.filter(r=>r.published).length+' published · '+state.reviews.length+' total';
 const list=$('reviewList');list.replaceChildren();if(!reviews.length){list.append(el('p','No matching reviews.'));return;}
 for(const r of reviews){const c=state.clients.find(c=>c.id===state.links.get(r.id)),article=el('article',undefined,'review-item'),main=el('div'),head=el('h3',r.author),meta=el('div',undefined,'review-meta'),stars=el('span','★'.repeat(r.rating)+'☆'.repeat(5-r.rating),'review-stars');stars.setAttribute('aria-label',r.rating+' out of 5 stars');meta.append(stars,el('span',r.reviewed_on),el('span',r.published?'Published':'Hidden','ops-badge '+(r.published?'good':'warn')),el('span','Order '+r.sort_order));
 const links=el('div',undefined,'review-links');if(c){const a=el('a',name(c));a.href='clients.html?client='+encodeURIComponent(c.id);links.append(a);}else links.append(el('span','Unlinked client'));
 for(const site of r.site_urls||[]){const u=safe(site);if(u){const a=el('a',u.hostname+ (u.pathname==='/'?'':u.pathname));a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';links.append(a);}}
 const edit=el('button','Manage','ops-btn');edit.type='button';edit.addEventListener('click',()=>open(r));main.append(head,meta,el('p',r.body,'review-preview'),links);article.append(main,edit);list.append(article);}
}
async function load(){if(state.busy)return;state.busy=true;notice('Loading reviews…');$('reviewAdd').disabled=true;try{
 const [reviews,clients,sites,links]=await Promise.all([all('sh_website_reviews','id,author,reviewed_on,rating,body,published,site_urls,sort_order'),all('admin_client_records','id,company_name,contact_name,site_url',true),all('admin_client_websites','id,client_id,company_name,site_url',true),all('sh_website_review_clients','review_id,client_id')]);
 state.reviews=reviews.sort((a,b)=>a.sort_order-b.sort_order||b.reviewed_on.localeCompare(a.reviewed_on)||a.id.localeCompare(b.id));state.clients=clients.sort((a,b)=>name(a).localeCompare(name(b)));state.sites=sites;state.links=new Map(links.map(r=>[r.review_id,r.client_id]));render();notice();$('reviewAdd').disabled=false;
 }catch(e){notice(e.message||'Unable to load reviews.',true);}finally{state.busy=false;}}
function options(client){const c=state.clients.find(c=>c.id===client),result=new Map();for(const site of [c?.site_url,...state.sites.filter(s=>s.client_id===client).map(s=>s.site_url)]){const s=String(site||'').trim();if(safe(s))result.set(s,s);}return [...result.values()];}
function renderSites(){
 const id=$('reviewClient').value,host=$('reviewSiteOptions'),urls=options(id);host.replaceChildren();
 if(!id){host.append(el('p','Choose a client to select website links.'));return;}
 if(!urls.length){host.append(el('p','This client has no website URL on file.'));return;}
 for(const u of urls){const label=el('label'),box=el('input');box.type='checkbox';box.value=u;box.checked=state.selected.has(u);box.addEventListener('change',()=>box.checked?state.selected.add(u):state.selected.delete(u));label.append(box,el('span',u));host.append(label);}
}
function open(r){state.edit=r?.id||null;$('reviewEditorTitle').textContent=r?'Edit review':'Add Google review';$('reviewAuthor').value=r?.author||'';$('reviewDate').value=r?.reviewed_on||date();$('reviewRating').value=r?.rating||5;$('reviewOrder').value=r?.sort_order??(state.reviews.length?Math.max(...state.reviews.map(x=>x.sort_order))+1:1);$('reviewBody').value=r?.body||'';$('reviewPublished').checked=r?.published??true;$('reviewDelete').hidden=!r;
 const select=$('reviewClient');select.replaceChildren(new Option('No linked client',''),...state.clients.map(c=>new Option(name(c),c.id)));const client=r?state.links.get(r.id):new URLSearchParams(location.search).get('client');select.value=state.clients.some(c=>c.id===client)?client:'';
 const allowed=options(select.value);state.selected=new Set((r?.site_urls||[]).filter(s=>allowed.includes(s)));if(!r&&allowed.length===1)state.selected.add(allowed[0]);renderSites();formNotice(r&&(r.site_urls||[]).length!==state.selected.size?'Some previously published links are no longer on this client record. Saving will remove those links.':'');$('reviewEditor').showModal();window.lucide?.createIcons();}
$('reviewClient').addEventListener('change',()=>{const urls=options($('reviewClient').value);state.selected=new Set(urls.length===1?urls:[]);renderSites();});
function setSaving(v){for(const id of ['reviewSave','reviewDelete','reviewClose','reviewCancel'])$(id).disabled=v;}
$('reviewForm').addEventListener('submit',async e=>{e.preventDefault();setSaving(true);formNotice('Saving…');try{
 const r=await db().rpc('sh_save_website_review',{p_id:state.edit,p_author:$('reviewAuthor').value,p_reviewed_on:$('reviewDate').value,p_rating:Number($('reviewRating').value),p_body:$('reviewBody').value,p_sort_order:Number($('reviewOrder').value),p_published:$('reviewPublished').checked,p_client:$('reviewClient').value||null,p_site_urls:[...state.selected]});
 if(r.error)throw r.error;$('reviewEditor').close();await load();notice('Review saved.');
 }catch(e){formNotice(e.message||'Unable to save review.',true);}finally{setSaving(false);}});
$('reviewDelete').addEventListener('click',async()=>{if(!state.edit||!confirm('Delete this saved review from the website? This does not change Google.'))return;setSaving(true);try{const r=await db().from('sh_website_reviews').delete().eq('id',state.edit).select('id');if(r.error)throw r.error;if(!r.data?.length)throw Error('Review could not be deleted.');$('reviewEditor').close();await load();notice('Review deleted from website.');}catch(e){formNotice(e.message||'Unable to delete review.',true);}finally{setSaving(false);}});
for(const id of ['reviewClose','reviewCancel'])$(id).addEventListener('click',()=>$('reviewEditor').close());
$('reviewEditor').addEventListener('cancel',e=>{if($('reviewSave').disabled)e.preventDefault();});
$('reviewAdd').addEventListener('click',()=>open(null));$('reviewRefresh').addEventListener('click',load);$('reviewSearch').addEventListener('input',render);$('reviewFilter').addEventListener('change',render);
if(window.steadyHandsAdminSession)load();else window.addEventListener('steadyhands:admin-ready',load,{once:true});
})();