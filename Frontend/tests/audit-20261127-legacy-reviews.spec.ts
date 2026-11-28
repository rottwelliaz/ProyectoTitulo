import { test, expect, type Page } from './audit-20261127-fixture';
import { tableResponse } from './datatable-fixture';
async function fixture(page: Page, signed = true, attendance: boolean | null = true) {
  if (signed) await page.addInitScript(() => localStorage.setItem('token','synthetic-review'));
  let published = 0;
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
        published++;
        expect(route.request().postDataJSON()).toEqual({puntuacion:5,comentario:'Excelente atención y servicio.'});
        return json({message:'¡Gracias! Tu reseña fue publicada correctamente.'},201);
      }
      return json({id:'owned',profesional:'Barbero Prueba',servicio:'Corte',fecha_hora:'2026-11-26T15:00:00Z',estado:'confirmada',asistio:attendance,resena:null});
    }
    if(path.endsWith('/barberos/7/perfil')) return json({id:7,usuario:{nombre:'Barbero Prueba'},biografia:null,especialidades:[],lugarTrabajo:null,servicios:[]});
    if(path.endsWith('/barberos/7/resenas')) return json({page:1,total:2,promedio:4.5,items:[{id:1,autor:'María',puntuacion:5,comentario:'<img src=x onerror="window.reviewXss=1"> Excelente servicio',fecha_publicacion:'2026-11-26T15:00:00Z'}]});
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
  await page.getByRole('button',{name:'Publicar reseña'}).click();
  await expect(page.getByRole('status')).toContainText('publicada correctamente');expect(count()).toBe(1);
  await expect(page.getByRole('button',{name:'Publicar reseña'})).toHaveCount(0);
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
  await expect(page.locator('.reviews-section')).toContainText('4,5 estrellas (2 reseñas)');
  await expect(page.locator('.review-comment')).toContainText('<img src=x');
  await expect(page.locator('.review-comment img')).toHaveCount(0);
  expect(await page.evaluate(()=>(window as any).reviewXss)).toBeUndefined();
  await expect(page.locator('.reviews-section')).toContainText('Atención verificada');
});
test('historial distingue pendiente de evaluación y reseña enviada',async({page})=>{
  await fixture(page);await page.goto('/mis-citas');
  await expect(page.getByRole('link',{name:'Confirmar atención',exact:true})).toHaveCount(1);
  await expect(page.getByText('Reseña enviada',{exact:true})).toBeVisible();
  await expect(page.getByRole('link',{name:'Confirmar atención',exact:true})).toHaveAttribute('href','/resena?cita=owned');
});
test('confirmación positiva abre formulario y se conserva al recargar',async({page})=>{
  await fixture(page,true,null);await page.goto('/resena?cita=owned');
  await expect(page.getByRole('heading',{name:'¿Se realizó tu atención?'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Publicar reseña'})).toHaveCount(0);
  await page.getByRole('button',{name:'Sí, recibí la atención'}).click();
  await expect(page.getByRole('button',{name:'Publicar reseña'})).toBeVisible();
  await page.reload();await expect(page.getByRole('button',{name:'Publicar reseña'})).toBeVisible();
});
test('respuesta negativa no habilita reseña ni cambia la reserva',async({page})=>{
  await fixture(page,true,null);await page.goto('/resena?cita=owned');
  await page.getByRole('button',{name:'No, no se realizó'}).click();
  await expect(page.getByText('No registraremos una reseña para esta cita. Puedes volver a tus reservas.')).toBeVisible();
  await expect(page.getByRole('button',{name:'Publicar reseña'})).toHaveCount(0);
  await page.reload();await expect(page.getByRole('button',{name:'Publicar reseña'})).toHaveCount(0);
});
test('catálogo muestra promedio y cantidad de reseñas reales',async({page})=>{
  await fixture(page,false);await page.goto('/barberos');
  await expect(page.locator('.barber-profile-card')).toContainText('4,5 estrellas (2 reseñas)');
});

