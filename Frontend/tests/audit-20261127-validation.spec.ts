import { test, expect } from './audit-20261127-fixture';
import AxeBuilder from '@axe-core/playwright';
import { qualityFixture, ready } from './quality-fixture';

for(const kind of ['service','slot','admin'])test(`native modal background inert and Escape ${kind}`,async({page},info)=>{
  await qualityFixture(page,kind==='admin'?'admin':'barbero');await ready(page,kind==='admin'?'/admin':'/perfil-profesional');
  if(kind!=='admin')await page.locator('.pro-nav-link[href="#organizacion"]').click();
  if(kind==='service')await page.getByRole('tab',{name:'Servicios'}).click();
  if(kind==='admin')await page.getByRole('button',{name:'Clientes',exact:true}).click();
  const trigger=kind==='service'?page.locator('#open-service-modal'):kind==='slot'?page.locator('.barber-slot:not(:disabled)').first():page.locator('[data-edit-id]').first();
  await trigger.focus();await page.keyboard.press('Enter');const dialog=page.getByRole('dialog');await expect(dialog).toBeVisible();
  const records=[];
  for(let i=0;i<24;i++){
    await page.keyboard.press(i<12?'Tab':'Shift+Tab');const active=await dialog.evaluate(el=>({inside:el.contains(document.activeElement),body:document.activeElement===document.body,tag:document.activeElement?.tagName,id:document.activeElement?.id}));records.push(active);
    expect(active.inside||active.body,'No background control may receive keyboard focus while a native modal is open').toBe(true);
  }
  await trigger.focus();await expect(trigger).not.toBeFocused();
  await info.attach('native-dialog-focus',{body:JSON.stringify(records,null,2),contentType:'application/json'});
  await page.keyboard.press('Escape');await expect(dialog).toBeHidden();await expect(trigger).toBeFocused();
});

for(const theme of ['original','light','dark'])test(`visible map axe and keyboard ${theme}`,async({page,browserName},info)=>{
  test.skip(browserName!=='chromium','Complete theme scan on Chromium.');await page.setViewportSize({width:320,height:568});await qualityFixture(page,'cliente',theme);
  await page.addInitScript(()=>Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition(_s,e){e({code:1});}},configurable:true}));
  await page.goto('/barberos');await page.locator('#nearby-toggle').click();await page.locator('#client-map-toggle').click();await expect(page.locator('#client-manual-location')).toBeVisible();
  const map=page.locator('#client-location [data-geo-map]');await map.scrollIntoViewIfNeeded();await expect(map).toHaveClass(/leaflet-container/);await map.focus();await page.keyboard.press('ArrowRight');await page.keyboard.press('Enter');
  await expect(page.locator('#client-location-status')).toContainText('Ubicación manual seleccionada');
  const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']).analyze();
  await info.attach('expanded-axe',{body:JSON.stringify({theme,panel:'visible-map',violations:result.violations,incomplete:result.incomplete},null,2),contentType:'application/json'});await page.screenshot({path:info.outputPath('map.png'),fullPage:true});
  expect(result.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))).toEqual([]);
});
