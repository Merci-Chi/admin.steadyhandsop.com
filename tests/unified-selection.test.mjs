import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const env={window:{}};
vm.runInNewContext(read('bulk-selection.js'),env);
const ids=['1','2','3','4','5','6'];
test('range selects in displayed order, Cmd/Ctrl toggle, additive ranges keep earlier choices',()=>{
 const s=env.window.SHSelection.create();
 s.click('1',ids);s.click('3',ids,{metaKey:true});s.click('6',ids,{ctrlKey:true,shiftKey:true});
 assert.deepEqual([...s.selected],['1','3','4','5','6']);
 s.click('5',ids,{ctrlKey:true});assert.equal(s.selected.has('5'),false);
 s.click('2',ids,{shiftKey:true});assert.deepEqual([...s.selected],['2','3','4','5']);
 s.setPage(['7','8']);s.setPage(['2','3'],false);assert.deepEqual([...s.selected],['4','5','7','8']);
 s.clear();s.click('1',ids,{shiftKey:true});assert.deepEqual([...s.selected],['1']);
});
test('editing text never hijacks select all, Escape clears selection',()=>{
 const s=env.window.SHSelection.create();
 assert.equal(s.key({key:'a',ctrlKey:true,target:{closest:()=>true}},ids),false);
 const e={key:'a',metaKey:true,preventDefault(){}};
 s.key(e,ids);assert.equal(s.selected.size,ids.length);s.key({...e,key:'Escape'},ids);assert.equal(s.selected.size,0);
});
test('existing table actions and directory views use the same range selection script',()=>{
 for(const name of ['users','client-directory','email-center','clients','newsletters','email-settings','leads','dnc'])assert.ok(read(name+'.html').includes('bulk-selection.js?'),name);
 assert.match(read('admin-leads.js'),/filter\(id=>!excluded.has/);
 assert.match(read('admin-dnc.js'),/SHDncExport.format\(chosen\)/);
});
test('profile connections require active admin and never include credentials',()=>{
 const sql=read('sql/client-provider-links.sql');
 assert.match(sql,/t.role='ADMIN' and t.active/);
 assert.match(sql,/where client_id=p_client and project_id=p_project/);
 assert.doesNotMatch(sql,/encrypted|refresh_token/i);
 assert.match(read('clients.html'),/client-provider-links.js/);
 assert.match(read('admin-clients.js'),/sh:client-profile/);
});
