import {test} from 'node:test';
import assert from 'node:assert/strict';
import {download} from '@breakcheck/input/download';

test('project URLs pin DNS and reject private addresses after HTTP redirects', async () => {
  const options = {allowHttp:true, resolve: async () => [{address:'93.184.216.34',family:4}]};
  for (const host of ['127.0.0.1','10.0.0.1','169.254.169.254','[::1]','[fd00::1]']) {
    const send = async () => ({statusCode:302,headers:{location:'http://'+host},destroy(){}});
    await assert.rejects(download('http://example.test', {...options,send}), /public addresses/);
  }
  const send = async () => Object.assign([Buffer.from('ok')], {statusCode:200,headers:{},destroy(){}});
  assert.equal((await download('http://example.test',{...options,send})).toString(),'ok');
});
