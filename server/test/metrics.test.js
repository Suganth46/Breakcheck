import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {metrics, observe} from '../src/middleware/metrics.js';

test('metrics correlate a comparison without logging credentials or raw URLs',async t=>{
  const app = express();
  const log = t.mock.method(console,'info',()=>{});
  app.use(observe);
  app.post('/:id/comparisons', (_,res)=>res.end());
  app.get('/metrics', metrics);
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await new Promise(resolve=>server.once('listening',resolve));
  const url='http://127.0.0.1:'+server.address().port;
  const res=await fetch(url+'/private/comparisons?key=hidden',{method:'POST'});
  const id=res.headers.get('x-request-id');
  const data=await (await fetch(url+'/metrics')).text();
  assert.ok(id && data.includes(id) && log.mock.calls[0].arguments[0].includes(id));
  assert.ok(data.includes('breakcheck_comparison_duration_seconds_count{route="/:id/comparisons",method="POST"} 1'));
  assert.doesNotMatch(data+log.mock.calls[0].arguments[0],/private|hidden/);
  process.env.NODE_ENV='production';
  assert.equal((await fetch(url+'/metrics')).status,404);
});
