(function(root){
'use strict';
function format(numbers){const unique=[...new Set(numbers)];if(unique.some(n=>!/^\+1\d{10}$/.test(n)))throw Error('Invalid phone number in export');return '[\n'+unique.map(n=>'  '+JSON.stringify(n)).join(',\n')+'\n]\n';}
async function collect(fetchPage,filters,onProgress=()=>{}){let after='',numbers=[],seen=new Set();for(;;){const r=await fetchPage({...filters,after});if(!Array.isArray(r.items)||r.items.some(n=>typeof n!=='string'||!/^\+1\d{10}$/.test(n)))throw Error('Unexpected export response');for(const n of r.items){if(!seen.has(n)){seen.add(n);numbers.push(n);}}onProgress(numbers.length);if(!r.next)break;if(!/^\d{10}$/.test(r.next)||r.next<=after)throw Error('Export cursor did not advance');after=r.next;}return format(numbers);}
root.SHDncExport={format,collect};
})(typeof window==='undefined'?globalThis:window);
