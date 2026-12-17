import { test, expect, type Page, type TestInfo } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { qualityFixture, ready } from './quality-fixture';
import { protect } from './audit-20261127-safety';

const themes=['original','light','dark'] as const;
const sizes=[[1920,1080],[1366,768],[768,1024],[390,844],[360,800]];
async function scan(page: Page,selector: string,info: TestInfo,name: string){
 const result=await new AxeBuilder({page}).include(selector).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
 await info.attach(name,{body:JSON.stringify({violations:result.violations,incomplete:result.incomplete},null,2),contentType:'application/json'});
 const colors=await page.locator(selector).evaluate(root=>[...root.querySelectorAll<HTMLElement>('.geo-label,.geo-hint,.geo-status,[data-geo-locate],#cancel-workplace-edit'),...(root.matches('#nearby-toggle')?[root]:[])].filter(el=>el.checkVisibility()&&!(el as HTMLButtonElement).disabled).map(el=>{
  let parent:Element|null=el,bg='';while(parent){const color=getComputedStyle(parent).backgroundColor;if(!color.startsWith('rgba')&&color!=='transparent'){bg=color;break;}parent=parent.parentElement;}
  return{selector:el.id||el.className||el.tagName,text:el.textContent?.trim(),color:getComputedStyle(el).color,background:bg};
 }));
 await info.attach(name+'-colors',{body:JSON.stringify(colors,null,2),contentType:'application/json'});
 expect.soft(result.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))).toEqual([]);
}
for(const theme of themes)for(const [width,height]of sizes)test(`${theme} ${width}x${height}: reviews, public profile, catalog and workplace`,async({browser},info)=>{
 for(const kind of ['review','public','catalog','workplace'] as const){
  const context=await browser.newContext({viewport:{width,height},serviceWorkers:'block'});await protect(context);const page=await context.newPage();
  await qualityFixture(page,kind==='workplace'?'barbero':'cliente',theme);
  await page.route('**/api/citas/audit/resena',r=>r.fulfill({json:{id:'audit',profesional:'Profesional de prueba',servicio:'Corte',fecha_hora:'2029-12-01T15:00:00Z',asistio:true,resena:null}}));
  await page.route('**/api/usuarios/barberos/*/resenas*',r=>r.fulfill({json:{total:1,promedio:5,page:1,items:[{id:1,autor:'Cliente de prueba',puntuacion:5,comentario:'Excelente servicio de prueba.',fecha_publicacion:'2029-12-01T15:00:00Z'}]}}));
  await page.addInitScript(()=>Object.defineProperty(navigator,'geolocation',{configurable:true,value:{clearWatch(){},watchPosition(_success: PositionCallback, error: (position: { code: number }) => void){error({code:1});}}}));
  const paths={review:'/resena?cita=audit',public:'/barbero?barbero=10',catalog:'/barberos',workplace:'/perfil-profesional#mi-negocio'};
  await ready(page,paths[kind]);
  let selector;
  if(kind==='review'){
   await expect(page.locator('.review-stars')).toBeVisible();await page.getByRole('radio',{name:'5 estrellas',exact:true}).check();await page.getByLabel('Cuéntanos cómo fue tu atención').fill('Comentario para probar los temas.');selector='.review-panel';
   const expected={original:'rgb(6, 27, 51)',light:'rgb(255, 255, 255)',dark:'rgb(21, 23, 28)'};
   await expect(page.locator(selector)).toHaveCSS('background-color',expected[theme]);
   await page.route('**/api/citas/audit/resena',r=>r.fulfill({status:503,json:{message:'No se pudo publicar. Inténtalo nuevamente.'}}));
   await page.getByRole('button',{name:'Enviar evaluación'}).click();await expect(page.getByRole('alert')).toBeVisible();
  }else if(kind==='public'){await expect(page.locator('.review-item')).toBeVisible();selector='.reviews-section';}
  else if(kind==='catalog'){
   await page.locator('#nearby-toggle').click();await page.locator('#client-map-toggle').click();await expect(page.locator('#client-manual-location')).toBeVisible();await page.locator('[data-geo-map]').scrollIntoViewIfNeeded();await expect(page.locator('[data-geo-map]')).toHaveClass(/leaflet-container/);
   await page.locator('#distance-filter').selectOption('10');await expect(page.locator('#distance-filter')).toHaveValue('10');selector='.nearby-filters';
   if(width===390)await scan(page,'#nearby-toggle',info,'axe-active-nearby');
  }else{
   await page.locator('#edit-workplace').click();await page.locator('[data-geo-map]').scrollIntoViewIfNeeded();await expect(page.locator('[data-geo-map]')).toHaveClass(/leaflet-container/);selector='#workplace-form';
  }
  if(kind==='catalog'||kind==='workplace'){
   const expected={original:'rgb(6, 37, 68)',light:'rgb(255, 255, 255)',dark:'rgb(21, 23, 28)'};
   await expect(page.locator('.location-picker')).toHaveCSS('background-color',expected[theme]);
   const map=page.locator('[data-geo-map]');await map.focus();await page.keyboard.press('ArrowRight');await page.keyboard.press('Enter');await expect(page.locator('.geo-marker')).toHaveCount(1);
  }
  if(width===390)await scan(page,selector,info,'axe-'+kind);
  expect.soft(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),kind).toBe(true);
  await page.screenshot({path:info.outputPath(kind+'.png'),fullPage:true});
  if(kind==='workplace'){
   await page.locator('#cancel-workplace-edit').click();await expect(page.locator('#edit-workplace')).toBeVisible();
   // Exercise the same form's establishment registration state with an isolated empty profile.
   await page.route('**/api/auth/me',r=>r.fulfill({json:{id:1,nombre:'Profesional',rol:'barbero',aprobado:true,perfilBarbero:{id:10,lugarTrabajo:null,especialidades:[]}}}));
   await page.route('**/api/profesional/perfil',r=>r.fulfill({json:{id:10,lugarTrabajo:null,especialidades:[],biografia:'',servicios:[]}}));
   await page.route('**/api/lugartrabajo',r=>r.fulfill({json:[]}));await page.reload();await ready(page,paths.workplace);await expect(page.locator('#save-workplace')).toBeVisible();await page.locator('[data-geo-map]').scrollIntoViewIfNeeded();await expect(page.locator('[data-geo-map]')).toHaveClass(/leaflet-container/);
   if(width===390)await scan(page,'#workplace-form',info,'axe-register-workplace');
  }
  await context.close();
 }
});

