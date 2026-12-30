import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
const read=n=>readFileSync(new URL('../'+n,import.meta.url),'utf8');
const ctx={};vm.runInNewContext(read('admin-alerts.js'),ctx);
const {aggregate,countValue,display,dayInPacific,sources,emailPages}=ctx.SHAdminAlertsCore;
test('Category alerts are exact sums of unique child destinations; capped presentation never affects totals',()=>{
 const counts=new Map([['develop.html',104],['preview-access.html',2],['bookings.html',4]]);
 assert.equal(aggregate(['develop.html','preview-access.html','develop.html'],counts).count,106);
 assert.equal(display(106),'99+');assert.equal(aggregate(['bookings.html'],counts).count,4);
 counts.set('develop.html',0);assert.equal(aggregate(['develop.html','preview-access.html'],counts).count,2);
 assert.equal(aggregate(['preview-access.html'],counts,new Set(['preview-access.html'])).stale,true);
 assert.equal(countValue(-1),null);assert.equal(countValue('99+'),null);
});
test('Only exact action queues are assigned to owning pages; bookings has a single polling owner',()=>{
 assert.equal(sources['requests.html'].length,2);
 assert.ok(!sources['bookings.html']);assert.ok(!sources['action-center.html']);assert.ok(!sources['index.html']);
 assert.equal(emailPages.length,3);
 assert.equal(dayInPacific(new Date('2026-12-29T03:00:00Z')),'2026-12-28');
 assert.match(read('admin-shell.js'),/data-alert-group/);assert.match(read('admin-shell.js'),/data-alert-page/);
 assert.match(read('admin-booking-alerts.js'),/SHAdminAlerts.set\('bookings.html',count\)/);
});

test('Client birthday reminders recur annually in Pacific time and acknowledgement applies only to one occurrence',()=>{
 const A=ctx.SHAdminAlertsCore;
 const now=new Date('2026-12-30T04:00:00Z'); // Dec 29 in Pacific
 const rows=[{id:'today',birthday:'2000-12-29'},{id:'newyear',birthday:'2000-01-02'},{id:'handled',birthday:'2000-01-01',birthday_acknowledged_on:'2027-01-01'},{id:'later',birthday:'2000-01-06'},{id:'removed',birthday:'2000-12-29',deleted_at:'2026-12-01'},{id:'missing',birthday:null}];
 assert.equal(A.birthdayOccurrence('2000-12-29',now).days,0);
 assert.equal(A.birthdayOccurrence('2000-01-02',now).date,'2027-01-02');
 assert.deepEqual(Array.from(A.birthdayAlerts(rows,now),x=>x.id),['today','newyear']);
 assert.equal(A.birthdayAlerts([rows[2]],new Date('2027-12-29T12:00:00Z'))[0].birthday_due_on,'2028-01-01');
 assert.equal(A.birthdayOccurrence('2000-02-29',new Date('2027-02-27T12:00:00Z')).date,'2027-02-28');
 assert.equal(A.birthdayOccurrence('2000-02-29',new Date('2028-02-27T12:00:00Z')).date,'2028-02-29');
 assert.equal(A.birthdayOccurrence('2000-02-30',now),null);
 assert.equal(A.sources['clients.html'][0].transform,A.birthdayAlerts);
});
