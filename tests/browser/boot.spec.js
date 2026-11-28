import {test as base,expect,chromium} from '@playwright/test';
import {mkdtemp,rm,writeFile,readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
const test=base.extend({context:async({},use)=>{
 const profile=process.env.E2E_PROFILE || await mkdtemp(join(resolve('.build'),'browser-profile-'));
 const context=await chromium.launchPersistentContext(profile,{headless:true,baseURL:'http://127.0.0.1:4173'});
 if(process.env.E2E_PROFILE){const session=await context.newCDPSession(context.pages()[0]);await session.send('Storage.clearDataForOrigin',{origin:'http://127.0.0.1:4173',storageTypes:'service_workers,cache_storage'});await session.detach();}
 try{await use(context);}finally{await context.close();if(!process.env.E2E_PROFILE)await rm(profile,{recursive:true,force:true});}
}});
import {existsSync} from 'node:fs';
test('real x86-64 kernel, pacman, clean shutdown and offline OPFS reboot',async({page,context})=>{
 test.setTimeout(2400000);
 test.skip(!existsSync('dist/runtime/manifest.json'),'Build complete runtime assets to run the real guest acceptance test');
 page.on('console',message=>{if(message.type()==='error')console.error(message.text());});
 page.on('pageerror',error=>console.error('PAGE ERROR',error));
 const observer=setInterval(async()=>{try{await page.screenshot({path:'.build/acceptance-live.png'});const text=await page.locator('.xterm-rows').innerText();await writeFile('.build/acceptance-console.txt',text);console.log('Browser status:',await page.locator('#status').innerText(),'Console:',text.slice(-350));}catch{}},15000);
 observer.unref();
 await page.goto('/');await page.waitForFunction(()=>navigator.serviceWorker.controller&&crossOriginIsolated);
 await expect(page.locator('#status')).toContainText('準備就緒');
 if(await page.locator('#disk').inputValue()===''){page.once('dialog',dialog=>dialog.accept('Acceptance Arch'));await page.locator('#create').click();}
 await expect(page.locator('#boot')).toBeEnabled({timeout:300000});
 if(process.env.E2E_PROXY)await page.locator('#proxy').fill(process.env.E2E_PROXY);
 await page.locator('#boot').click();
 const rows=page.locator('.xterm-rows');
 await expect.poll(async()=>{const state=await page.locator('#status').innerText();if(state.includes('環境已結束'))throw new Error(state+' '+await rows.innerText());return rows.innerText();},{timeout:300000,intervals:[1000]}).toContain('[arch@arch-browser');
 const input=page.locator('.xterm-helper-textarea');
 await input.pressSequentially("uname -m; pacman -Q pacman; printf durable > ~/browser-persistence; sync",{delay:15});await input.press('Enter');
 await expect(rows).toContainText('x86_64',{timeout:60000});
 await expect(rows).toContainText(/pacman \d+\./,{timeout:60000});
 const probe=Buffer.from(await readFile('tests/guest/integer.c')).toString('base64');
 await input.pressSequentially(`printf '%s' '${probe}' | base64 -d > /tmp/cpu-check.c; gcc -O2 /tmp/cpu-check.c -o /tmp/cpu-check && /tmp/cpu-check`,{delay:1});await input.press('Enter');
 await expect(rows).toContainText('integer-regression:passed',{timeout:60000});

 if(process.env.E2E_PROXY){
  await input.pressSequentially('curl --fail --retry 5 https://archlinux.org/robots.txt',{delay:10});await input.press('Enter');
  await expect(rows).toContainText('User-agent:',{timeout:180000});
  await input.pressSequentially('sudo pacman -Sy --noconfirm tree && tree --version',{delay:10});await input.press('Enter');
  await expect(rows).toContainText(/tree v[0-9]/,{timeout:300000});
  await input.pressSequentially('git clone https://aur.archlinux.org/yay-bin.git /tmp/yay-bin && cd /tmp/yay-bin && makepkg -si --noconfirm && yay --version',{delay:10});await input.press('Enter');
  await expect(rows).toContainText(/yay v[0-9]/,{timeout:600000});
 }
 await input.pressSequentially('sudo systemctl poweroff',{delay:15});await input.press('Enter');
 await expect(page.locator('#status')).toContainText('環境已結束',{timeout:180000});
 await context.setOffline(true);await page.reload();
 await page.locator('#proxy').fill('');
 await expect(page.locator('#status')).toContainText('準備就緒');
 await page.locator('#boot').click();
 await expect.poll(async()=>{const state=await page.locator('#status').innerText();if(state.includes('環境已結束'))throw new Error(state+' '+await rows.innerText());return rows.innerText();},{timeout:300000,intervals:[1000]}).toContain('[arch@arch-browser');
 await input.pressSequentially('cat ~/browser-persistence',{delay:15});await input.press('Enter');
 await expect(rows).toContainText('durable',{timeout:60000});
 await input.pressSequentially('sudo systemctl poweroff',{delay:15});await input.press('Enter');
 await expect(page.locator('#status')).toContainText('環境已結束',{timeout:180000});
});
