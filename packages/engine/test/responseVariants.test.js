import assert from 'node:assert/strict';
import test from 'node:test';
import { addImpactReport } from '@breakcheck/engine';

const row = { method:'GET', path:'/users', location:'response', field:'id' };
const change = {...row, type:'field_removed', severity:'breaking', status:'404', mediaType:'application/json'};
const clients = [{}, {status:'404',mediaType:'application/json'}, {status:'200'}, {mediaType:'application/xml'},
  {status:'2XX'}, {status:'default'}].map((filter,id) => ({id,field_usage:[{...row,...filter}]}));
function ids(overrides) {
  const report = addImpactReport({changes:[{...change,...overrides}]},clients);
  return report.changes[0].affected_clients.map(c => c.id);
}
test('only disjoint response variants exclude readers', () => {
  assert.deepEqual(ids({}), [0,1,5]);
  assert.deepEqual(ids({status:'2XX'}), [0,2,4,5]);
  assert.deepEqual(ids({status:'200',mediaType:'APPLICATION/JSON; charset=utf-8'}), [0,2,4,5]);
  assert.deepEqual(ids({status:'default',mediaType:'*/*'}), [0,1,2,3,4,5]);
  assert.deepEqual(ids({status:undefined,mediaType:undefined}), [0,1,2,3,4,5]);
  assert.deepEqual(ids({type:'endpoint_removed',field:null}), [0,1,2,3,4,5]);
});
