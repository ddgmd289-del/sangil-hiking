const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');
const source=html.slice(html.indexOf('function recoverNativeGps(){'),html.indexOf('function refreshGpsDiagnostics(){'));
const now=Date.now(), start=now-240000;
const p=(meters,seconds,accuracy=5)=>({lat:35,lon:128+meters/91000,t:start+seconds*1000,accuracy});
function replay(points,pauseReason='auto',state='paused'){
 const trip={state,pauseReason,restStarted:start+30000,started:start,points:[p(0,20)],distance:0,rests:[],restMs:0,activity:'걷기'};
 const ctx={trip,window:{SangilNative:{getTrackBackup:()=>points.map(q=>JSON.stringify({lat:q.lat,lng:q.lon,time:q.t,accuracy:q.accuracy})).join('\n')}},km:(a,b)=>Math.abs(a.lon-b.lon)*91,persist(){},updateStats(){},draw(){},console,Date,Number,Math,Set,Array,JSON};
 vm.runInNewContext(source+'\nrecoverNativeGps();',ctx);return {trip,ctx};
}
const motion=[p(0,30),p(15,40),p(30,50),p(45.1,60),p(60,70),p(75,80)];
let r=replay(motion);assert.equal(r.trip.state,'running');assert.equal(r.trip.restStarted,null);assert.ok(r.trip.distance>=.074,'screen-off auto-pause recovers movement');assert.equal(r.trip.restMs,0);
const distance=r.trip.distance;vm.runInNewContext(source+'\nrecoverNativeGps();',r.ctx);assert.equal(r.trip.distance,distance,'replay is idempotent');
r=replay([p(0,30),p(2,40),p(-3,50),p(4,60),p(0,70)]);assert.equal(r.trip.state,'paused');assert.equal(r.trip.distance,0,'stationary noise is not recorded during an open pause');
r=replay(motion,'manual');assert.equal(r.trip.state,'paused');assert.equal(r.trip.distance,0,'manual pause never auto-resumes');
r=replay([p(0,30),p(0,60),p(0,90),p(0,120),p(15,130),p(30,140),p(45.1,150),p(60,160)]);assert.equal(r.trip.state,'running');assert.ok(r.trip.restMs>=60000,'real rest before movement is retained');assert.ok(r.trip.distance>=.045,'movement after rest is recovered');
console.log('Open auto-pause screen-off restoration: PASS');
