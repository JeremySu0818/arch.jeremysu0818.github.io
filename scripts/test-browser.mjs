import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdir,access} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createServer} from 'node:net';
const run=(command,args,options={})=>new Promise((res,rej)=>{
 const child=spawn(command,args,{stdio:'inherit',...options});child.on('error',rej);child.on('exit',code=>code===0?res():rej(new Error(`${command} exited ${code}`)));
});
await mkdir('.build',{recursive:true});
try{await access('.build/container2wasm/.git');}catch{await run('git',['clone','--depth','1','https://github.com/ktock/container2wasm.git','.build/container2wasm']);}
const rev='3f0f9be4d5ee201ea1a12f9700e6e3ef52c8b345';
await run('git',['fetch','--depth','1','origin',rev],{cwd:'.build/container2wasm'});
await run('git',['checkout',rev],{cwd:'.build/container2wasm'});
await run('go',['build','-trimpath','-o',resolve('.build/c2w-net'),'./cmd/c2w-net'],{cwd:'.build/container2wasm'});
await run('go',['test','./...'],{cwd:'proxy'});
await run('go',['build','-o',resolve('.build/arch-relay'),'.'],{cwd:'proxy'});
const port=await new Promise(res=>{const server=createServer();server.listen(0,'127.0.0.1',()=>{const p=server.address().port;server.close(()=>res(p));});});
const token=randomBytes(32).toString('hex');
const relay=spawn(resolve('.build/arch-relay'),[],{stdio:['ignore','ignore','inherit'],env:{...process.env,PROXY_TOKEN:token,SITE_ORIGIN:'http://127.0.0.1:4173',C2W_NET:resolve('.build/c2w-net'),LISTEN_ADDR:`127.0.0.1:${port}`}});
try {
 let ready=false;
 for(let attempt=0;attempt<100;attempt++){try{ready=(await fetch(`http://127.0.0.1:${port}/healthz`)).ok;}catch{}if(ready)break;await new Promise(r=>setTimeout(r,100));}
 if(!ready)throw new Error('Network relay did not start');
 await run('npx',['playwright','test'],{env:{...process.env,E2E_PROXY:`ws://127.0.0.1:${port}/?token=${token}`}});
}finally{relay.kill('SIGTERM');}
