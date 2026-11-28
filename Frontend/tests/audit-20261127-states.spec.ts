import { test, expect } from './audit-20261127-fixture';
import AxeBuilder from '@axe-core/playwright';
for(const theme of ['original','light','dark'])test(`recovery status contrast ${theme}`,async({page},info)=>{
  await page.setViewportSize({width:390,height:844});await page.addInitScript(t=>localStorage.setItem('ui-theme',t),theme);const findings=[];
  for(const success of [true,false]){
    await page.route('**/api/auth/forgot-password',r=>r.fulfill({status:success?200:503,json:{message:success?'Si el correo está registrado, recibirás las instrucciones.':'No se pudo completar la solicitud. Inténtalo nuevamente.'}}));
    await page.goto('/recuperar-contrasena');await page.getByLabel('Correo electrónico').fill('audit@test.invalid');await page.getByRole('button',{name:'Enviar enlace'}).click();await expect(page.locator('#recovery-message')).not.toHaveText('');
    const result=await new AxeBuilder({page}).include('#recovery-message').withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
    await info.attach('recovery-status-'+(success?'success':'error'),{body:JSON.stringify({theme,success,violations:result.violations,incomplete:result.incomplete},null,2),contentType:'application/json'});
    await page.screenshot({path:info.outputPath(success?'success.png':'error.png'),fullPage:true});findings.push(...result.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))})));
    await page.unroute('**/api/auth/forgot-password');
  }
  expect(findings).toEqual([]);
});
