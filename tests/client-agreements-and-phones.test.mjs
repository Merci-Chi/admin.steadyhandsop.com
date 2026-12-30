import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const context={window:{},Date,Intl,URL};vm.createContext(context);
for(const p of ['admin-phone-format.js','admin-ops-workspace.js','client-agreement-versions.js'])vm.runInContext(read(p),context);
const {SHPhone:phone,SHOperationsCore:core,SHAgreementVersions:versions}=context.window;
test('North American contact numbers have the requested format and international numbers are preserved',()=>{
 for(const v of ['7021234567','17021234567','+17021234567','(702) 123-4567','+1(702)123-4567']){assert.equal(phone.format(v),'+1(702)123-4567');assert.equal(phone.canonical(v),'+17021234567');}
 assert.equal(phone.format('+44 20 7946 0958'),'+44 20 7946 0958');
 assert.equal(phone.format('7021234567 ext 2'),'7021234567 ext 2');
 assert.equal(phone.format(''), '');assert.equal(phone.format('20261229'),'20261229');
 assert.equal(phone.equal('7021234567','+1(702)123-4567'),true);
 assert.equal(phone.matches('+1(702)123-4567','702123'),true);
});
test('verified manual project signatures, CRM agreements and account signatures appear together while Trash and conflicts are excluded',()=>{
 const timestamp='2026-12-29T18:00:00Z';
 const raw={clients:[{id:'c1',portal_user_id:'u'},{id:'c2',portal_user_id:'other'}],agreements:[{id:'crm',signed:timestamp,crmid:'lead'}],portal:[{id:'portal',signed_at:timestamp,user_id:'u'},{id:'trashed',signed_at:timestamp,user_id:'u'}],projects:[{id:'project',signed_at:timestamp,user_id:'unlinked'},{id:'unsigned'},{id:'conflict',signed_at:timestamp,user_id:'other'}],links:[{client_id:'c1',source:'crm',external_id:'lead'}],recordLinks:[{record_type:'portal_project_agreements',record_id:'project',client_id:'c1'},{record_type:'portal_project_agreements',record_id:'unsigned',client_id:'c1'},{record_type:'portal_project_agreements',record_id:'conflict',client_id:'c1'}],trash:[{record_type:'portal_agreement_signatures',record_id:'trashed'}]};
 const rows=core.build('client-documents',raw);
 assert.deepEqual(Array.from(rows.filter(x=>!x.trashed&&x.clientId==='c1'&&x.status==='Signed'),x=>x.id),['crm','portal','project']);
 assert.equal(rows.find(x=>x.id==='conflict').relation,'Conflicting client links');
 assert.equal(rows.find(x=>x.id==='unsigned').status,'Not signed');
 const clients=read('admin-clients.js');assert.match(clients,/SHOperationsCore\?\.build\('client-documents'/);assert.match(clients,/client-documents\.html\?record=/);assert.match(clients,/readRows\('portal_project_agreements'/);assert.match(clients,/readRows\('agreements'/);assert.doesNotMatch(clients,/data-signature=/);
});
test('document detail fetches the saved signature together with the correct original or versioned text',()=>{
 const s=read('admin-ops-workspace.js');
 assert.match(s,/document,terms,signature,name,company,email,signed,accepted/);assert.match(s,/signature_png,acknowledged,signed_at/);assert.match(s,/safeDocument\(crm\?data.signature:data.signature_png,true\)/);assert.match(s,/signature\+agreement/);
 assert.match(s,/data\.terms==='Web Hosting Client Agreement \(2026-08-31\)'/);
 assert.match(versions['sample-v1'].source,/not the final binding agreement/);
 assert.match(versions['2026-10-14-project-v1'].body,/Electronic Signature and Records/);
 assert.match(versions['2026-10-09'].body,/Effective Date: October 9, 2026/);
 const b=readFileSync(new URL('../agreement-archive/Web-Hosting-Client-Agreement-2026-08-31.pdf',import.meta.url));assert.equal(createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex'),'229344b4b6241a1a550ed81d9bdb8e95d8654246');
});
