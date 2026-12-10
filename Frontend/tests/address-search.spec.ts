import {test,expect,type Page,type BrowserContext} from '@playwright/test';import {protect} from './audit-20261127-safety';
const found={direccion:'Los Copihues, Concepción, Chile',latitud:-36.84,longitud:-73.01};
async function fixture(page: Page,context: BrowserContext,theme='original',existing=true){
 await protect(context);let place:any=existing?{id:3,nombre_barberia:'Club',direccion:'Centro 123',latitud:-36.827,longitud:-73.05}:null;
 const state={searches:[] as string[],writes:[] as any[],results:[found],reverse:0,fail:0,delay:null as null|Promise<void>};
 await page.addInitScript(t=>{localStorage.setItem('token','test');localStorage.setItem('ui-theme',t);},theme);
 await page.route('**/api/**',async r=>{
  const q=r.request(),p=new URL(q.url()).pathname;
  if(p.endsWith('/auth/me'))return r.fulfill({json:{id:1,nombre:'Profesional',rol:'barbero',aprobado:true,perfilBarbero:{id:10,lugarTrabajo:place,especialidades:[]}}});
  if(p.endsWith('/buscar-direccion')){state.searches.push(q.postDataJSON().direccion);if(state.delay)await state.delay;return r.fulfill({status:state.fail||200,json:state.fail?{message:'Servicio ocupado. Intenta más tarde.'}:{resultados:state.results}});}
  if(p.endsWith('/direccion')){state.reverse++;return r.fulfill({json:{direccion:'Dirección del punto 456',tieneNumero:true}});}
  if(p.endsWith('/lugartrabajo')&&q.method()==='GET')return r.fulfill({json:place?[place]:[]});
  if(p.includes('/lugartrabajo')&&['PUT','POST'].includes(q.method())){place={id:3,...q.postDataJSON()};state.writes.push(place);return r.fulfill({json:place});}
  if(p.endsWith('/profesional/calendario'))return r.fulfill({json:{citas:[],bloqueos:[],configuracion:{startTime:'09:00',endTime:'19:00',blockMinutes:60}}});
  return r.fulfill({json:[]});
 });await page.goto('/perfil-profesional#mi-negocio');await expect(page.locator('#workplace-status')).toHaveText(existing?'Registrado':'Pendiente');
 if(existing)await page.locator('#edit-workplace').click();return state;
}
for(const theme of ['original','light','dark'])for(const width of [390,768,1366])test(`search, keyboard, marker and persisted edit ${theme} ${width}`,async({page,context},info)=>{
 await page.setViewportSize({width,height:844});const s=await fixture(page,context,theme);const input=page.locator('[name=direccion]');
 const map=page.locator('[data-geo-map]');await map.scrollIntoViewIfNeeded();await expect(map).toHaveClass(/leaflet-container/);await expect(page.locator('.geo-marker')).toHaveCount(1);await page.evaluate(()=>{(window as any).originalMarker=document.querySelector('.geo-marker');});
 await input.fill('Los Copihues, Concepción, Chile');expect(s.searches).toEqual([]);await input.press('Enter');
 await expect(page.locator('#workplace-address-status')).toContainText('Ubicación encontrada');await expect(page.locator('#workplace-location')).toHaveAttribute('data-latitud',String(found.latitud));expect(s.reverse).toBe(0);
 await map.scrollIntoViewIfNeeded();await expect(page.locator('.geo-marker')).toHaveCount(1);expect(await page.evaluate(()=>(window as any).originalMarker===document.querySelector('.geo-marker'))).toBe(true);
 const markerBox=(await page.locator('.geo-marker').boundingBox())!,mapBox=(await map.boundingBox())!;expect(Math.abs(markerBox.x+13-mapBox.x-mapBox.width/2)).toBeLessThan(4);expect(Math.abs(markerBox.y+13-mapBox.y-mapBox.height/2)).toBeLessThan(4);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.locator('#save-workplace').click();await expect(page.locator('#edit-workplace')).toBeVisible();expect(s.writes[0]).toMatchObject({latitud:found.latitud,longitud:found.longitud,direccion:'Los Copihues, Concepción, Chile'});
 await page.reload();await page.locator('#edit-workplace').click();await expect(page.locator('#workplace-location')).toHaveAttribute('data-latitud',String(found.latitud));
 await page.screenshot({path:info.outputPath('search.png'),fullPage:true});expect(s.searches).toHaveLength(1);
});
test('ambiguity, no results, stale coordinates and manual confirmation',async({page,context})=>{
 const s=await fixture(page,context);const input=page.locator('[name=direccion]'),root=page.locator('#workplace-location');
 s.results=[found,{...found,direccion:'Otra coincidencia',latitud:-33.4}];await input.fill('Dirección ambigua');await page.locator('#search-workplace-address').click();await expect(page.locator('#workplace-address-results button')).toHaveCount(2);await expect(root).toHaveAttribute('data-latitud','-36.827');
 await page.locator('#save-workplace').click();expect(s.writes).toHaveLength(0);
 await page.getByRole('button',{name:'Otra coincidencia',exact:true}).click();await expect(root).toHaveAttribute('data-latitud','-33.4');
 s.results=[];await input.fill('Dirección inexistente');await page.locator('#search-workplace-address').click();await expect(page.locator('#workplace-address-status')).toContainText('No se encontró');await expect(root).toHaveAttribute('data-latitud','-33.4');
 await page.locator('#save-workplace').click();expect(s.writes).toHaveLength(0);await page.locator('#confirm-workplace-point').click();await page.locator('#save-workplace').click();await expect(page.locator('#edit-workplace')).toBeVisible();expect(s.writes[0].latitud).toBe(-33.4);
});
test('blur searches once; typing, cancellation and late responses never move the point',async({page,context})=>{
 const s=await fixture(page,context);let release!:()=>void;s.delay=new Promise<void>(r=>release=r);
 const input=page.locator('[name=direccion]');await input.fill('');await input.pressSequentially('Primera dirección');expect(s.searches).toHaveLength(0);await input.press('Tab');await expect.poll(()=>s.searches.length).toBe(1);
 await input.fill('Segunda dirección');release();await page.locator('#cancel-workplace-edit').click();await expect(input).toHaveValue('Centro 123');await expect(page.locator('#workplace-location')).toHaveAttribute('data-latitud','-36.827');
});
test('provider error keeps marker; manual point still reverse-geocodes and creates workplace',async({page,context})=>{
 const s=await fixture(page,context,'light',false);s.fail=503;await page.locator('[name=nombre_barberia]').fill('Club nuevo');await page.locator('[name=direccion]').fill('Calle nueva 123');await page.locator('#search-workplace-address').click();await expect(page.locator('#workplace-address-status')).toContainText('Servicio ocupado');
 const map=page.locator('[data-geo-map]');await map.scrollIntoViewIfNeeded();await expect(map).toHaveClass(/leaflet-container/);await map.focus();await page.keyboard.press('Enter');await expect(page.locator('[name=direccion]')).toHaveValue('Dirección del punto 456');await page.locator('#save-workplace').click();await expect(page.locator('#edit-workplace')).toBeVisible();expect(s.writes[0].latitud).toBeTruthy();expect(s.reverse).toBe(1);
});

