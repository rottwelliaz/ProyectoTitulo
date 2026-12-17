import { test, expect } from './audit-20261127-fixture';
import AxeBuilder from '@axe-core/playwright';
import { qualityFixture, ready } from './quality-fixture';
import { protect } from './audit-20261127-safety';

test('theme coverage review page and geolocation panels',async({browser},info)=>{
  test.setTimeout(120000);const measurements=[];
  for(const theme of ['original','light','dark']){
    const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});await protect(context);const page=await context.newPage();await qualityFixture(page,'cliente',theme);
    await page.route('**/api/citas/audit/resena',r=>r.fulfill({json:{id:'audit',profesional:'Barbero de auditoría',servicio:'Corte',fecha_hora:'2029-12-01T15:00:00Z',asistio:true,resena:null}}));
    await page.goto('/resena?cita=audit');await expect(page.locator('.review-stars')).toBeVisible();
    const review=await page.locator('.review-panel').evaluate(el=>({background:getComputedStyle(el).backgroundColor,color:getComputedStyle(el).color}));
    await page.screenshot({path:info.outputPath(`review-${theme}.png`),fullPage:true});
    await page.addInitScript(()=>Object.defineProperty(navigator,'geolocation',{value:{clearWatch(){},watchPosition(_success: PositionCallback, error: (position: { code: number }) => void){error({code:1});}},configurable:true}));
    await page.goto('/barberos');await page.locator('#nearby-toggle').click();await page.locator('#client-map-toggle').click();await expect(page.locator('#client-manual-location')).toBeVisible();await page.locator('#client-location [data-geo-map]').scrollIntoViewIfNeeded();await expect(page.locator('#client-location [data-geo-map]')).toHaveClass(/leaflet-container/);
    const location=await page.locator('.location-picker').evaluate(el=>({background:getComputedStyle(el).backgroundColor,color:getComputedStyle(el).color}));
    await page.screenshot({path:info.outputPath(`location-${theme}.png`),fullPage:true});
    measurements.push({theme,review,location});await context.close();
  }
  await info.attach('theme-coverage',{body:JSON.stringify(measurements,null,2),contentType:'application/json'});
  expect.soft(new Set(measurements.map(x=>x.review.background)).size,'review backgrounds must adapt to all three selected themes').toBe(3);
  expect.soft(new Set(measurements.map(x=>x.location.background)).size,'location panel backgrounds must adapt to all three selected themes').toBe(3);
});

for(const theme of ['original','light','dark']) for(const panel of ['mi-negocio','mis-citas','servicios','map']) test(`exposed panels ${theme} ${panel}`,async({page},info)=>{

  await page.setViewportSize({width:320,height:568});await qualityFixture(page,panel==='map'?'cliente':'barbero',theme);
  if(panel==='map'){
    await page.addInitScript(()=>Object.defineProperty(navigator,'geolocation',{value:{clearWatch(){},watchPosition(_success: PositionCallback, error: (position: { code: number }) => void){error({code:1});}},configurable:true}));
    await page.goto('/barberos');await page.locator('#nearby-toggle').click();await page.locator('#client-map-toggle').click();await expect(page.locator('#client-manual-location')).toBeVisible();await page.locator('#client-location [data-geo-map]').scrollIntoViewIfNeeded();await expect(page.locator('#client-location [data-geo-map]')).toHaveClass(/leaflet-container/);
  }else{
    await ready(page,'/perfil-profesional#'+(panel==='servicios'?'servicios-profesional':panel));
    if(panel==='mi-negocio'){await page.locator('#edit-workplace').click();await page.locator('#workplace-location [data-geo-map]').scrollIntoViewIfNeeded();await expect(page.locator('#workplace-location [data-geo-map]')).toHaveClass(/leaflet-container/);}
    if(panel==='servicios') await expect(page.locator('#open-service-modal')).toBeVisible();
  }
  const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']).analyze();
  const geometry=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth}));
  await info.attach('expanded-axe',{body:JSON.stringify({theme,panel,geometry,violations:result.violations,incomplete:result.incomplete},null,2),contentType:'application/json'});
  await page.screenshot({path:info.outputPath('expanded.png'),fullPage:true});
  expect.soft(geometry.scrollWidth).toBeLessThanOrEqual(322);expect(result.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))).toEqual([]);
});

for(const kind of ['service','slot','admin']) test(`mobile modal ${kind} 320x568`,async({page},info)=>{
  await page.setViewportSize({width:320,height:568});await qualityFixture(page,kind==='admin'?'admin':'barbero','light');await ready(page,kind==='admin'?'/admin':'/perfil-profesional');
  if(kind!=='admin') await page.locator('.pro-nav-link[href="#organizacion"]').click();
  if(kind==='service') await page.getByRole('tab',{name:'Servicios'}).click();
  if(kind==='admin') await page.getByRole('button',{name:'Clientes',exact:true}).click();
  const trigger=kind==='service'?page.locator('#open-service-modal'):kind==='slot'?page.locator('.barber-slot:not(:disabled)').first():page.locator('[data-edit-id]').first();
  await trigger.click();const dialog=page.getByRole('dialog');await expect(dialog).toBeVisible();
  const items=dialog.locator('button:visible,input:visible,select:visible,textarea:visible');const findings=[];
  for(let i=0;i<await items.count();i++) {await items.nth(i).focus();const r=await items.nth(i).boundingBox();if(r&&(r.x<0||r.x+r.width>321||r.y<0||r.y+r.height>569)) findings.push({i,...r});}
  await info.attach('mobile-dialog',{body:JSON.stringify(findings,null,2),contentType:'application/json'});await page.screenshot({path:info.outputPath('mobile-modal.png'),fullPage:true});
  await page.keyboard.press('Escape');await expect(dialog).toBeHidden();expect(findings).toEqual([]);
});

test('reduced motion preference limits animation and transitions',async({page},info)=>{
  await page.emulateMedia({reducedMotion:'reduce'});await qualityFixture(page);await ready(page,'/configuracion');
  const result=await page.locator('.theme-option').first().evaluate(el=>({transition:getComputedStyle(el).transitionDuration,animation:getComputedStyle(el).animationDuration,scroll:getComputedStyle(document.documentElement).scrollBehavior}));
  await info.attach('reduced-motion',{body:JSON.stringify(result),contentType:'application/json'});expect(parseFloat(result.transition)).toBeLessThanOrEqual(.001);expect(parseFloat(result.animation)).toBeLessThanOrEqual(.001);
});
