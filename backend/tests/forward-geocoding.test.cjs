require('./security-env.cjs');require('ts-node/register');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createForwardGeocoder}=require('../src/services/forwardGeocoding');
const {createReverseGeocoder}=require('../src/services/reverseGeocoding');
const {createGeocodingGate}=require('../src/services/geocodingGate');
const result=[{lat:'-36.827',lon:'-73.05',display_name:'Los Copihues, Concepción, Chile'}];
const response=(data=result,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers});
test('search contract, soft local preference, identification and normalized cache',async()=>{
 let calls=0;const search=createForwardGeocoder({fetcher:async(url,opts)=>{calls++;assert.equal(url.pathname,'/search');assert.equal(url.searchParams.get('q'),'Los Copihues');assert.equal(url.searchParams.get('bounded'),'0');assert.equal(url.searchParams.has('countrycodes'),false);assert.match(opts.headers['User-Agent'],/ConceBarberClub/);assert.ok(opts.signal);return response();}});
 assert.deepEqual(await search('Los Copihues'),[{latitud:-36.827,longitud:-73.05,direccion:result[0].display_name}]);await search('  LOS   COPIHUES ');assert.equal(calls,1);
});
test('ambiguous, absent, invalid and outside-region matches',async()=>{
 const search=createForwardGeocoder({fetcher:async()=>response([...result,{lat:'-33.4',lon:'-70.6',display_name:'Santiago'},result[0],{lat:'',lon:'0',display_name:'invalid'}])});
 const matches=await search('Dirección en Santiago');assert.equal(matches.length,2);assert.equal(matches[1].latitud,-33.4);
 assert.deepEqual(await createForwardGeocoder({fetcher:async()=>response([])})('Dirección inexistente'),[]);
});
test('no provider request for malformed input',async()=>{
 let calls=0;const search=createForwardGeocoder({fetcher:async()=>{calls++;return response();}});
 for(const q of [null,{},'', 'ab','x'.repeat(181),'Calle\n123'])await assert.rejects(search(q),{status:400});assert.equal(calls,0);
});
test('forward and reverse share the application throttle and concurrent gate',async()=>{
 let time=1000;const gate=createGeocodingGate(()=>time);let release;
 const search=createForwardGeocoder({now:()=>time,gate,fetcher:()=>new Promise(r=>release=r)});
 const reverse=createReverseGeocoder({now:()=>time,gate,fetcher:async()=>response({address:{road:'Calle'}})});
 const pending=search('Calle 123');await assert.rejects(reverse({latitud:1,longitud:1}),{status:429});release(response());await pending;
 await assert.rejects(reverse({latitud:1,longitud:1}),{status:429});time+=1100;assert.ok(await reverse({latitud:1,longitud:1}));
});
test('Retry-After applies to reverse too; failures are recoverable',async()=>{
 let time=1000;const gate=createGeocodingGate(()=>time);const search=createForwardGeocoder({now:()=>time,gate,fetcher:async()=>response({},429,{'retry-after':'120'})});
 await assert.rejects(search('Calle 123'),{status:503});time+=60000;
 const reverse=createReverseGeocoder({gate,now:()=>time,fetcher:async()=>response({address:{road:'Calle'}})});await assert.rejects(reverse({latitud:1,longitud:1}),{status:429});time+=60000;assert.ok(await reverse({latitud:1,longitud:1}));
 await assert.rejects(createForwardGeocoder({fetcher:async()=>{throw Error('offline');}})('Calle 123'),{status:503});
});
test('cache expiration and switchable provider',async()=>{
 let time=1000,calls=0;const search=createForwardGeocoder({now:()=>time,endpoint:()=> 'https://example.invalid/search',fetcher:async u=>{calls++;assert.equal(u.hostname,'example.invalid');return response([]);}});
 await search('Calle 123');await search('Calle 123');assert.equal(calls,1);time+=86400001;await search('Calle 123');assert.equal(calls,2);
});
