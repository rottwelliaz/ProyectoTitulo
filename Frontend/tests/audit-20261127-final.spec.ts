import { test, expect } from './audit-20261127-fixture';
import { qualityFixture, ready } from './quality-fixture';
import { installNotificationModule, notificationModuleUrl } from './notification-fixture';

test('404 encoding on existing and unknown URLs',async({page},info)=>{
  const records=[];
  for(const path of ['/404','/ruta-inexistente/anidada']){
    const response=await page.goto(path);await expect(page.locator('main')).toBeVisible();
    records.push({path,status:response?.status(),contentType:response?.headers()['content-type'],...await page.evaluate(()=>({encoding:document.characterSet,heading:document.querySelector('h1')?.textContent,meta:document.querySelector('meta[charset]')?.outerHTML}))});
    await page.screenshot({path:info.outputPath(path==='/404'?'404-route.png':'404-unknown.png'),fullPage:true});
  }
  await info.attach('404-encoding',{body:JSON.stringify(records,null,2),contentType:'application/json'});
  for(const r of records)expect.soft(r.heading,r.path).toBe('Página no encontrada');
});

test('toast closes by keyboard and expires after focus leaves',async({page},info)=>{
  await installNotificationModule(page);await qualityFixture(page);await ready(page,'/home');
  async function notify(){await page.evaluate(async path=>{const module=await import(/* @vite-ignore */path);void module.notifySuccess('Información guardada.');},notificationModuleUrl);await expect(page.locator('.cbc-notification')).toBeVisible();}
  await notify();const close=page.getByRole('button',{name:'Cerrar notificación'});await close.focus();await page.keyboard.press('Enter');await expect(page.locator('.cbc-notification')).toHaveCount(0);
  await notify();await page.getByRole('button',{name:'Cerrar notificación'}).focus();await page.locator('.home-nav a').first().focus();await page.mouse.move(0,843);
  await expect(page.locator('.cbc-notification')).toHaveCount(0,{timeout:10000});
  await info.attach('toast-focus',{body:'Manual close with Enter and automatic expiry after leaving focus passed.',contentType:'text/plain'});
});
