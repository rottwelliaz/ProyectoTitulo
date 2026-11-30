import { test, expect } from './audit-20261127-fixture';
import { qualityFixture } from './quality-fixture';
import { protect } from './audit-20261127-safety';

test('recheck theme coverage review and map with visible lazy map',async({browser},info)=>{
  test.setTimeout(120000);const records=[];
  for(const theme of ['original','light','dark']){
    const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});await protect(context);const page=await context.newPage();await qualityFixture(page,'cliente',theme);
    await page.route('**/api/citas/audit/resena',r=>r.fulfill({json:{id:'audit',profesional:'Profesional de prueba',servicio:'Corte',fecha_hora:'2029-12-01T15:00:00Z',asistio:true,resena:null}}));
    await page.goto('/resena?cita=audit');await expect(page.locator('.review-stars')).toBeVisible();
    const review=await page.locator('.review-panel').evaluate(el=>({background:getComputedStyle(el).backgroundColor,color:getComputedStyle(el).color}));
    await page.screenshot({path:info.outputPath(`review-${theme}.png`),fullPage:true});
    await page.addInitScript(()=>Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition(_s,e){e({code:1});}},configurable:true}));
    await page.goto('/barberos');await page.locator('#nearby-toggle').click();await expect(page.locator('#client-location-status')).toContainText('denegado');
    await page.locator('#client-map-toggle').click();
    const map=page.locator('#client-location [data-geo-map]');await map.scrollIntoViewIfNeeded();await expect(map).toHaveClass(/leaflet-container/);
    const location=await page.locator('.location-picker').evaluate(el=>({background:getComputedStyle(el).backgroundColor,color:getComputedStyle(el).color}));
    await page.screenshot({path:info.outputPath(`map-${theme}.png`),fullPage:true});records.push({theme,review,location});await context.close();
  }
  await info.attach('theme-coverage',{body:JSON.stringify(records,null,2),contentType:'application/json'});
  expect.soft(new Set(records.map(x=>x.review.background)).size,'review background should adapt').toBe(3);
  expect(new Set(records.map(x=>x.location.background)).size,'map panel background should adapt').toBe(3);
});

test('recheck recovery after complete document load',async({page},info)=>{
  let requests=0;await page.route('**/api/auth/forgot-password',r=>{requests++;return r.fulfill({json:{message:'Si el correo está registrado, recibirás las instrucciones.'}});});
  await page.goto('/login');await page.getByRole('link',{name:'¿Olvidaste tu contraseña?'}).click();await page.waitForLoadState('load');
  await page.getByLabel('Correo electrónico').fill('audit@test.invalid');await page.getByRole('button',{name:'Enviar enlace'}).click();
  await expect(page.getByRole('status')).toContainText('Si el correo está registrado');expect(requests).toBe(1);
  await page.screenshot({path:info.outputPath('recovery-success.png'),fullPage:true});
});

test('recovery must not submit to document while its script is loading',async({page},info)=>{
  const requests=[];let release;const gate=new Promise<void>(r=>release=r);
  await page.route('**/src/components/PasswordRecovery.astro?*',async r=>{if(r.request().resourceType()==='script')await gate;await r.continue().catch(()=>{});});
  await page.route('**/api/auth/forgot-password',r=>r.fulfill({json:{message:'Si el correo está registrado, recibirás las instrucciones.'}}));
  page.on('request',r=>{if(r.method()==='POST'){requests.push({method:r.method(),url:r.url(),type:r.resourceType()});if(r.resourceType()==='document')release();}});
  try{
    await page.goto('/recuperar-contrasena',{waitUntil:'commit'});
    await page.getByLabel('Correo electrónico').fill('audit@test.invalid');
    await page.getByRole('button',{name:'Enviar enlace'}).click({noWaitAfter:true});
    await page.screenshot({path:info.outputPath('recovery-before-script.png'),fullPage:true});
  }finally{release();}
  await info.attach('early-submit-requests',{body:JSON.stringify(requests,null,2),contentType:'application/json'});
  expect(requests.filter(r=>r.type==='document'),'An early submit should not reload the page and lose the email').toEqual([]);
});
