import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { qualityFixture, qualityPages, ready } from './quality-fixture';
import { protect, assertReady } from './audit-20261127-safety';

const pages = [['/', 'cliente'], ...qualityPages, ['/recuperar-contrasena', 'cliente'], ['/restablecer-contrasena#token=' + 'b'.repeat(64), 'cliente'], ['/resena?cita=audit', 'cliente']] as const;
const resolutions = [[1920,1080],[1440,900],[1366,768],[1024,768],[768,1024],[390,844],[360,800],[320,568]];
const themes = ['original','light','dark'];
test.beforeEach(async ({ context }) => { await protect(context); });

async function setup(page, role = 'cliente', theme = 'original') {
  await qualityFixture(page, role, theme);
  await page.route('**/api/citas/audit/resena', r => r.fulfill({ json: { id:'audit', profesional:'Profesional de auditoría', servicio:'Corte', fecha_hora:'2029-12-01T15:00:00Z', estado:'confirmada', asistio:true, resena:null } }));
  await page.route('**/api/usuarios/barberos/*/resenas*', r => r.fulfill({ json: {total:1,promedio:5,page:1,items:[{id:1,autor:'Cliente de prueba',puntuacion:5,comentario:'Excelente servicio de prueba.',fecha_publicacion:'2029-12-01T15:00:00Z'}]} }));
}

for (let i=0;i<resolutions.length;i++) {
  const [width,height] = resolutions[i], theme = themes[i%3];
  test(`geometry ${width}x${height} ${theme}`, async ({ browser, browserName }, info) => {
    test.skip(browserName !== 'chromium' && ![1366,390].includes(width), 'Full geometry matrix uses Chromium; two representative sizes on other engines.');
    test.setTimeout(300000);
    const findings = [], measurements = [];
    for (const [path,role] of pages) {
      const context = await browser.newContext({ viewport:{width,height}, serviceWorkers:'block' });
      await protect(context); const page=await context.newPage();
      await setup(page,role,theme); await ready(page,path);
      const result = await page.evaluate(() => {
        const outside = [...document.querySelectorAll<HTMLElement>('body *')].filter(el=>{
          const r=el.getBoundingClientRect(),s=getComputedStyle(el);
          if (!el.checkVisibility({checkVisibilityCSS:true}) || !r.width || !r.height || s.position==='fixed') return false;
          for(let p=el.parentElement;p;p=p.parentElement) if(['auto','scroll'].includes(getComputedStyle(p).overflowX)&&p.scrollWidth>p.clientWidth) return false;
          return r.right>innerWidth+2 || r.left< -2;
        }).map(el=>({tag:el.tagName,class:el.className,text:el.textContent?.trim().slice(0,75),left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right})).slice(0,20);
        return {width:innerWidth,scrollWidth:document.documentElement.scrollWidth,outside};
      });
      measurements.push({path,...result});
      if(result.scrollWidth>width+2 || result.outside.length) { findings.push({path,...result}); await page.screenshot({path:info.outputPath(path.replace(/\W/g,'_')+'.png'),fullPage:true}); }
      if(width===390 && ['/','/login','/resena?cita=audit','/recuperar-contrasena'].includes(path)) await page.screenshot({path:info.outputPath('sample-'+path.replace(/\W/g,'_')+'.png'),fullPage:true});
      await context.close();
    }
    await info.attach('geometry',{body:JSON.stringify(measurements,null,2),contentType:'application/json'});
    expect(findings).toEqual([]);
  });
}

for(const theme of themes) for(const [path,role] of pages) {
  test(`axe ${theme} ${path.split('#')[0]}`,async({page,browserName},info)=>{
    test.skip(browserName!=='chromium' && !['/login','/resena?cita=audit','/perfil-profesional'].includes(path),'Accessibility breadth measured on Chromium; representative controls on other engines.');
    await page.setViewportSize({width:390,height:844}); await setup(page,role,theme); await ready(page,path);
    const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']).analyze();
    await info.attach('axe',{body:JSON.stringify({path,theme,violations:result.violations,incomplete:result.incomplete,passes:result.passes.map(v=>v.id)},null,2),contentType:'application/json'});
    if(result.violations.length) await page.screenshot({path:info.outputPath('axe.png'),fullPage:true});
    expect(result.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))).toEqual([]);
  });
}

for(const [width,height] of resolutions) test(`sidebar reachable ${width}x${height}`,async({browser,browserName},info)=>{
  test.skip(browserName!=='chromium' && ![1366,390].includes(width),'Full sidebar matrix on Chromium.');test.setTimeout(120000);
  const findings=[], measurements=[];
  for(const [path,role] of [['/perfil','cliente'],['/perfil-profesional','barbero'],['/admin','admin']]) {
    const context=await browser.newContext({viewport:{width,height},serviceWorkers:'block'});await protect(context);const page=await context.newPage();
    await setup(page,role,themes[resolutions.findIndex(r=>r[0]===width)%3]);await ready(page,path);
    const controls=page.locator('.panel-sidebar-nav :is(a,button):visible');
    for(let i=0;i<await controls.count();i++) {
      const c=controls.nth(i);await c.focus();
      const m=await c.evaluate(el=>{const r=el.getBoundingClientRect(),nav=el.closest('.panel-sidebar-nav')!,n=nav.getBoundingClientRect();return{text:el.textContent?.trim(),label:el.getAttribute('aria-label'),width:r.width,height:r.height,left:r.left,right:r.right,top:r.top,bottom:r.bottom,navTop:n.top,navBottom:n.bottom,navScrollHeight:nav.scrollHeight,navClientHeight:nav.clientHeight};});
      measurements.push({path,...m});
      if(m.left<0||m.right>width+1||m.top<Math.max(0,m.navTop)-1||m.bottom>Math.min(height,m.navBottom)+1) findings.push({path,...m});
    }
    await page.screenshot({path:info.outputPath(role+'.png')});await context.close();
  }
  await info.attach('sidebar',{body:JSON.stringify(measurements,null,2),contentType:'application/json'});expect(findings).toEqual([]);
});

