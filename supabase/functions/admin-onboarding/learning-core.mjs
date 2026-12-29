// Match the current onboarding and Outreach account-setup applications.
export const ONBOARDING_SECTIONS=['Welcome to Steady Hands','Personal information','Work preferences','Payment preferences'];
export const TRAINING_LESSONS=['Introduction + Training Disclaimer','Getting Started with Outreach','Making Calls','Post-Call Questionnaire'];
export const SETUP_SECTIONS=['Display name & password setup','Appearance & notifications','Default calling method'];
export const SETUP_ROLLOUT=Date.parse('2026-10-11T00:00:00Z');
const obj=x=>x&&typeof x==='object'&&!Array.isArray(x)?x:{};
const filled=x=>String(x??'').trim().length>0;
const date=x=>{const n=Date.parse(String(x??''));return Number.isFinite(n)?n:0};
const phone=x=>{const t=String(x??'').trim().replace(/(?:\s|^)(?:ext(?:ension)?\.?|x|#)\s*\d{0,8}\s*$/i,'');const n=t.replace(/\D/g,'').slice(0,15).length;return n===10||(t.startsWith('+')&&n>=11&&n<=15)};
export function eligible(p){const role=String(p?.role??'').toUpperCase();return !!p&&p.listed!==false&&(role==='SALES'||(p.sales_enabled===true&&!['ADMIN','MOD'].includes(role)))}
export function effectiveOnboarding(metadata,record){
 const o=obj(metadata?.steadyhands_onboarding);
 return date(record?.reset_at)>0&&date(o.updatedAt)<=date(record?.reset_at)?{}:o;
}
export function onboardingProgress(metadata,record,email){
 const o=effectiveOnboarding(metadata,record),saved=Object.keys(o).length>0,version=Number(o.onboardingVersion)||null;
 // Normalize only the same historical aliases as the live form.
 const state={...o,email:o.email||email,country:o.country|| (o.region?'United States':''),role:o.role==='Marketing Director'?'Digital Growth Coordinator':o.role,paymentMethod:o.paymentMethod==='applecash'?'applepay':o.paymentMethod};
 const sections=[
  saved,
  saved&&['name','phone','email','country','region'].every(k=>filled(state[k]))&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(state.email||'')&&phone(state.phone)&&['Sales Associate','Digital Growth Coordinator'].includes(state.role),
  saved&&[10,20].includes(Number(state.weeklyHours)),
  saved&&!!(state.paymentMethod&&state.paymentConsent&&(!['zelle','applepay','cashapp','paypal','other'].includes(state.paymentMethod)||(filled(state.paymentDetail)&&(state.paymentMethod!=='applepay'||phone(state.paymentDetail)))))
 ];
 const recordedComplete=saved&&o.complete===true;
 const legacyDatabase=!saved&&record?.status==='completed';
 let status='not-started';
 if(recordedComplete)status=version===6&&sections.every(Boolean)?'complete':'earlier';
 else if(saved)status='progress';
 else if(legacyDatabase)status='earlier';
 return {status,version,recordedComplete:recordedComplete||legacyDatabase,sections,step:saved?sections.findIndex(x=>!x):-1,updatedAt:saved?(o.updatedAt||null):record?.updated_at||null};
}
export function trainingProgress(metadata){
 const data=obj(metadata?.steadyhands_training);
 // The live training page ONLY reads and writes this Auth array, not training_progress.
 const completed=Array.isArray(data.completedLessons)?[...new Set(data.completedLessons.filter(i=>Number.isInteger(i)&&i>=0&&i<4))].sort((a,b)=>a-b):[];
 return {completed,count:completed.length,status:completed.length===4?'complete':completed.length?'progress':'not-started',updatedAt:data.updatedAt||null};
}
export function accountSetup(user){
 const created=date(user?.created_at);
 return {status:!created?'unknown':created<SETUP_ROLLOUT?'exempt':user?.user_metadata?.steadyhands_onboarding_complete===true?'complete':'pending'};
}
export function learningSummary(user,record){
 return {onboarding:onboardingProgress(user?.user_metadata,record,user?.email),setup:accountSetup(user),training:trainingProgress(user?.user_metadata)};
}
export function learningDetails(user,record){
 const m=obj(user.user_metadata),o=effectiveOnboarding(m,record);
 // Only display fields that the current form actually collects; no credential or payment account value.
 return {progress:learningSummary(user,record),personal:{name:o.name||null,email:o.email||user.email||null,phone:o.phone||null,country:o.country||null,region:o.region||null,role:o.role||null},work:{weeklyHours:o.weeklyHours??null},payment:{method:o.paymentMethod||null,consent:typeof o.paymentConsent==='boolean'?o.paymentConsent:null,detailsRecorded:filled(o.paymentDetail)},setupPreferences:{theme:m.steadyhands_theme||null,notifications:typeof m.steadyhands_notifications==='boolean'?m.steadyhands_notifications:null,callingMethod:m.steadyhands_calling_method||null}};
}
