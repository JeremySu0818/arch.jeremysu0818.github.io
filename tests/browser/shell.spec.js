import {test,expect} from '@playwright/test';
test('shell activates isolation, provides accessible mobile controls and persists offline',async({page,context})=>{
 await page.goto('/');
 await page.waitForFunction(()=>navigator.serviceWorker.controller && crossOriginIsolated);
 await expect(page.getByRole('heading',{name:'Linux， 就在這裡。'})).toBeVisible();
 await page.getByRole('button',{name:'使用說明'}).click();
 await expect(page.getByRole('dialog')).toBeVisible();
 await page.getByRole('button',{name:'關閉說明'}).click();
 await page.setViewportSize({width:390,height:844});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
 await expect(page.getByRole('button',{name:'Ctrl',exact:true})).toBeVisible();
 await context.setOffline(true);await page.reload();
 await expect(page.getByRole('button',{name:'使用說明'})).toBeVisible();
 expect(await page.evaluate(()=>crossOriginIsolated)).toBeTruthy();
});
