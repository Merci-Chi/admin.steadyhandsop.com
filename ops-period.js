(function(root){'use strict';
function range(period,now=new Date(),from='',to=''){
 const today=new Date(now);today.setHours(0,0,0,0);let a=new Date(today),b=new Date(today);b.setDate(b.getDate()+1);
 if(period==='all')return {start:null,end:null};
 if(period==='week'){a.setDate(a.getDate()-a.getDay());b=new Date(a);b.setDate(b.getDate()+7);}
 if(period==='last-week'){a.setDate(a.getDate()-a.getDay()-7);b=new Date(a);b.setDate(b.getDate()+7);}
 if(period==='month'){a.setDate(1);b=new Date(a.getFullYear(),a.getMonth()+1,1);}
 if(period==='last-month'){a=new Date(a.getFullYear(),a.getMonth()-1,1);b=new Date(a.getFullYear(),a.getMonth()+1,1);}
 if(period==='7'||period==='30')a.setDate(a.getDate()-Number(period)+1);
 if(period==='custom'){if(!/^\d{4}-\d\d-\d\d$/.test(from)||!/^\d{4}-\d\d-\d\d$/.test(to)||from>to)return null;a=new Date(from+'T00:00:00');b=new Date(to+'T00:00:00');if(!Number.isFinite(+a)||!Number.isFinite(+b))return null;b.setDate(b.getDate()+1);}
 return {start:a,end:b};
}
function includes(value,r){if(!r)return false;if(!r.start)return true;if(!value)return false;const d=new Date(/^\d{4}-\d{2}-\d{2}$/.test(value)?value+'T12:00:00':value);return d>=r.start&&d<r.end;}
function options(defaultValue='all'){return [['all','All time'],['today','Today'],['week','This week'],['last-week','Last week'],['month','This month'],['last-month','Last month'],['7','Last 7 days'],['30','Last 30 days'],['custom','Custom range']].map(([v,l])=>'<option value="'+v+'" '+(v===defaultValue?'selected':'')+'>'+l+'</option>').join('');}
root.SHOpsPeriod={range,includes,options};
})(typeof window==='undefined'?globalThis:window);
