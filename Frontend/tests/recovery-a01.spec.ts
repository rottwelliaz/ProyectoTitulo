import { test, expect } from '@playwright/test';

test.beforeEach(async({context})=>{
  await context.route('**/*',r=>{
    const u=new URL(r.request().url());
    if(u.pathname.startsWith('/api/'))return r.fulfill({status:501,json:{message:'Unmocked API blocked'}});
    return u.origin==='http://127.0.0.1:4322'?r.continue():r.abort();
  });
});

for(const theme of ['original','light','dark'])test(`slow initialization, retained email and single request: ${theme}`,async({page},info)=>{
  await page.setViewportSize({width:320,height:568});
  await page.addInitScript(t=>localStorage.setItem('ui-theme',t),theme);
  let release!:()=>void;const gate=new Promise<void>(r=>release=r);
  let scripts=0,calls=0,finish!:()=>void;const responseGate=new Promise<void>(r=>finish=r);
  const documentPosts:string[]=[];
  page.on('request',r=>{if(r.method()==='POST'&&r.resourceType()==='document')documentPosts.push(r.url());});
  // Block module delivery, including the hashed bundle used by preview.
  await page.route('**/*',async r=>{
    if(r.request().resourceType()==='script'){scripts++;await gate;}
    await r.fallback();
  });
  await page.route('**/api/auth/forgot-password',async r=>{
    calls++;expect(r.request().postDataJSON()).toEqual({email:'audit@test.invalid'});
    await responseGate;await r.fulfill({json:{message:'Si el correo está registrado, recibirás las instrucciones.'}});
  });
  try{
    await page.goto('/recuperar-contrasena',{waitUntil:'commit'});
    const email=page.getByLabel('Correo electrónico'),button=page.getByRole('button',{name:'Enviar enlace'});
    await email.fill('audit@test.invalid');await expect(button).toBeDisabled();
    await email.press('Enter');
    // Exercise both native button activation and requestSubmit before initialization.
    await page.locator('#recovery-form').evaluate((form:HTMLFormElement)=>{form.querySelector<HTMLButtonElement>('button[type=submit]')!.click();form.requestSubmit();});
    expect(scripts).toBeGreaterThan(0);expect(documentPosts).toEqual([]);expect(calls).toBe(0);await expect(email).toHaveValue('audit@test.invalid');
    release();await page.waitForLoadState('load');await expect(button).toBeEnabled();await expect(email).toHaveValue('audit@test.invalid');
    await button.click();await expect(page.getByRole('button',{name:'Enviando...'})).toBeDisabled();
    await page.locator('#recovery-form').evaluate((form:HTMLFormElement)=>{form.requestSubmit();form.requestSubmit();});
    await expect.poll(()=>calls).toBe(1);finish();
    await expect(page.getByRole('status')).toContainText('Si el correo está registrado');await expect(email).toHaveValue('audit@test.invalid');
    expect(calls).toBe(1);expect(documentPosts).toEqual([]);await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.screenshot({path:info.outputPath('success.png'),fullPage:true});
  }finally{release();finish();}
});

test('validation, error and retry preserve email',async({page})=>{
  let calls=0;await page.route('**/api/auth/forgot-password',r=>{calls++;return r.fulfill({status:calls===1?503:200,json:{message:calls===1?'Inténtalo nuevamente.':'Solicitud recibida.'}});});
  await page.goto('/recuperar-contrasena');const email=page.getByLabel('Correo electrónico'),button=page.getByRole('button',{name:'Enviar enlace'});
  await expect(button).toBeEnabled();await button.click();expect(calls).toBe(0);
  await email.fill('correo-invalido');await button.click();expect(calls).toBe(0);
  await email.fill('audit@test.invalid');await button.click();await expect(page.getByRole('status')).toContainText('Inténtalo nuevamente');await expect(email).toHaveValue('audit@test.invalid');await expect(button).toBeEnabled();
  await button.click();await expect(page.getByRole('status')).toContainText('Solicitud recibida');expect(calls).toBe(2);await expect(email).toHaveValue('audit@test.invalid');
});
