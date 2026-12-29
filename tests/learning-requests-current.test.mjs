import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {eligible,learningSummary,learningDetails,trainingProgress,accountSetup,onboardingProgress} from '../supabase/functions/admin-onboarding/learning-core.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const validForm={complete:true,onboardingVersion:6,name:'Example',email:'test@example.com',phone:'7025550100',country:'United States',region:'Nevada',role:'Sales Associate',weeklyHours:20,paymentMethod:'paypal',paymentConsent:true,paymentDetail:'sensitive payout address',updatedAt:'2026-12-28T10:00:00Z'};
const user={created_at:'2026-10-12',email:'test@example.com',user_metadata:{steadyhands_onboarding:validForm,steadyhands_training:{completedLessons:[0,1,2,3]},steadyhands_onboarding_complete:true}};
test('current learning milestones are independently derived from real Auth fields',()=>{
 const p=learningSummary(user,null);assert.equal(p.onboarding.status,'complete');assert.equal(p.setup.status,'complete');assert.equal(p.training.status,'complete');
 assert.equal(learningSummary(user,{reset_at:'2026-12-29T00:00:00Z'}).onboarding.status,'not-started');assert.equal(learningSummary(user,{reset_at:'2026-12-29T00:00:00Z'}).training.status,'complete');
 assert.equal(trainingProgress({steadyhands_training:{completedLessons:[0,0,3,4,-1,'2']}}).count,2);
 assert.equal(accountSetup({...user,created_at:'2026-10-01'}).status,'exempt');
 assert.equal(onboardingProgress({steadyhands_onboarding:{...validForm,onboardingVersion:5}},null,user.email).status,'earlier');
 assert.equal(eligible({role:'ADMIN',sales_enabled:true}),false);assert.equal(eligible({role:'SALES',listed:false}),false);assert.equal(eligible({role:'SALES',listed:true}),true);
 assert.equal(learningDetails(user,null).payment.detailsRecorded,true);assert.ok(!JSON.stringify(learningDetails(user,null)).includes('sensitive payout address'));
});
test('learning resets require explicit confirmation and archive only one module, preserve agreements',()=>{
 const src=read('supabase/functions/admin-onboarding/index.ts');assert.match(src,/body\.confirm!=="RESET"/);assert.match(src,/user_metadata:\{\[key\]:null\}/);assert.match(src,/update\(resetFields\)/);assert.match(src,/event_type:"admin_reset_"\+module/);assert.doesNotMatch(src,/(agreement_status|agreement_version|signature_name|agreement_url|agreed_at): null/);assert.match(src,/Combined reset has been retired/);
 assert.match(read('admin-onboarding.js'),/sh\.composeRecipients/);assert.match(read('admin-onboarding.js'),/source:'auth_user'/);assert.match(read('communications-presets.js'),/setup-reminder/);
});
test('request filters cover both sources, closed and recoverable trash with source-specific IDs and dates',()=>{
 const ctx={};vm.createContext(ctx);vm.runInContext(read('ops-period.js'),ctx);vm.runInContext(read('admin-requests.js'),ctx);const d=ctx.SHRequestsCore,p=ctx.SHOpsPeriod;
 const web={id:'same',_source:'website',status:'new',created_at:'2026-12-28T12:00:00',company_name:'Sample'},portal={id:'same',_source:'portal',status:'submitted',request_type:'email',preferred_contact_value:'sample@example.com',created_at:'2026-12-29T12:00:00'};
 const deleted={...portal,id:'b',deleted_at:'2026-12-29'},closed={...web,id:'c',status:'cancelled'},all=[web,portal,deleted,closed];
 const f={tab:'all',source:'all',type:'all',period:'all',search:'',sort:'newest',from:'',to:''};
 assert.notEqual(d.keyOf(web),d.keyOf(portal));assert.equal(d.filterRows(all,f,p).length,3);assert.equal(d.filterRows(all,{...f,tab:'new'},p).length,2);assert.equal(d.filterRows(all,{...f,tab:'closed'},p).length,1);assert.equal(d.filterRows(all,{...f,tab:'deleted'},p).length,1);assert.equal(d.filterRows(all,{...f,search:'sample@example.com'},p).length,1);assert.equal(d.filterRows(all,{...f,period:'custom',from:'2026-12-29',to:'2026-12-29'},p).length,1);
 assert.equal(d.targetStatus(portal,'new'),'submitted');assert.equal(d.targetStatus(web,'closed'),'cancelled');assert.equal(d.targetStatus(portal,'closed'),'declined');assert.equal(d.safeWeb('javascript:alert(1)'),'');assert.equal(d.validEmail('test@example.com?bcc=x@y.com'),false);
});
test('requests preserve actions and perform verified recoverable updates, not physical deletion',()=>{
 const s=read('admin-requests.js');assert.match(s,/\.range\(from,from\+499\)/);assert.match(s,/deleted_at:null/);assert.match(s,/deleted_at:now/);assert.match(s,/\.select\('id'\)/);assert.doesNotMatch(s,/\.from\([^)]*\)\.delete\(/);assert.match(s,/function polishedTemplate/);assert.match(s,/SHContextEmail\?\.mount/);
 const h=read('requests.html');assert.match(h,/bulk-selection\.js/);assert.match(h,/ops-period\.js/);assert.match(h,/value="all">All sources/);assert.match(h,/task-table request-table/);
});
