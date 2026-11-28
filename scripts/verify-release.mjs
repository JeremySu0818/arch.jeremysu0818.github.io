import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const manifest=JSON.parse(await readFile('dist/runtime/manifest.json','utf8'));
const required=['qemu.mjs','qemu-system-x86_64.wasm','qemu-system-x86_64.worker.js','bzImage','initramfs.img','bios-256k.bin','vgabios-stdvga.bin','kvmvapic.bin','linuxboot_dma.bin','efi-virtio.rom','arch.raw.gz'];
if(manifest.arch!=='x86_64'||manifest.schema!==1)throw new Error('Invalid runtime manifest');
let total=0;
for(const name of required){
 const entry=manifest.files.find(f=>f.name===name);if(!entry)throw new Error(`Missing runtime ${name}`);
 const file=await readFile(`dist/runtime/${name}`);total+=file.length;
 if(file.length!==entry.bytes||createHash('sha256').update(file).digest('hex')!==entry.sha256)throw new Error(`Integrity failure: ${name}`);
}
if(total>1024**3)throw new Error('Site exceeds GitHub Pages 1 GiB published size');
if((await readFile('dist/CNAME','utf8')).trim()!=='arch.jeremytw.qzz.io')throw new Error('Wrong CNAME');
console.log('Release assets verified');