test('theme live cycle, persistence, navigation and original recovery',async({page},info)=>{
  await setup(page);await page.goto('/configuracion');await assertReady(page);
  await page.evaluate(()=>{(window as any).auditDocument=123;});
  const colors=[];
  for(const theme of ['light','dark','original']) {
    await page.locator(`input[name=interface-theme][value=${theme}]`).check();
    await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
    expect(await page.evaluate(()=>(window as any).auditDocument)).toBe(123);
    expect(await page.evaluate(()=>localStorage.getItem('ui-theme'))).toBe(theme);
    colors.push({theme,...await page.locator('.settings-card').evaluate(el=>({background:getComputedStyle(el).backgroundColor,color:getComputedStyle(el).color}))});
  }
  // Remove the fixture initializer before navigating: otherwise it would reset the preference.
  // It only initializes when unset in this context from this point onward.
  await page.evaluate(()=>{localStorage.setItem('ui-theme','dark');document.documentElement.dataset.theme='dark';});
  // Browser context init scripts cannot be removed; use a fresh context for persistence below.
  await info.attach('theme-colors',{body:JSON.stringify(colors),contentType:'application/json'});
});

test('theme preference survives reload and public navigation',async({page},info)=>{
  // API fixture without a repeated theme initializer, so the test can observe real persistence.
  await page.route('**/api/**',r=>r.fulfill({json:new URL(r.request().url()).pathname.endsWith('/auth/me')?{id:1,rol:'cliente',nombre:'Auditor',aprobado:true}:[]}));
  await page.goto('/login');await page.evaluate(()=>localStorage.setItem('token','audit'));
  await page.goto('/configuracion');await assertReady(page);
  for(const theme of ['light','dark','original']){
    await page.locator(`input[value=${theme}]`).check();
    await page.reload();await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
    await page.goto('/login');await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
    await page.goto('/recuperar-contrasena');await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
    await page.screenshot({path:info.outputPath('recovery-'+theme+'.png'),fullPage:true});
    await page.goto('/configuracion');await assertReady(page);
  }
});

test('review stars keyboard selection and validation',async({page})=>{
  await setup(page);await page.goto('/resena?cita=audit');await assertReady(page);
  const first=page.getByRole('radio',{name:'1 estrella',exact:true});await first.focus();await page.keyboard.press('Space');
  for(let i=0;i<4;i++) await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio',{name:'5 estrellas',exact:true})).toBeChecked();
  await page.getByLabel('Cuéntanos cómo fue tu atención').fill('Comentario completo de prueba');
  await expect(page.getByRole('button',{name:'Enviar evaluación'})).toBeEnabled();
});

for(const kind of ['service','slot','admin']) test(`modal keyboard ${kind}`,async({page},info)=>{
  await setup(page,kind==='admin'?'admin':'barbero');await ready(page,kind==='admin'?'/admin':'/perfil-profesional');
  if(kind!=='admin') await page.locator('.pro-nav-link[href="#organizacion"]').click();
  if(kind==='service') await page.getByRole('tab',{name:'Servicios'}).click();
  if(kind==='admin') await page.getByRole('button',{name:'Clientes',exact:true}).click();
  const trigger=kind==='service'?page.locator('#open-service-modal'):kind==='slot'?page.locator('.barber-slot:not(:disabled)').first():page.locator('[data-edit-id]').first();
  await trigger.focus();await page.keyboard.press('Enter');const dialog=page.getByRole('dialog');await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAccessibleName(/Agregar servicio|Editar bloque|Actualizar datos/);
  for(let i=0;i<18;i++){await page.keyboard.press(i<9?'Tab':'Shift+Tab');expect(await dialog.evaluate(el=>el.contains(document.activeElement))).toBe(true);}
  await page.screenshot({path:info.outputPath('modal.png'),fullPage:true});
  await page.keyboard.press('Escape');await expect(dialog).toBeHidden();await expect(trigger).toBeFocused();
});

test('map keyboard selection after denied permission',async({page},info)=>{
  await setup(page);await page.addInitScript(()=>Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition(_s,e){e({code:1});}},configurable:true}));
  await page.goto('/barberos');await page.locator('#nearby-toggle').click();
  await expect(page.locator('#client-manual-location')).toBeHidden();
  await page.locator('#client-map-toggle').click();
  const map=page.locator('#client-location [data-geo-map]');await map.scrollIntoViewIfNeeded();await expect(map).toHaveClass(/leaflet-container/);await map.focus();
  await page.keyboard.press('ArrowRight');await page.keyboard.press('Enter');
  await expect(page.locator('#client-location-status')).toContainText('Ubicación manual seleccionada');
  await info.attach('map-keyboard',{body:await map.getAttribute('tabindex')||'none',contentType:'text/plain'});
});