for(const endpoint of ['buscar-direccion','direccion'])test(`HTML response from ${endpoint} keeps data and allows manual save`,async({page,context})=>{
 const s=await fixture(page,context);const input=page.locator('[name=direccion]'),root=page.locator('#workplace-location');
 await page.route(`**/api/lugartrabajo/${endpoint}`,r=>r.fulfill({status:404,contentType:'text/html',body:'<!DOCTYPE html><html><body>Cannot POST</body></html>'}));
 await input.fill('Plaza de dinosaurios');
 const [response] = await Promise.all([
   page.waitForResponse(r => new URL(r.url()).pathname === `/api/lugartrabajo/${endpoint}` && r.request().method() === 'POST'),
   page.locator(endpoint==='buscar-direccion'?'#search-workplace-address':'#lookup-workplace-address').click(),
 ]);
 expect(response.status()).toBe(404);
 const status=page.locator('#workplace-address-status');await expect(status).toContainText('No se pudo consultar el servicio de direcciones');
 await expect(status).not.toContainText(/Unexpected token|DOCTYPE|Cannot POST|JSON/);
 await expect(input).toHaveValue('Plaza de dinosaurios');await expect(root).toHaveAttribute('data-latitud','-36.827');
 await expect(page.locator('#save-workplace')).toBeEnabled();
 await page.locator('#save-workplace').click();expect(s.writes).toHaveLength(0);
 await page.locator('#confirm-workplace-point').click();await page.locator('#save-workplace').click();await expect(page.locator('#edit-workplace')).toBeVisible();
 expect(s.writes).toHaveLength(1);expect(s.writes[0]).toMatchObject({direccion:'Plaza de dinosaurios',latitud:-36.827,longitud:-73.05});
 await page.reload();await page.locator('#edit-workplace').click();await expect(input).toHaveValue('Plaza de dinosaurios');await expect(root).toHaveAttribute('data-latitud','-36.827');
});
