/* Shared contact display. Keep canonical phone values separate from presentation. */
(function(root){
'use strict';
function nanp(value){
 const s=String(value??'').trim();
 if(!/^\+?[\d ().-]+$/.test(s))return '';
 const d=s.replace(/\D/g,'');
 if(d.length===11&&d.startsWith('1'))return d.slice(1);
 if(d.length===10&&!s.startsWith('+'))return d;
 return '';
}
function format(value){
 const s=String(value??'').trim(),n=nanp(s);
 return n?'+1('+n.slice(0,3)+')'+n.slice(3,6)+'-'+n.slice(6):s;
}
function canonical(value){const s=String(value??'').trim(),n=nanp(s);return n?'+1'+n:s;}
function equal(a,b){return canonical(a).replace(/[ ().-]/g,'')===canonical(b).replace(/[ ().-]/g,'');}
function matches(value,query){
 const q=String(query??'').trim();
 if(!q||!/^\+?[\d ().-]+$/.test(q))return false;
 const digits=q.replace(/\D/g,'');return !!digits&&canonical(value).replace(/\D/g,'').includes(digits);
}
root.SHPhone={format,canonical,equal,matches};
if(!root.document)return;
const contactInput=e=>e?.matches?.('input[type="tel"]')&&!e.readOnly&&!e.disabled;
// Format completed/pasted client numbers; other forms retain their provider-specific input conventions.
const clientPage=()=>root.document.documentElement.dataset.adminPage==='clients'||root.location?.pathname.endsWith('/leads.html');
root.document.addEventListener('focusout',e=>{if(clientPage()&&contactInput(e.target))e.target.value=format(e.target.value);});
root.document.addEventListener('input',e=>{
 if(!clientPage()||!contactInput(e.target))return;
 if(e.inputType==='insertFromPaste'||e.inputType==='insertReplacementText'||(e.inputType==='insertText'&&/^(?:[2-9]\d{9}|1\d{10}|\+1\d{10})$/.test(e.target.value)))e.target.value=format(e.target.value);
});
})(typeof window!=='undefined'?window:globalThis);