test('visible theme selector updates review and map immediately and survives reload',async({page,context})=>{
 await protect(context);await context.route('**/api/**',r=>r.fulfill({json:new URL(r.request().url()).pathname.endsWith('/auth/me')?{id:1,rol:'cliente',nombre:'Auditor',aprobado:true}:[]}));
 await page.goto('/login');await page.evaluate(()=>localStorage.setItem('token','audit'));await ready(page,'/configuracion');
 const review=await context.newPage();await review.route('**/api/citas/audit/resena',r=>r.fulfill({json:{id:'audit',profesional:'Profesional',fecha_hora:'2029-12-01T15:00:00Z',asistio:true}}));await ready(review,'/resena?cita=audit');
 const catalog=await context.newPage();await ready(catalog,'/barberos');
 for(const theme of ['light','dark','original'] as const){
  await page.locator(`[data-theme-option=${theme}]`).click();await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
  for(const other of [review,catalog])await expect(other.locator('html')).toHaveAttribute('data-theme',theme);
  const expected={original:'rgb(6, 27, 51)',light:'rgb(255, 255, 255)',dark:'rgb(21, 23, 28)'};await expect(review.locator('.review-panel')).toHaveCSS('background-color',expected[theme]);
  const geo={original:'rgb(6, 37, 68)',light:'rgb(255, 255, 255)',dark:'rgb(21, 23, 28)'};await expect(catalog.locator('.location-picker')).toHaveCSS('background-color',geo[theme]);
  await page.reload();await expect(page.locator('html')).toHaveAttribute('data-theme',theme);await review.reload();await expect(review.locator('.review-panel')).toHaveCSS('background-color',expected[theme]);
 }
});
