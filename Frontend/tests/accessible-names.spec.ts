import { test, expect, type Page, type TestInfo } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { qualityFixture, ready } from './quality-fixture';
import { protect } from './audit-20261127-safety';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import CalendarSlot from '../src/components/calendar/CalendarSlot';

// Playwright's server-side TSX transform can use the classic JSX runtime.
(globalThis as any).React=React;
async function axe(page: Page,selector: string,info: TestInfo){const r=await new AxeBuilder({page}).include(selector).withRules(['label-content-name-mismatch']).analyze();await info.attach('axe-names',{body:JSON.stringify({violations:r.violations,incomplete:r.incomplete}),contentType:'application/json'});expect(r.violations.map(v=>({id:v.id,count:v.nodes.length,example:v.nodes[0]?.html}))).toEqual([]);}
for(const theme of ['original','light','dark'])for(const [width,height]of [[1366,768],[768,1024],[390,844]])test(`${theme} ${width}: account disclosure and weekly slots`,async({page,context},info)=>{
 await protect(context);await page.setViewportSize({width,height});await qualityFixture(page,'barbero',theme);await ready(page,'/perfil-profesional');
 const trigger=page.locator('[data-session-trigger]');
 await expect(trigger).toHaveAccessibleName(width>760?'Usuario de prueba Barbero':'Usuario de prueba');await expect(trigger).toHaveAccessibleDescription('Abrir menú de usuario');
 const id=await trigger.getAttribute('aria-controls');expect(id).toBeTruthy();expect(await page.locator(`[id="${id}"]`).count()).toBe(1);
 await expect(trigger).toHaveAttribute('aria-expanded','false');
 // Reach the trigger by Tab, without relying on a pointer or direct focus().
 for(let n=0;n<40&&!(await trigger.evaluate(el=>el===document.activeElement));n++)await page.keyboard.press('Tab');
 await expect(trigger).toBeFocused();expect(await trigger.evaluate(el=>getComputedStyle(el).outlineStyle)).not.toBe('none');
 await page.keyboard.press('Enter');await expect(trigger).toHaveAttribute('aria-expanded','true');const dropdown=page.locator('[data-session-dropdown]');await expect(dropdown).toHaveAttribute('aria-hidden','false');await expect(dropdown).toBeVisible();
 await page.keyboard.press('Tab');await expect(dropdown.getByRole('link',{name:'Mi perfil',exact:true})).toBeFocused();
 await page.keyboard.press('Escape');await expect(trigger).toBeFocused();await expect(dropdown).toBeHidden();await expect(trigger).toHaveAttribute('aria-expanded','false');
 await page.keyboard.press('Space');await expect(dropdown).toBeVisible();await page.keyboard.press('Space');await expect(dropdown).toBeHidden();
 await axe(page,'[data-session-nav]',info);
 await page.locator('.pro-nav-link[href="#organizacion"]').click();await expect(page.locator('.barber-slot').first()).toBeVisible();
 const labels=await page.locator('.barber-slot').evaluateAll(elements=>elements.map(el=>({visible:(el as HTMLElement).innerText.replace(/\s+/g,' ').trim(),name:el.getAttribute('aria-label')})));
 for(const item of labels){expect(item.name).toContain(item.visible);expect(item.name).toMatch(/\d{2}:\d{2}–\d{2}:\d{2}/);}
 await info.attach('slot-names',{body:JSON.stringify(labels,null,2),contentType:'application/json'});await axe(page,'.barber-calendar',info);
 const slot=page.locator('.barber-slot:not(:disabled)').first();await slot.focus();await page.keyboard.press('Tab');await page.keyboard.press('Shift+Tab');await expect(slot).toBeFocused();
 expect(await slot.evaluate(el=>getComputedStyle(el).outlineStyle)).not.toBe('none');await page.keyboard.press('Enter');await expect(page.getByRole('dialog')).toBeVisible();await page.keyboard.press('Escape');await expect(slot).toBeFocused();
 await page.keyboard.press('Space');await expect(page.getByRole('dialog')).toBeVisible();await page.keyboard.press('Escape');
 await page.screenshot({path:info.outputPath('weekly.png'),fullPage:true});
});

test('rendered names cover availability, blocks, partial intervals and reservation continuations',async({page,context},info)=>{
 await protect(context);
 const cases=[
  ...['available','booking','break','unconfigured'].map(status=>({status,timeLabel:'09:00–10:00',summaryTime:'09:15–09:45',pending:true,detail:'Detalle adicional'})),
  {status:'reserved',disabled:true,timeLabel:'09:00–10:00',reservationSummary:{client:'María Pérez',service:'Corte clásico',time:'09:15–10:15'},detail:'María Pérez · Corte clásico · 09:15–10:15'},
  {status:'reserved',disabled:true,timeLabel:'10:00–11:00',reservationSummary:{client:'María Pérez',service:'Corte clásico',time:'09:15–10:15',continuation:true}},
  {status:'available',timeLabel:'09:00–10:00',intervalSegments:[{start:25,end:50,status:'break'}]},
 ];
 const html=cases.map(props=>renderToStaticMarkup(React.createElement(CalendarSlot,{dateLabel:'lunes, 7 de enero de 2030',onClick:()=>{},...props} as any))).join('');
 await page.setContent(`<html lang="es"><title>CalendarSlot variants</title><main>${html}</main></html>`);
 const buttons=page.locator('button');const records=[];
 for(let n=0;n<cases.length;n++){const b=buttons.nth(n);const visible=(await b.innerText()).replace(/\s+/g,' ').trim(),name=await b.getAttribute('aria-label');expect(name).toContain(visible);expect(name).toContain('lunes, 7 de enero de 2030');await expect(b).toHaveAccessibleName(name!);records.push({visible,name});}
 expect(records[4].name!.match(/María Pérez/g)).toHaveLength(1);expect(records[5].name).toContain('Continuación de reserva 09:15–10:15');expect(records[5].name).toContain('Reservado');
 await info.attach('variants',{body:JSON.stringify(records,null,2),contentType:'application/json'});await axe(page,'main',info);
});
