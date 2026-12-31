import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {resolveObjectURL} from 'node:buffer';
const source=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const sandbox={window:{},URL,TextEncoder};
vm.runInNewContext(source('communications-presets.js'),sandbox);
vm.runInNewContext(source('communications.js').replace('if(!window.document)return;','if(!window.document){window.core={tokens,library,preview,secure,chunkSize,dedup,addresses,personVars,fill,families,metadata,ranked,organization,mergeOrganization,emojiChoices};return;}'),sandbox);
const {templates,rules}=sandbox.window.SHCommunicationsPresets;
const {tokens,library,preview,secure,chunkSize,dedup,addresses,personVars,fill}=sandbox.window.core;
test('Bilingual catalog has an English and Spanish counterpart for every preset',()=>{
 const keys=new Set(templates.map(t=>t.preset_key));
 assert.ok(keys.size>=100);
 for(const k of keys){
  const pair=templates.filter(t=>t.preset_key===k);
  assert.equal(pair.length,2,k);
  assert.equal(pair.map(t=>t.language).sort().join(),'en,es',k);
  assert.equal(tokens(pair[0]).sort().join(),tokens(pair[1]).sort().join(),k);
  for(const t of pair){
   assert.ok(t.subject&&t.name&&t.body&&t.category);
   assert.equal(Boolean(t.button_url),Boolean(t.button_label));
  }
 }
 assert.equal(rules.filter(r=>r.trigger_type!=='incoming').length,19);
 assert.ok(rules.every(r=>keys.has(r.preset_key)&&!r.enabled&&r.delivery_mode==='review'));
});
test('Saved overrides preserve built-ins in the other language and custom templates',()=>{
 const t=templates[0],copy={...t,id:'123',archived:true};
 const list=library([copy,{id:'custom',name:'Custom'}]);
 assert.equal(list.length,templates.length+1);
 assert.equal(list.find(x=>x.preset_key===t.preset_key&&x.language===t.language),copy);
});
test('Preview escapes markup, only allows secure links and renders a private sample',()=>{
 const html=preview({subject:'Hi {{first_name}}',body:'<script>alert(1)</script> **Dear** [visit](https://example.com)',button_url:'javascript:alert(1)',button_label:'Go'},{first_name:'<unsafe>'},true);
 assert.ok(html.includes('&lt;unsafe&gt;')&&html.includes('<strong>Dear</strong>')&&html.includes('Unsubscribe'));
 assert.ok(!/<script|href="javascript:/i.test(html));
 assert.ok(!secure('https://user:pass@example.com/')&&!secure('https://x.test/" onclick="x')&&secure('https://www.example.com/'));
});
test('Deduplication, linked emails, interpolation and attachment limits',()=>{
 const p={name:'Alex Lopez',email:'alex@example.com',emails:['ALEX@example.com','two@example.org','not-an-email']};
 assert.equal(addresses(p).length,2);
 assert.equal(dedup([p,{email:' ALEX@example.com '},{email:'missing'}]).length,1);
 assert.equal(fill('{{first_name}} {{email}} {{unknown}}',personVars(p,'sender@example.com')),'Alex alex@example.com {{unknown}}');
 assert.equal(chunkSize({},[],[p]),500);
 assert.ok(chunkSize({},[{base64:'A'.repeat(13*1024*1024)}],[p])===1);
});
test('All communication pages share site styles, authentication, navigation and selection',()=>{
 for(const page of ['email-center','email-automations','email-settings','welcome-letters','newsletters']){
  const html=source(page+'.html');
  for(const path of ['styles.css','auth-guard.js','admin-shell.js','bulk-selection.js','communications-presets.js','communications.js'])assert.ok(html.includes(path+'?'));
  assert.equal(html.match(/rel="stylesheet"/g).length,1);
  assert.ok(!html.includes('<style'));
 }
});


// Miniature form harness, no external services or browser dependencies.
function workspace({page='email-center',search='',initial=[],sessionId='admin',savedTemplates=[],savedRules=[],savedJobs=[]}={}){
 const nodes={},calls=[],removed=[];
 const attr=(s,k)=>s.match(new RegExp(k+'="([^"]*)"'))?.[1];
 class Element{
  constructor(){this.elements={};this.listeners={};this.classList={toggle(){}};this.value='';this.dataset={};this.textContent='';this.html=''}
  get innerHTML(){return this.html}
  set innerHTML(html){
   this.html=html;
   for(const match of html.matchAll(/<([a-z0-9]+)\b([^>]*)>/gi)){
    const id=attr(match[2],'\\bid');if(id)nodes[id]=new Element();
   }
   const form=nodes.scForm;
   if(!form)return;
   for(const [_,tag,attrs,inner] of html.matchAll(/<(textarea|select)\b([^>]*)>([\s\S]*?)<\/\1>|<(input)\b([^>]*)>/g)){
    const args=attrs||_.slice(6);
    const id=attr(args,'id'),name=attr(args,'name');
    const el=id?nodes[id]:new Element();
    if(!el)continue;
    el.value=tag==='select'?(attr((inner.match(/<option\b[^>]*\sselected(?:\s[^>]*)?>/)||[])[0]||inner,'value')||''):tag==='textarea'?inner:attr(args,'value')||'';
    if(name)form.elements[name]=el;
   }
  }
  showModal(){this.open=true}
  close(){this.open=false;this.listeners.close?.()}
  querySelectorAll(){return []}
  querySelector(){return new Element()}
  addEventListener(k,fn){this.listeners[k]=fn}
  scrollIntoView(){}
 }
 for(const id of ['scRoot','scView','scActions','scTabs','scNotice','scDialog'])nodes[id]=new Element();
 const people=[{source:'client',id:'p1',name:'Alex Rivera',email:'alex@example.com',emails:['sales@example.org']},{source:'crm',id:'p2',name:'Lead missing email',email:''}];
 const client={auth:{getSession:async()=>({data:{session:{access_token:'session-token',user:{id:sessionId}}}})},functions:{
  invoke:async(service,{body,headers})=>{
   calls.push({service,body,headers});
   const results={
    state:{isAdmin:true,templates:savedTemplates,rules:savedRules,jobs:savedJobs.map(({attachments,...job})=>job),total:savedJobs.length,mailboxes:[{email:'owner@example.com',active:true}]},
    forward_source:{job:savedJobs.find(j=>j.id===body.id)},
    recipients:{items:people,more:false,total:2},
    'resolve-recipients':{items:people,missing:[]},
    subscribers:{items:[{name:'Alex',email:'member@example.org',status:'subscribed'}],total:1},
    queue_batch:{queued:body.recipients?.length,skipped:0},
    save_template:{id:'template-id'},save_rule:{ok:true},library_preferences:{preferences:{},revision:0},save_library_preferences:{preferences:body.preferences,revision:body.revision+1}
   };
   return {data:results[body.action]};
  }
 }};
 const w={window:{steadyHandsCRMClient:client,steadyHandsAdminSession:{user:{id:'admin',email:'admin@example.org'}}},sessionStorage:{getItem:()=>JSON.stringify(initial),removeItem:k=>removed.push(k)},location:{search},URL,URLSearchParams,TextEncoder,Blob,atob,crypto:globalThis.crypto,confirm:()=>true,alert(){},FormData:class{constructor(f){return Object.entries(f.elements).map(([k,e])=>[k,e.value])}}};
 w.document=w.window.document={documentElement:{dataset:{adminPage:page}},getElementById:id=>nodes[id]};
 for(const file of ['communications-presets.js','ops-period.js','bulk-selection.js','communications.js'])vm.runInNewContext(source(file).replace("if(window.steadyHandsAdminSession)init();else window.addEventListener('steadyhands:admin-ready',init,{once:true});","window.test={refresh,handle,submit:()=>submit(Object.fromEntries(new FormData($('scForm')))),local:(a,id)=>localClick(a,id)};"),w);
 return {nodes,calls,removed,...w.window.test};
}
test('Admin composer resolves directory handoff, deduplicates private copies and requires a deliberate approval step',async()=>{
 const recipient={source:'client',id:'p1',name:'Alex',email:'alex@example.com'};
 const app=workspace({search:'?compose=directory&template=welcome',initial:[recipient]});
 await app.refresh();
 assert.deepEqual(app.removed,['sh.composeRecipients']);
 assert.match(app.nodes.scRows.innerHTML,/No email linked/);
 assert.match(app.nodes.scRows.innerHTML,/sales@example.org/);
 app.nodes.scAddresses.value='ALEX@example.com, second@example.org';
 await app.local('manual');await app.submit();await app.submit();
 assert.ok(app.calls.some(x=>x.service==='admin-client-directory'&&x.body.action==='resolve-recipients'));
 assert.equal(app.calls.filter(x=>x.body.action==='queue_batch').length,0);
 await app.submit();
 const batch=app.calls.find(x=>x.body.action==='queue_batch');
 assert.equal(batch.headers.Authorization,'Bearer session-token');
 assert.equal(batch.body.status,'review');
 assert.equal(batch.body.recipients.length,2);
 assert.equal(batch.body.recipients[0].variables.first_name,'Alex');
 assert.equal(batch.body.recipients[1].source,'manual');
});
test('A rule setup saves its built-in template before saving a disabled rule, without sending',async()=>{
 const app=workspace({page:'email-automations',search:'?tab=incoming'});
 await app.refresh();await app.handle('presetRule','ack');await app.submit();
 assert.equal(app.calls.map(x=>x.body.action).join(), 'state,save_template,save_rule,state');
 const rule=app.calls[2].body;
 assert.equal(rule.template_id,'template-id');
 assert.equal(rule.delivery_mode,'review');assert.ok(!rule.enabled);
});

test('Composer shows one English option per template and sends the selected saved translation to review',async()=>{
 const en=templates.find(t=>t.preset_key==='welcome'&&t.language==='en');
 const es={...templates.find(t=>t.preset_key==='welcome'&&t.language==='es'),id:'saved-es',subject:'Bienvenida personalizada'};
 const recipient={source:'client',id:'p1',name:'Alex Rivera',email:'alex@example.com'};
 const app=workspace({search:'?compose=directory&draft=1&template=welcome',initial:[recipient],savedTemplates:[es]});
 await app.refresh();
 const markup=app.nodes.scDialog.innerHTML;
 const menu=markup.match(/<select name="template_family"[^>]*>([\s\S]*?)<\/select>/)[1];
 assert.equal((menu.match(/value="preset:welcome"/g)||[]).length,1);
 assert.ok(menu.includes(en.name));assert.ok(!menu.includes(es.name));assert.ok(!menu.includes('· ES'));
 const form=app.nodes.scForm;
 assert.equal(form.elements.message_language.value,'en');
 const lang=form.elements.message_language;lang.value='es';lang.onchange({target:lang});
 assert.equal(form.elements.subject.value,es.subject);
 assert.match(app.nodes.scRendered.innerHTML,/Bienvenida personalizada/);
 await app.submit();
 await app.local('write'); // A return from review retains the selected translation.
 assert.equal(app.nodes.scForm.elements.message_language.value,'es');
 assert.equal(app.nodes.scForm.elements.template_family.value,'preset:welcome');
 await app.submit();await app.submit();
 const batch=app.calls.find(x=>x.body.action==='queue_batch').body;
 assert.equal(batch.language,'es');assert.equal(batch.template_id,'saved-es');
 assert.equal(batch.subject,es.subject);assert.equal(batch.status,'review');
 assert.equal(batch.recipients.length,1);assert.equal(batch.recipients[0].email,'alex@example.com');
 assert.equal(batch.recipients[0].variables.first_name,'Alex');
});
test('Automation template names are English and language selects the matching variant without enabling or sending',async()=>{
 const app=workspace({page:'email-automations',search:'?tab=incoming'});
 await app.refresh();await app.handle('presetRule','ack');
 const form=app.nodes.scForm,lang=form.elements.message_language;
 assert.equal(lang.value,'en');
 lang.value='es';lang.onchange({target:lang});
 await app.submit();
 const saved=app.calls.find(x=>x.body.action==='save_template').body;
 assert.equal(saved.language,'es');assert.equal(saved.preset_key,'ack');
 const rule=app.calls.find(x=>x.body.action==='save_rule').body;
 assert.equal(rule.template_id,'template-id');assert.ok(!rule.enabled);
 assert.ok(!('message_language' in rule));assert.ok(!('template_family' in rule));
 assert.ok(!app.calls.some(x=>x.body.action==='queue_batch'));
});

test('A changed account cannot act in a stale communications tab',async()=>{
 const app=workspace({sessionId:'another'});
 await assert.rejects(app.refresh(),/sign-in changed/);
 assert.equal(app.calls.length,0);
});


test('Personalized preview supports greetings, missing name fallback, logo, footer, and newsletter-only unsubscribe',()=>{
 const t={subject:'Hello {{first_name}}',body:'{{greeting}} {{first_name}}, {{requested_information}}',footer:'Contact support@steadyhandsop.com {{footer_note}}',field_defaults:{greeting:'Good afternoon',requested_information:'your logo',footer_note:'Thank you'}};
 assert.ok(tokens(t).includes('footer_note'));
 const vars=personVars({name:'mail@example.com',email:'mail@example.com'},'owner@example.com',{},'en',t.field_defaults);
 const html=preview(t,vars,false);
 assert.ok(html.includes('Good afternoon there, your logo')&&html.includes('mailto:support@steadyhandsop.com')&&html.includes('assets/logo.png')&&html.includes('Thank you'));
 assert.ok(!html.includes('Unsubscribe')&&!html.includes('{{'));
 assert.ok(preview(t,vars,true).includes('Unsubscribe'));
 assert.ok(preview({...t,field_defaults:{}},{},false).includes('[Requested information needed]'));
});

test('Catalog groups both languages in one family and ranks task matches above message body matches',()=>{
 const {families,metadata,ranked}=sandbox.window.core;
 const list=families(templates,'en');
 assert.equal(list.length,templates.length/2);
 const ticket=list.find(f=>f.t.preset_key==='ticket');assert.equal(ticket.variants.length,2);assert.equal(metadata(ticket.t).name,'Support request received');
 const thanks=list.find(f=>f.t.preset_key==='thanks');assert.ok(ranked(ticket,'support')>ranked(thanks,'support'));
 assert.equal(families(templates,'es').find(f=>f.t.preset_key==='ticket').t.language,'es');
});
test('Category-first library does not select automatically and preview opens only on explicit selection',async()=>{
 const app=workspace();await app.refresh();
 assert.match(app.nodes.scLibrary.innerHTML,/sc-folder-grid/);assert.equal(app.nodes.scPreview.innerHTML,'');
 await app.handle('folder','Support');assert.match(app.nodes.scLibrary.innerHTML,/Support request received/);assert.equal(app.nodes.scPreview.innerHTML,'');
 await app.handle('pick','ticket:en');assert.equal(app.nodes.scPreview.hidden,false);assert.match(app.nodes.scPreview.innerHTML,/We received your support request/);
 await app.handle('previewTab','fields');assert.match(app.nodes.scPreview.innerHTML,/Greeting/);
 await app.handle('closePreview');assert.equal(app.nodes.scPreview.hidden,true);assert.equal(app.nodes.scPreview.innerHTML,'');
 await app.handle('favorite','preset:ticket');await app.handle('libraryMode','favorites');assert.match(app.nodes.scLibrary.innerHTML,/Support request received/);
});

test('Check-ins & reviews offers bilingual Google review with exact link, optional emoji and QR',()=>{
 const t=templates.find(x=>x.preset_key==='google-review'&&x.language==='en');
 assert.equal(t.category,'Check-ins & reviews');
 assert.equal(t.button_url,'https://g.page/r/CYNTfdjhAocZEBM/review');
 assert.equal(t.field_defaults.emoji,'😁');
 assert.ok(templates.filter(x=>x.category==='Check-ins & reviews').length>=14);
 for(const x of ['😁','✅','😄','😊','🔥','💸','🩵','💙','💯'])assert.ok(sandbox.window.core.emojiChoices.includes(x));
 const html=preview(t,{first_name:'Alex'});
 assert.ok(html.includes(t.button_url)&&html.includes('google-review-qr.png')&&html.includes('😁')&&!html.includes('Unsubscribe'));
 const blank=preview(t,{first_name:'Alex',emoji:''});
 assert.ok(!blank.includes('😁')&&!blank.includes('{{emoji}}')&&!blank.includes('[Emoji needed]'));
 assert.equal(fill('Thanks {{emoji}}',{emoji:'None'}),'Thanks ');
 assert.ok(preview(t,{emoji:'🔥'}).includes('🔥'));
 assert.ok(!preview({...t,button_url:'https://example.com'},{emoji:'🔥'}).includes('google-review-qr.png'));
});
test('Independent template organization changes merge across devices; explicit deletion wins',()=>{
 const {organization,mergeOrganization}=sandbox.window.core;
 const base=organization({favorites:['preset:welcome'],folders:['Personal'],tags:{'preset:welcome':['new']}});
 const local=organization({...base,favorites:[],tags:{'preset:welcome':['client']}});
 const remote=organization({...base,favorites:['preset:welcome','preset:google-review'],folders:['Personal','Check-ins']});
 const merged=mergeOrganization(base,local,remote);
 assert.deepEqual(Array.from(merged.favorites),['preset:google-review']);
 assert.deepEqual(Array.from(merged.folders),['Personal','Check-ins']);
 assert.deepEqual(Array.from(merged.tags['preset:welcome']),['client']);
});
test('Check-ins template is discoverable by category and includes its QR preview',async()=>{
 const app=workspace();await app.refresh();
 await app.handle('folder','Check-ins & reviews');assert.match(app.nodes.scLibrary.innerHTML,/Send Google review request/);
 await app.handle('pick','google-review:en');assert.match(app.nodes.scPreview.innerHTML,/google-review-qr.png/);
});
test('Draft and sent rows and details can forward a new independent message with original attachments',async()=>{
 const base={mailbox_email:'owner@example.com',recipient:'original@example.org',cc:'visible@example.org',bcc:'hidden@example.org',body:'Original message',footer:'Original signature',button_label:'Visit',button_url:'https://example.com',language:'en',branded:true,created_at:'2026-12-31T19:00:00Z',updated_at:'2026-12-31T19:02:00Z',attachments:[{filename:'amendment.pdf',mimeType:'application/pdf',base64:'QUJD'}]};
 const jobs=[{...base,id:'one',status:'sent',subject:'Original subject'},{...base,id:'two',status:'draft',subject:'Fwd: Existing subject'},{...base,id:'three',status:'queued',subject:'Queued'}];
 const app=workspace({search:'?tab=sent',savedJobs:jobs});await app.refresh();
 assert.match(app.nodes.scView.innerHTML,/data-sc="forward" data-value="one"/);assert.match(app.nodes.scView.innerHTML,/data-sc="forward" data-value="two"/);
 assert.doesNotMatch(app.nodes.scView.innerHTML,/data-sc="forward" data-value="three"/);
 await app.handle('inspect','one');assert.match(app.nodes.scDialog.innerHTML,/data-sc="forward" data-value="one"/);
 await app.handle('forward','one');assert.match(app.nodes.scDialog.innerHTML,/Choose recipients/);
 assert.match(app.nodes.scPicked.textContent,/^0 private/);
 assert.ok(!app.calls.some(x=>x.body.action==='queue_batch'));
 await assert.rejects(app.submit(),/Select at least one valid email/);
 app.nodes.scAddresses.value='new@example.org';await app.local('manual');await app.submit();
 const form=app.nodes.scForm;
 assert.equal(form.elements.subject.value,'Fwd: Original subject');
 assert.match(form.elements.body.value,/Forwarded message[\s\S]+original@example.org[\s\S]+Original message[\s\S]+https:\/\/example.com[\s\S]+Original signature/);
 assert.doesNotMatch(form.elements.body.value,/hidden@example.org/);
 assert.match(app.nodes.scAttached.innerHTML,/amendment.pdf/);
 form.elements.body.value='Please see below.'+form.elements.body.value;
 await app.submit();assert.ok(!app.calls.some(x=>x.body.action==='queue_batch'));await app.submit();
 const copy=app.calls.find(x=>x.body.action==='queue_batch').body;
 assert.equal(copy.status,'review');assert.equal(copy.recipients.length,1);assert.equal(copy.recipients[0].email,'new@example.org');
 assert.equal(copy.attachments[0].filename,'amendment.pdf');assert.equal(copy.attachments[0].base64,'QUJD');assert.equal(copy.template_id,undefined);
 assert.ok(!app.calls.some(x=>x.body.action==='manage_job'));assert.equal(jobs[0].body,'Original message');
 await app.handle('forward','two');app.nodes.scAddresses.value='another@example.org';await app.local('manual');await app.submit();
 assert.equal(app.nodes.scForm.elements.subject.value,'Fwd: Existing subject');assert.match(app.nodes.scForm.elements.body.value,/Forwarded draft/);
 await app.local('removeFile','0');assert.doesNotMatch(app.nodes.scAttached.innerHTML,/amendment.pdf/);assert.equal(jobs[1].attachments.length,1);
 await app.submit();app.nodes.scForm.elements.delivery.value='draft';app.nodes.scForm.elements.delivery.onchange();await app.submit();
 const copies=app.calls.filter(x=>x.body.action==='queue_batch').map(x=>x.body);
 assert.equal(copies[1].status,'draft');assert.equal(copies[1].attachments.length,0);assert.notEqual(copies[0].batch_id,copies[1].batch_id);
});
test('Sent details provide local View and Download links with exact attachment bytes, while active content is download-only',async()=>{
 const attachment=(filename,mimeType,data)=>({filename,mimeType,base64:Buffer.from(data).toString('base64')});
 const pdf='%PDF-1.7\nExample',photo=Buffer.from([0xff,0xd8,0xff,0xd9]),text='A plain text attachment';
 const job={id:'sent-attachments',status:'sent',subject:'Documents',mailbox_email:'owner@example.com',recipient:'original@example.org',body:'Files attached.',created_at:'2026-12-31T19:00:00Z',updated_at:'2026-12-31T19:02:00Z',attachments:[attachment('amendment.pdf','application/pdf',pdf),attachment('photo.jpg','image/jpeg',photo),attachment('notes.txt','text/plain',text),attachment('unsafe.svg','image/svg+xml','<svg onload="alert(1)"/>'),attachment('office.docx','application/octet-stream','Office document')]};
 const app=workspace({search:'?tab=sent',savedJobs:[job,{...job,id:'sent-empty',attachments:[]}]});await app.refresh();
 assert.ok(!app.calls.some(c=>c.body.action==='forward_source'));
 await app.handle('inspect',job.id);
 const markup=app.nodes.scJobAttachments.innerHTML;
 for(const name of ['amendment.pdf','photo.jpg','notes.txt','unsafe.svg','office.docx'])assert.ok(markup.includes('download="'+name+'"'));
 for(const name of ['amendment.pdf','photo.jpg','notes.txt'])assert.ok(markup.includes('View '+name+' (opens in a new tab)'));
 assert.doesNotMatch(markup,/View unsafe\.svg|View office\.docx|<svg onload/);
 const downloadUrls=Object.fromEntries([...markup.matchAll(/href="(blob:[^"]+)" download="([^"]+)"/g)].map(m=>[m[2],m[1]]));
 assert.equal(resolveObjectURL(downloadUrls['amendment.pdf']).type,'application/pdf');assert.equal(await resolveObjectURL(downloadUrls['amendment.pdf']).text(),pdf);
 assert.deepEqual(Buffer.from(await resolveObjectURL(downloadUrls['photo.jpg']).arrayBuffer()),photo);
 assert.equal(resolveObjectURL(downloadUrls['notes.txt']).type,'text/plain');assert.equal(await resolveObjectURL(downloadUrls['notes.txt']).text(),text);
 assert.equal(resolveObjectURL(downloadUrls['unsafe.svg']).type,'application/octet-stream');
 assert.match(markup,/rel="noopener noreferrer"/);assert.equal(app.calls.filter(c=>c.body.action==='forward_source').length,1);
 app.nodes.scDialog.close();assert.equal(resolveObjectURL(downloadUrls['amendment.pdf']),undefined);
 await app.handle('inspect','sent-empty');assert.match(app.nodes.scJobAttachments.innerHTML,/No attachments/);
 assert.ok(!app.calls.some(c=>['queue_batch','manage_job'].includes(c.body.action)));
});
