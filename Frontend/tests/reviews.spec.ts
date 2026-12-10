import { test, expect, type Page } from '@playwright/test';
import { tableResponse } from './datatable-fixture';
import AxeBuilder from '@axe-core/playwright';
async function fixture(page: Page, signed = true, attendance: boolean | null = true, expectedBody = {puntuacion:5,comentario:'Excelente atención y servicio.',publicarComentario:false}) {
  if (signed) await page.addInitScript(() => localStorage.setItem('token','synthetic-review'));
  let published = 0;
  let review: typeof expectedBody & { id: number } | null = null;
  await page.route('**/api/**', async route => {
    const url=new URL(route.request().url()), path=url.pathname;
    const json=(value:any,status=200)=>route.fulfill({status,json:value});
    if(path.endsWith('/auth/login')) return json({token:'synthetic-review',user:{id:1,rol:'cliente'}});
    if(path.endsWith('/auth/me')) return json({id:1,nombre:'Cliente',rol:'cliente',aprobado:true});
    if(path.endsWith('/citas/owned/asistencia')) { attendance=route.request().postDataJSON().asistio; return json({asistio:attendance,message:attendance?'Gracias por confirmar.':'Gracias por avisarnos.'}); }
    if(path.endsWith('/citas/cliente/resenas')) return json([{citaId:'reviewed'}]);
    if(path.endsWith('/citas/cliente/mias')) return json(tableResponse(url,['owned','reviewed'].map(id=>({id,estado:'finalizada',fecha_hora:'2026-11-26T15:00:00Z',duracionReservada:60,barbero:{usuario:{nombre:'Barbero'},lugarTrabajo:null},servicio:{nombre_servicio:'Corte'}}))));
    if(path.endsWith('/usuarios')) return json([{id:2,nombre:'Barbero Prueba',rol:'barbero',aprobado:true,perfilBarbero:{id:7,servicios:[],lugarTrabajo:null}}]);
    if(path.endsWith('/barberos/calificaciones')) return json([{barberoId:7,total:2,promedio:4.5}]);
    if(path.endsWith('/citas/owned/resena')) {
      if(route.request().method()==='POST') {
        if (review) return json({message:'Ya enviaste una reseña para esta cita'},409);
        published++;
        expect(route.request().postDataJSON()).toEqual(expectedBody);
        review = { id:12, ...expectedBody };
        return json({message:'¡Gracias! Tu evaluación fue registrada correctamente.'},201);
      }
      return json({id:'owned',profesional:'Barbero Prueba',servicio:'Corte',fecha_hora:'2026-11-26T15:00:00Z',estado:'confirmada',asistio:attendance,resena:review});
    }
    if(path.endsWith('/barberos/7/perfil')) return json({id:7,usuario:{nombre:'Barbero Prueba'},biografia:null,especialidades:[],lugarTrabajo:null,servicios:[]});
    if(path.endsWith('/barberos/7/resenas')) return json({page:1,total:2,totalComentarios:1,promedio:4.5,items:[{id:1,autor:'María',puntuacion:5,comentario:'<img src=x onerror="window.reviewXss=1"> Excelente servicio',fecha_publicacion:'2026-11-26T15:00:00Z'}]});
    return json([]);
  });
  return ()=>published;
}
for(const width of [390,1280]) test(`reseña ${width}px: estrellas, contador, publicación y sin desbordamiento`,async({page})=>{
  const count=await fixture(page);
  await page.setViewportSize({width,height:900});await page.goto('/resena?cita=owned');
  await expect(page.getByRole('heading',{name:'Barbero Prueba'})).toBeVisible();
  await page.getByRole('radio',{name:'5 estrellas',exact:true}).check();
  await expect(page.getByRole('radio',{name:'5 estrellas',exact:true})).toBeChecked();
  await page.getByLabel('Cuéntanos cómo fue tu atención').fill('Excelente atención y servicio.');
  await expect(page.locator('#review-counter')).toContainText('30/500');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.getByRole('button',{name:'Enviar evaluación'}).click();
  await expect(page.getByRole('status')).toContainText('registrada correctamente');expect(count()).toBe(1);
  await expect(page.getByRole('button',{name:'Enviar evaluación'})).toHaveCount(0);
});
test('enlace requiere login y regresa a la misma cita después de autenticarse',async({page})=>{
  await fixture(page,false);await page.goto('/resena?cita=owned');
  await expect(page).toHaveURL(/\/login\?redirect=/);
  expect(new URL(page.url()).searchParams.get('redirect')).toBe('/resena?cita=owned');
  await page.locator('[name=email]').fill('cliente@example.com');await page.locator('[name=password]').fill('Clave de prueba 2026');
  await page.getByRole('button',{name:'Entrar',exact:true}).click();
  await expect(page).toHaveURL(/\/resena\?cita=owned$/);
  await expect(page.getByRole('heading',{name:'Barbero Prueba'})).toBeVisible();
});
test('perfil público muestra promedio real y comentario como texto, sin ejecutar HTML',async({page})=>{
  await fixture(page,false);await page.goto('/barbero?barbero=7');
  await expect(page.getByRole('heading',{name:'Reseñas y calificaciones'})).toBeVisible();
  await expect(page.locator('.reviews-section')).toContainText('4,5 estrellas (2 evaluaciones)');
  await expect(page.locator('.review-comment')).toContainText('<img src=x');
  await expect(page.locator('.review-comment img')).toHaveCount(0);
  expect(await page.evaluate(()=>(window as any).reviewXss)).toBeUndefined();
  await expect(page.locator('.reviews-section')).toContainText('Atención verificada');
});
test('historial distingue pendiente de evaluación y reseña enviada',async({page})=>{
  await fixture(page);await page.goto('/mis-citas');
  await expect(page.getByRole('link',{name:'Reseña',exact:true})).toHaveCount(1);
  await expect(page.getByText('Reseña enviada',{exact:true})).toBeVisible();
  await expect(page.getByRole('link',{name:'Reseña',exact:true})).toHaveAttribute('href','/resena?cita=owned');
});
test('confirmación positiva abre formulario y se conserva al recargar',async({page})=>{
  await fixture(page,true,null);await page.goto('/mis-citas');
  await page.getByRole('link',{name:'Reseña',exact:true}).press('Enter');
  await expect(page).toHaveURL(/\/resena\?cita=owned$/);
  await expect(page.getByRole('heading',{name:'¿Se realizó tu atención?'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Enviar evaluación'})).toHaveCount(0);
  await page.getByRole('button',{name:'Sí, recibí la atención'}).click();
  await expect(page.getByRole('button',{name:'Enviar evaluación'})).toBeVisible();
  await page.reload();await expect(page.getByRole('button',{name:'Enviar evaluación'})).toBeVisible();
});
test('respuesta negativa no habilita reseña ni cambia la reserva',async({page})=>{
  await fixture(page,true,null);await page.goto('/resena?cita=owned');
  await page.getByRole('button',{name:'No, no se realizó'}).click();
  await expect(page.getByText('No registraremos una reseña para esta cita. Puedes volver a tus reservas.')).toBeVisible();
  await expect(page.getByRole('button',{name:'Enviar evaluación'})).toHaveCount(0);
  await page.reload();await expect(page.getByRole('button',{name:'Enviar evaluación'})).toHaveCount(0);
});
test('catálogo muestra promedio y cantidad de reseñas reales',async({page})=>{
  await fixture(page,false);await page.goto('/barberos');
  await expect(page.locator('.barber-profile-card')).toContainText('4,5 estrellas (2 evaluaciones)');
});

for (const body of [
  {puntuacion:5,comentario:'Excelente atención pública.',publicarComentario:true},
  {puntuacion:4,comentario:'Comentario privado.',publicarComentario:false},
  {puntuacion:5,comentario:'',publicarComentario:false},
]) test(`envía ${body.puntuacion} estrellas, comentario ${JSON.stringify(body.comentario)} y publicación ${body.publicarComentario}`, async ({page}) => {
  const count=await fixture(page,true,true,body);
  await page.goto('/resena?cita=owned');
  await page.getByRole('radio',{name:`${body.puntuacion} estrellas`,exact:true}).check();
  const consent=page.getByRole('checkbox',{name:'Publicar mi comentario en el perfil del barbero'});
  await expect(consent).not.toBeChecked();
  if (body.comentario) await page.getByLabel('Cuéntanos cómo fue tu atención').fill(body.comentario);
  else await expect(consent).toBeDisabled();
  if (body.publicarComentario) await consent.check();
  await page.getByRole('button',{name:'Enviar evaluación'}).click();
  await expect(page.getByRole('status')).toContainText('registrada correctamente');
  await page.reload();
  await expect(page.getByRole('status')).toContainText('Reseña enviada');
  await expect(page.getByText(`Tu puntuación: ${body.puntuacion}/5`)).toBeVisible();
  if (body.comentario) {
    await expect(page.locator('.review-comment')).toHaveText(body.comentario);
    await expect(page.locator('.review-visibility-label')).toHaveText(body.publicarComentario ? 'Autorizaste la publicación de tu comentario.' : 'Tu comentario es privado.');
  }
  await expect(page.getByRole('button',{name:'Enviar evaluación'})).toHaveCount(0);
  expect(count()).toBe(1);
});

test('promedio y total incluyen evaluaciones privadas; paginación usa solo comentarios públicos',async({page})=>{
  await fixture(page,false);
  await page.route('**/api/usuarios/barberos/7/resenas?*',route=>{
    const current=Number(new URL(route.request().url()).searchParams.get('page'));
    return route.fulfill({json:{total:25,totalComentarios:11,promedio:14/3,page:current,items:Array.from({length:current===1?10:1},(_,i)=>({id:current*10+i,autor:'Cliente',puntuacion:5,comentario:'Comentario autorizado',fecha_publicacion:'2026-11-26T15:00:00Z'}))}});
  });
  await page.goto('/barbero?barbero=7');
  await expect(page.locator('.reviews-section')).toContainText('4,67 estrellas (25 evaluaciones)');
  await expect(page.locator('.review-item')).toHaveCount(10);
  await expect(page.getByRole('navigation',{name:'Páginas de reseñas'})).toContainText('Página 1 de 2');
  await page.getByRole('button',{name:'Siguiente',exact:true}).click();
  await expect(page.locator('.review-item')).toHaveCount(1);
  await expect(page.getByRole('button',{name:'Siguiente',exact:true})).toBeDisabled();
});

for (const total of [0,12]) test(`perfil sin comentarios públicos con ${total} evaluaciones`,async({page})=>{
  await fixture(page,false);
  await page.route('**/api/usuarios/barberos/7/resenas?*',route=>route.fulfill({json:{total,totalComentarios:0,promedio:total?4.5:null,page:1,items:[]}}));
  await page.goto('/barbero?barbero=7');
  const section=page.locator('.reviews-section');
  await expect(section).toContainText(total?'4,5 estrellas (12 evaluaciones)':'Este profesional aún no ha recibido evaluaciones.');
  await expect(section.locator('.review-item')).toHaveCount(0);
  await expect(section.getByRole('navigation')).toHaveCount(0);
  await expect(section).not.toContainText('Comentario privado');
});

for (const theme of ['original','light','dark']) for (const width of [1920,1366,768,390,360]) {
  test(`privacidad accesible en ${theme} a ${width}px`,async({page},info)=>{
    await fixture(page);
    await page.addInitScript(theme=>localStorage.setItem('ui-theme',theme),theme);
    await page.setViewportSize({width,height:width>1000?1080:844});
    await page.goto('/resena?cita=owned');
    await page.getByRole('radio',{name:'5 estrellas',exact:true}).check();
    const comment = page.getByLabel('Cuéntanos cómo fue tu atención');
    await comment.fill('Excelente atención, muy puntual y profesional.');
    const consent=page.getByRole('checkbox',{name:'Publicar mi comentario en el perfil del barbero'});
    await expect(consent).not.toBeChecked();
    await expect(page.locator('#review-privacy-state')).toContainText('Tu comentario será privado');
    await comment.press('Tab');
    await expect(consent).toBeFocused();
    await page.keyboard.press('Space');
    await expect(consent).toBeChecked();
    await expect(page.locator('#review-privacy-state')).toContainText('Tu comentario será público');
    await page.keyboard.press('Space');await expect(consent).not.toBeChecked();
    expect(await consent.evaluate(element=>getComputedStyle(element).outlineStyle)).not.toBe('none');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    const scan=await new AxeBuilder({page}).include('.review-panel').withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
    expect(scan.violations).toEqual([]);
    await consent.evaluate(element=>(element as HTMLElement).blur());
    await page.screenshot({path:info.outputPath('formulario-privacidad.png'),fullPage:true});
    await page.goto('/barbero?barbero=7');
    await expect(page.locator('.review-comment')).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.screenshot({path:info.outputPath('evaluaciones-publicas.png'),fullPage:true});
  });
}
