import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {startNearbyPresence} from '../src/scripts/nearbyPresence.js';

const apiBase='https://api.example.test';
const flush=()=>new Promise(resolve=>setImmediate(resolve));

function page({viewer=null, status=200, storage}={}) {
  const dom=new JSDOM('',{url:'https://wiki.example.test/',pretendToBeVisual:true});
  const win=dom.window;
  if(storage)Object.defineProperty(win,'localStorage',{value:storage});
  const calls=[];
  const timers=new Map();
  let id=0;
  win.setTimeout=(run,ms)=>{timers.set(++id,{run,ms});return id;};
  win.clearTimeout=key=>timers.delete(key);
  const dispose=startNearbyPresence({apiBase,getViewer:()=>viewer,win,doc:win.document,
    fetchImpl:async (url,options)=>{
      calls.push({url,options});
      return Response.json({intervalSeconds:20,timeoutSeconds:60},{status});
    },
  });
  return {calls,timers,storage:win.localStorage,
    signal(next){viewer=next;win.dispatchEvent(new win.CustomEvent('kamitsubaki-account-state',{detail:{viewer}}));},
    setStatus(next){status=next;},
    hide(){win.dispatchEvent(new win.Event('pagehide'));},
    fire(ms){const entry=[...timers].find(([, t])=>t.ms===ms);assert.ok(entry);timers.delete(entry[0]);entry[1].run();},
    close(){dispose();win.close();},
  };
}

test('anonymous cold start sends no requests; sign-in starts heartbeat and logout stops without an API probe', async t=>{
  const tab=page();
  t.after(()=>tab.close());
  await flush();
  assert.deepEqual(tab.calls,[]);
  tab.signal({userId:'viewer'});
  await flush();
  assert.equal(tab.calls.length,1);
  const [{url,options}]=tab.calls;
  assert.equal(url,apiBase+'/api/nearby/presence/heartbeat');
  assert.equal(options.credentials,'include');
  assert.deepEqual(Object.keys(JSON.parse(options.body)),['sessionId']);
  assert.ok([...tab.timers.values()].some(timer=>timer.ms===20000));
  tab.signal(null);
  await flush();
  assert.equal(tab.calls.length,1);
  assert.equal(tab.timers.size,0);
});

test('404 stays disabled across account-state events and 503 schedules a bounded retry', async t=>{
  const disabled=page({viewer:{userId:'viewer'},status:404});
  const retry=page({viewer:{userId:'viewer'},status:503});
  t.after(()=>{disabled.close();retry.close();});
  await flush();
  disabled.signal(null);
  disabled.signal({userId:'another-viewer'});
  assert.equal(disabled.calls.length,1);
  assert.equal(disabled.timers.size,0);
  retry.setStatus(200);
  retry.fire(60000);
  await flush();
  assert.equal(retry.calls.length,2);
  assert.ok([...retry.timers.values()].some(timer=>timer.ms===20000));
});

test('a lease elects one heartbeat tab and a follower takes over after pagehide', async t=>{
  const leader=page({viewer:{userId:'viewer'}});
  const follower=page({viewer:{userId:'viewer'},storage:leader.storage});
  t.after(()=>{follower.close();leader.close();});
  await flush();
  assert.equal(leader.calls.length,1);
  assert.equal(follower.calls.length,0);
  leader.hide();
  follower.fire(30000);
  await flush();
  assert.equal(follower.calls.length,1);
  assert.equal(leader.calls.length,1);
});
