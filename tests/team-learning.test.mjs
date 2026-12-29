import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('sales staff require explicit sales eligibility and listed status; training counts real distinct lessons',()=>{
 const window={};vm.runInNewContext(read('team-learning-data.js'),{window});const d=window.TeamLearningData;
 assert.equal(d.isSales({role:'ADMIN'}),false);
 assert.equal(d.isSales({role:'CLIENT'}),false);
 assert.equal(d.isSales({role:'SALES',listed:false}),false);
 assert.equal(d.isSales({role:'SALES',listed:true}),true);
 assert.equal(d.isSales({role:'STAFF',sales_enabled:true}),true);
 assert.equal(d.lessonProgress([]).status,'not-started');
 const p=d.lessonProgress([{lesson_id:0,completed:true,updated_at:'2026-01-01'},{lesson_id:0,completed:true,updated_at:'2026-01-02'},{lesson_id:5,completed:true},{lesson_id:1,completed:false}]);
 assert.equal(p.completed,1);assert.equal(p.status,'progress');assert.equal(p.rows.length,4);
 assert.equal(d.lessonProgress([0,1,2,3].map(lesson_id=>({lesson_id,completed:true}))).status,'complete');
});
test('work hours exclude entire long gaps, deduplicate overlapping call time, and ignore did-not-call',()=>{
 const window={addEventListener(){}};const node={value:'',addEventListener(){}};const document={getElementById(){return node}};
 vm.runInNewContext(read('work-hours.js'),{window,document,Date});
 const w=window.SteadyHandsWorkHours;
 const call=(start,end,outcome='called')=>({user_id:'x',connected_at:'2026-12-28T'+start+':00',ended_at:'2026-12-28T'+end+':00',outcome});
 const [row]=w.compute([call('09:00','09:20'),call('09:10','09:30'),call('09:40','09:50'),call('11:00','11:10'),call('12:00','12:10','Did not call')],30);
 assert.equal(row.calls,4);assert.equal(row.recorded,50);assert.equal(row.excluded,70);assert.equal(row.active,60);
 assert.equal(w.rangeFor('custom',new Date(),'2026-12-29','2026-12-28'),null);
 const range=w.rangeFor('week',new Date(2026,11,28,12));assert.equal(range.start.getDate(),27);assert.equal(w.rangeFor('all').start,null);assert.equal(w.rangeFor('all').end,null);assert.equal(range.end.getDate(),29);
});
test('legacy Training bookmarks point to merged tab while Skills is still accessible directly',()=>{
 const window={},location={href:'https://admin.steadyhandsop.com/workspace.html'};
 vm.runInNewContext(read('workspace-routes.js'),{window,location,URL});const routes=window.SteadyHandsRoutes;
 assert.equal(routes.normalize('training.html?user=abc'),'onboarding.html?user=abc#training');
 assert.equal(routes.normalize('skills.html'),'skills.html');
 assert.match(read('training-redirect.js'),/onboarding\.html/);
 assert.match(read('onboarding.html'),/data-learning-tab="training"/);
 assert.match(read('admin-onboarding.js'),/action:'learning_list'/);
 assert.doesNotMatch(read('onboarding.html'),/admin-training\.js/);
});
