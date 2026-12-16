// End-to-end synthetic 3.1 km native GPS recovery using the production recovery function.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');
const begin=html.indexOf('function recoverNativeGps(){');
const end=html.indexOf('function refreshGpsDiagnostics(){',begin);
assert.ok(begin>=0&&end>begin,'production recovery source found');
const source=html.slice(begin,end);
const start=Date.now()-3600000;
const count=311;
const fixes=Array.from({length:count},(_,i)=>({
 lat:35+i*0.00009,lon:128,accuracy:5,t:start+i*10000
}));
const backup=fixes.map(p=>JSON.stringify({lat:p.lat,lng:p.lon,accuracy:p.accuracy,time:p.t})).join('\n');
const km=(a,b)=>{const rad=Math.PI/180;const dLat=(b.lat-a.lat)*rad;const dLon=(b.lon-a.lon)*rad;const x=Math.sin(dLat/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin(dLon/2)**2;return 6371*2*Math.atan2(Math.sqrt(x),Math.sqrt(1-x));};
const expected=fixes.slice(1).reduce((sum,p,i)=>sum+km(fixes[i],p),0);
assert.ok(expected>3.08&&expected<3.13,'synthetic trail represents 3.1 km');
// Reproduce a partial live track (~1.33 km) followed by full native backup replay.
const partial=fixes.slice(0,134);
const partialDistance=partial.slice(1).reduce((sum,p,i)=>sum+km(partial[i],p),0);
assert.ok(partialDistance>1.30&&partialDistance<1.36,'partial track resembles reported 1.33 km');
const trip={started:start,state:'active',activity:'걷기',points:partial,distance:partialDistance,rests:[],restStarted:0};
const sandbox={trip,window:{SangilNative:{getTrackBackup:()=>backup}},km,persist(){},updateStats(){},draw(){},console,Date,Number,Math,Set,JSON,Array};
vm.runInNewContext(source+'\nrecoverNativeGps();',sandbox,{timeout:5000});
assert.equal(trip.points.length,count,'recover all 311 native fixes, not only the latest 250');
assert.deepEqual(Array.from(trip.points,p=>p.t),fixes.map(p=>p.t),'recovery must retain every original timestamp in order');
assert.deepEqual(Array.from(trip.points,p=>p.lat),fixes.map(p=>p.lat),'recovery must preserve the complete GPS route geometry');
assert.deepEqual(Array.from(trip.points,p=>p.lon),fixes.map(p=>p.lon),'recovery must preserve longitude as well as latitude');
assert.ok(trip.points.every(p=>!p.breakBefore),'continuous native fixes must not leave artificial route breaks');
assert.ok(trip.points.every((p,i)=>i===0||p.t>trip.points[i-1].t),'recovered timestamps must remain strictly increasing');
assert.ok(Math.abs(trip.distance-expected)<0.03,'recover approximately 3.1 km rather than a partial track');
assert.ok(trip.distance>partialDistance+1.7,'restore more than 1.7 km omitted from the live track');
const before=trip.distance;
vm.runInNewContext(source+'\nrecoverNativeGps();',sandbox,{timeout:5000});
assert.equal(trip.points.length,count,'replaying native backup does not duplicate fixes');
assert.equal(trip.distance,before,'replaying native backup does not inflate distance');
assert.deepEqual(Array.from(trip.points,p=>p.t),fixes.map(p=>p.t),'second replay must not reorder the original GPS fixes');
// Regression: an incorrectly inferred automatic pause must not erase the
// native walking fixes or leave the route at the partial 1.33 km reading.
const autoTrip={
 started:start,state:'paused',pauseReason:'auto',activity:'걷기',
 points:partial.map(p=>({...p})),distance:partialDistance,
 rests:[{type:'auto',started:start+1400000,ended:start+1700000}],
 restStarted:0,restMs:300000
};
const autoSandbox={trip:autoTrip,window:{SangilNative:{getTrackBackup:()=>backup}},
 km,persist(){},updateStats(){},draw(){},console,Date,Number,Math,Set,JSON,Array};
vm.runInNewContext(source+'\nrecoverNativeGps();',autoSandbox,{timeout:5000});
assert.equal(autoTrip.points.length,count,'auto-pause recovery retains all native walking fixes');
assert.ok(Math.abs(autoTrip.distance-expected)<0.03,'auto-pause recovery restores approximately 3.1 km');
assert.ok(autoTrip.points.every(p=>!p.breakBefore),'automatic pause does not create a false GPS segment break');
assert.equal(autoTrip.rests.length,0,'confirmed false automatic rest is removed');
assert.equal(autoTrip.restMs,0,'false rest duration is removed from stored total');
const autoDistance=autoTrip.distance;
vm.runInNewContext(source+'\nrecoverNativeGps();',autoSandbox,{timeout:5000});
assert.equal(autoTrip.distance,autoDistance,'auto-pause recovery replay cannot inflate distance');


// A real foreground service backup can be observed in multiple snapshots while
// the WebView remains alive. Replaying partial snapshots must grow monotonically
// to the full 3.1 km route without duplicating earlier fixes.
const chunkTrip={started:start,state:'active',activity:'걷기',points:partial.map(p=>({...p})),distance:partialDistance,rests:[],restStarted:0};
let availableBackup='';
const chunkSandbox={trip:chunkTrip,window:{SangilNative:{getTrackBackup:()=>availableBackup}},
 km,persist(){},updateStats(){},draw(){},console,Date,Number,Math,Set,JSON,Array};
let previousDistance=chunkTrip.distance;
for(const length of [160,220,280,count]){
 availableBackup=fixes.slice(0,length).map(p=>JSON.stringify({lat:p.lat,lng:p.lon,accuracy:p.accuracy,time:p.t})).join('\n');
 vm.runInNewContext(source+'\nrecoverNativeGps();',chunkSandbox,{timeout:5000});
 assert.equal(chunkTrip.points.length,length,'incremental backup restores all available fixes');
 assert.ok(chunkTrip.distance>=previousDistance,'incremental recovery never loses distance');
 previousDistance=chunkTrip.distance;
}
assert.ok(Math.abs(chunkTrip.distance-expected)<0.03,'incremental native recovery reaches 3.1 km');


// A service restart may temporarily expose a shorter backup snapshot.
// Recovery must not erase the already reconstructed route or decrease distance.
const completeDistance=chunkTrip.distance;
availableBackup=fixes.slice(0,80).map(p=>JSON.stringify({lat:p.lat,lng:p.lon,accuracy:p.accuracy,time:p.t})).join('\n');
vm.runInNewContext(source+'\nrecoverNativeGps();',chunkSandbox,{timeout:5000});
assert.equal(chunkTrip.points.length,count,'shorter post-restart backup cannot truncate recovered route');
assert.equal(chunkTrip.distance,completeDistance,'shorter post-restart backup cannot reduce accumulated distance');
availableBackup=backup;
vm.runInNewContext(source+'\nrecoverNativeGps();',chunkSandbox,{timeout:5000});
assert.equal(chunkTrip.points.length,count,'full backup after restart remains idempotent');
assert.equal(chunkTrip.distance,completeDistance,'full backup after restart cannot double-count distance');

// Corrupt backup lines and impossible coordinates must not change a valid recovered trip.
const noisyBackup=[backup,'not-json',JSON.stringify({lat:95,lng:128,accuracy:5,time:start+4000000}),JSON.stringify({lat:35,lng:128,accuracy:999,time:start+4010000}),JSON.stringify({lng:128,accuracy:5,time:start+4020000}),JSON.stringify({lat:35,accuracy:5,time:start+4030000}),JSON.stringify({lat:35,lng:128,time:start+4040000})].join('\n');
const noisyTrip={started:start,state:'active',activity:'걷기',points:fixes.map(p=>({...p})),distance:expected,rests:[],restStarted:0};
const noisySandbox={trip:noisyTrip,window:{SangilNative:{getTrackBackup:()=>noisyBackup}},km,persist(){},updateStats(){},draw(){},console,Date,Number,Math,Set,JSON,Array};
vm.runInNewContext(source+'\nrecoverNativeGps();',noisySandbox,{timeout:5000});
assert.equal(noisyTrip.points.length,count,'malformed backup lines cannot add phantom GPS fixes');
assert.equal(noisyTrip.distance,expected,'malformed backup lines cannot inflate recovered distance');

// Valid JSON primitives must not abort replay of later valid fixes.
const corruptTrip={started:start,state:'active',activity:'걷기',points:partial.map(p=>({...p})),distance:partialDistance,rests:[],restStarted:0};
const corruptBackup=['null','false','[]','42','"invalid"',backup].join('\n');
const corruptSandbox={trip:corruptTrip,window:{SangilNative:{getTrackBackup:()=>corruptBackup}},km,persist(){},updateStats(){},draw(){},console,Date,Number,Math,Set,JSON,Array};
vm.runInNewContext(source+'\nrecoverNativeGps();',corruptSandbox,{timeout:5000});
assert.equal(corruptTrip.points.length,count,'JSON null must not abort subsequent valid GPS recovery');
assert.ok(Math.abs(corruptTrip.distance-expected)<0.03,'corrupt records must not prevent 3.1 km recovery');

// JSON arrays can coerce to numbers, but are not valid native GPS scalar fields.
const malformedScalars=fixes.slice(134).map((p,i)=>JSON.stringify({lat:[p.lat],lng:p.lon,accuracy:5,time:p.t}));
const scalarTrip={started:start,state:'active',activity:'걷기',points:partial.map(p=>({...p})),distance:partialDistance,rests:[],restStarted:0};
const scalarSandbox={trip:scalarTrip,window:{SangilNative:{getTrackBackup:()=>malformedScalars.join('\n')}},km,persist(){},updateStats(){},draw(){},console,Date,Number,Math,Set,JSON,Array};
vm.runInNewContext(source+'\nrecoverNativeGps();',scalarSandbox,{timeout:5000});
assert.equal(scalarTrip.points.length,partial.length,'array-valued coordinates must not become GPS fixes');
assert.equal(scalarTrip.distance,partialDistance,'malformed scalar records must not inflate distance');


const altitudeTrip={started:start,state:'active',activity:'걷기',points:[],distance:0,rests:[],restStarted:0};
const altitudes=[[123],[],{},' ',true,123,'124',0];
const altitudeBackup=fixes.slice(0,altitudes.length).map((p,i)=>JSON.stringify({lat:p.lat,lng:p.lon,accuracy:5,time:p.t,alt:altitudes[i]})).join('\n');
vm.runInNewContext(source+'\nrecoverNativeGps();',{trip:altitudeTrip,window:{SangilNative:{getTrackBackup:()=>altitudeBackup}},km,persist(){},updateStats(){},draw(){},console,Date,Number,Math,Set,JSON,Array},{timeout:5000});
assert.equal(altitudeTrip.points.length,altitudes.length,'invalid altitude must not discard valid horizontal GPS fixes');
assert.deepEqual(Array.from(altitudeTrip.points,p=>p.alt),[null,null,null,null,null,123,124,0],'invalid altitude must not become a false elevation');


// Native callbacks may be delivered out of order or duplicated after reconnect.
// Verify the entire 3.1 km route, including timestamps, survives this replay.
const unorderedTrip={started:start,state:'active',activity:'걷기',points:partial.map(p=>({...p})),distance:partialDistance,rests:[],restStarted:0};
const lines=backup.split('\n');
const unorderedBackup=[...lines.slice().reverse(),...lines.slice(100,180)].join('\n');
const unorderedSandbox={trip:unorderedTrip,window:{SangilNative:{getTrackBackup:()=>unorderedBackup}},km,persist(){},updateStats(){},draw(){},console,Date,Number,Math,Set,JSON,Array};
vm.runInNewContext(source+'\nrecoverNativeGps();',unorderedSandbox,{timeout:5000});
assert.deepEqual(Array.from(unorderedTrip.points,p=>p.t),fixes.map(p=>p.t),'out-of-order duplicate backup must restore every timestamp exactly once');
assert.ok(Math.abs(unorderedTrip.distance-expected)<0.03,'out-of-order replay restores 3.1 km without inflation');
const unorderedDistance=unorderedTrip.distance;
vm.runInNewContext(source+'\nrecoverNativeGps();',unorderedSandbox,{timeout:5000});
assert.equal(unorderedTrip.distance,unorderedDistance,'duplicate reconnect replay is idempotent');


// Regression: a backup containing fixes from a previous workout and future
// timestamps must not contaminate the current 3.1 km workout.
const boundaryTrip={started:start,state:'active',activity:'걷기',points:partial.map(p=>({...p})),distance:partialDistance,rests:[],restStarted:0};
const boundaryBackup=[JSON.stringify({lat:34.99,lng:128,accuracy:5,time:start-10000}),backup,JSON.stringify({lat:35.03,lng:128,accuracy:5,time:Date.now()+60000})].join('\n');
vm.runInNewContext(source+'\nrecoverNativeGps();',{trip:boundaryTrip,window:{SangilNative:{getTrackBackup:()=>boundaryBackup}},km,persist(){},updateStats(){},draw(){},console,Date,Number,Math,Set,JSON,Array},{timeout:5000});
assert.deepEqual(Array.from(boundaryTrip.points,p=>p.t),fixes.map(p=>p.t),'previous workout and future fixes must not contaminate current route');
assert.ok(Math.abs(boundaryTrip.distance-expected)<0.03,'workout boundary filtering preserves 3.1 km distance');

// Explicit manual pause must remain intact even when native GPS records walking.
const manualStart=start+1400000,manualEnd=start+1700000;
const manualTrip={started:start,state:'active',activity:'걷기',points:partial.map(p=>({...p})),distance:partialDistance,rests:[{type:'manual',started:manualStart,ended:manualEnd}],restStarted:0,restMs:manualEnd-manualStart};
vm.runInNewContext(source+'\nrecoverNativeGps();',{trip:manualTrip,window:{SangilNative:{getTrackBackup:()=>backup}},km,persist(){},updateStats(){},draw(){},console,Date,Number,Math,Set,JSON,Array},{timeout:5000});
assert.equal(manualTrip.rests.length,1,'manual pause must not be repaired as false auto pause');
assert.equal(manualTrip.restMs,manualEnd-manualStart,'manual rest duration must be preserved');
assert.ok(manualTrip.points.every(p=>p.t<manualStart||p.t>manualEnd),'manual pause must exclude backup fixes');
assert.ok(manualTrip.points.find(p=>p.t>manualEnd)?.breakBefore,'manual pause must retain route break');
assert.ok(manualTrip.distance<expected-0.25,'manual pause must not count walking distance during pause');

console.log('Native GPS 3.1 km synthetic recovery: PASS');
