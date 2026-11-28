import {Terminal} from '@xterm/xterm';
import {FitAddon} from '@xterm/addon-fit';
import {diskDirectory, createDisk, disks, importDisk, exportDisk, removeDisk, resizeDisk, exclusive} from './storage.js';
import {loadManifest,cacheRuntime} from './runtime.js';
import './style.css';
const $ = id => document.getElementById(id);
const term = new Terminal({cursorBlink:true,convertEol:false,fontSize:13,fontFamily:'"SFMono-Regular",Consolas,"Liberation Mono",monospace',scrollback:5000,theme:{background:'#0b1112',foreground:'#d6e5de',cursor:'#a5dfbf',selectionBackground:'#3b6556',green:'#a5dfbf'}});
const fit = new FitAddon(); term.loadAddon(fit); term.open($('terminal'));

new ResizeObserver(()=>{try { fit.fit(); } catch { /* Terminal has no dimensions while hidden. */ }}).observe($('terminal'));
let list=[], manifest, running=false, busy=false, worker, started, ctrl=false;
const status = message => { $('status').textContent=message; $('settings-status').textContent=message; };
term.onData(text => worker?.postMessage({type:'input', text}));
term.onBinary(value => worker?.postMessage({type:'input', text:Uint8Array.from(value, ch=>ch.charCodeAt(0))}));
term.onResize(({cols,rows}) => worker?.postMessage({type:'resize', cols, rows}));

const fail = error => { console.error(error); status(error.message || String(error)); term.writeln(`\r\n\x1b[31m${String(error.message || error).replace(/[\x00-\x1f\x7f]/g,' ')}\x1b[0m`); };
function update() {
  for (const id of ['create','import','export','resize','delete','disk','memory','proxy']) $(id).disabled=busy || running;
  for (const id of ['export','resize','delete']) $(id).disabled ||= !list.length;
  $('boot').disabled=busy || running || !manifest || !list.length || !crossOriginIsolated;
  $('power').disabled=!running;
  $('dot').classList.toggle('running',running);
}
async function refresh() {
  const old=$('disk').value; list=await disks(); $('disk').replaceChildren();
  if (!list.length) $('disk').add(new Option('尚未建立磁碟',''));
  for (const d of list) $('disk').add(new Option(`${d.name} · ${(d.bytes/1024**3).toFixed(1)} GiB`,d.id));
  if (list.some(d=>d.id===old)) $('disk').value=old;
  const estimate=await navigator.storage.estimate();
  $('usage').textContent=`${(estimate.usage/1024**3).toFixed(2)} / ${(estimate.quota/1024**3).toFixed(1)} GiB`;
  $('quota').value=estimate.usage/estimate.quota; update();
}
const selected=()=>list.find(d=>d.id===$('disk').value);
function action(id, callback) { $(id).addEventListener('click',async()=>{
  if (busy) return; busy=true; update();
  try { await callback(); } catch(e) { if(e.name!=='AbortError') fail(e); }
  finally { busy=false; await refresh().catch(fail); update(); }
}); }
function progress({received,written}) { status(`正在寫入本機磁碟 · ${(received/1024**2).toFixed(0)} MiB 讀入 / ${(written/1024**3).toFixed(2)} GiB 寫入`); }
action('create',async()=>{
  if (!manifest) throw new Error('需要有效的 Arch 執行環境清單才能建立磁碟。');
  const name=prompt('為本機環境命名','Arch Linux'); if (!name?.trim()) return;
  const {quota,usage}=await navigator.storage.estimate();
  if (quota-usage < manifest.diskBytes) throw new Error('可用配額不足以建立資料磁碟。');
  await navigator.storage.persist();
  const assets = await cacheRuntime(manifest, status);
  const disk = await createDisk(await assets['data.kwsparse.gz'].getFile(), name.trim(), manifest.diskBytes);
  await refresh(); $('disk').value=disk.id;
  status('本機磁碟已建立，開機檔案已完成離線快取。');
});
$('import').onclick=()=> $('file').click();
$('file').onchange=async()=>{
  const file=$('file').files[0]; if (!file || running || busy) return;
  busy=true; update();
  try { const d=await importDisk(file.stream(),{name:file.name.replace(/\.(raw|img)(\.gz)?$/i,''),gzip:/\.gz$/i.test(file.name),progress}); await refresh(); $('disk').value=d.id; status('磁碟匯入完成。'); }
  catch(e) {fail(e);} finally {busy=false; $('file').value=''; await refresh();}
};
action('export',async()=>{await exportDisk(selected()); status('已啟動本機磁碟匯出。');});
action('delete',async()=>{const d=selected(); if(confirm(`永久刪除「${d.name}」？此操作無法復原。`)){await removeDisk(d); status('本機磁碟已刪除。');}});
action('resize',async()=>{const d=selected(); const input=prompt('新磁碟容量（GiB，只能擴充；下次開機會擴充 ext4 檔案系統）',String(Math.ceil(d.bytes/1024**3)+2)); if(input===null)return; const size=Number(input)*1024**3; const {usage,quota}=await navigator.storage.estimate(); if(size-d.bytes>quota-usage)throw new Error('可用儲存配額不足。'); await resizeDisk(d,size); status('磁碟已擴充。');});
action('persist',async()=>{status(await navigator.storage.persist()?'瀏覽器已允許保留網站資料。請仍定期匯出備份。':'瀏覽器未授予持久儲存權限，請定期匯出備份。');});
$('proxy').value=localStorage.getItem('arch-wisp')||'';
$('memory').value=localStorage.getItem('arch-memory')||'1024';
action('boot',async()=>{
  const d=selected(), proxy=$('proxy').value.trim();
  if(proxy){const u=new URL(proxy); if(u.protocol!=='wss:' && !(['localhost','127.0.0.1','[::1]'].includes(location.hostname) && u.protocol==='ws:'))throw new Error('請使用安全的 wss:// 網路代理。'); if(u.username||u.password)throw new Error('代理網址不可包含使用者密碼。');}
  localStorage.setItem('arch-wisp',proxy); localStorage.setItem('arch-memory',$('memory').value);
  const assets = await cacheRuntime(manifest, status);
  await exclusive(d.id, async () => {
    const disk = await (await diskDirectory()).getFileHandle(d.file);
    worker = new Worker(new URL('./kernel-worker.js', location.href), {type:'module'});
    started = performance.now();
    running = true;
    update();
    term.reset();
    status(`正在啟動 ${d.name}`);
    try {
      await new Promise((resolve, reject) => {
        worker.onmessage = ({data}) => {
          switch (data.type) {
            case 'output': term.write(data.bytes); break;
            case 'started': status(`${d.name} · 執行中`); term.focus(); break;
            case 'error': reject(new Error(data.message)); break;
            case 'exit':
              if (data.code !== 0) reject(new Error(`核心已停止（${data.code}）${data.reason}`));
              else { status('環境已結束，現在可管理磁碟。'); resolve(); }
              break;
          }
        };
        worker.onerror = event => reject(new Error(event.message || '核心 Worker 中止。'));
        worker.onmessageerror = () => reject(new Error('核心 Worker 訊息無法解析。'));
        worker.postMessage({type:'boot', assets, disk, memoryMiB:Number($('memory').value),
          proxy, cols:term.cols, rows:term.rows});
      });
    } finally {
      worker.terminate();
      worker = null;
      running = false;
      $('elapsed').textContent = '已停止';
      update();
    }
  });
});
$('power').onclick=()=>{if(running&&confirm('儲存工作並回到登入 shell 後，按確定以 exit 正常關機。'))term.input('\x03exit\r',true);};
$('focus').onclick=()=>term.focus();
$('fullscreen').onclick=async()=>{try {if(document.fullscreenElement)await document.exitFullscreen();else await document.querySelector('.workspace').requestFullscreen();}catch(e){fail(e);}};
$('help').onclick=()=> $('help-dialog').showModal();
$('ctrl').onclick=()=>{ctrl=!ctrl; $('ctrl').setAttribute('aria-pressed',String(ctrl)); term.focus();};
term.attachCustomKeyEventHandler(event=>{if(ctrl&&event.type==='keydown'&&event.key.length===1){term.input(String.fromCharCode(event.key.toUpperCase().charCodeAt(0)&31),true);ctrl=false;$('ctrl').setAttribute('aria-pressed','false');return false;}return true;});
const keys={Escape:'\x1b',Tab:'\t',ArrowUp:'\x1b[A',ArrowDown:'\x1b[B',ArrowLeft:'\x1b[D',ArrowRight:'\x1b[C',PageUp:'\x1b[5~',PageDown:'\x1b[6~'};
for(const button of document.querySelectorAll('[data-key]')){button.onpointerdown=e=>e.preventDefault();button.onclick=()=>{term.input(keys[button.dataset.key],true);term.focus();};}
window.addEventListener('error',()=>{if(running){status('引擎發生錯誤。請重新載入頁面以釋放磁碟，再檢查環境。');$('power').disabled=true;}});
window.addEventListener('beforeunload',event=>{if(running||busy){event.preventDefault();event.returnValue='';}});
let installPrompt;
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('install').hidden=false;});
$('install').onclick=async()=>{await installPrompt?.prompt();installPrompt=null;$('install').hidden=true;};
function connection(){ $('connection').textContent=navigator.onLine?'網路可用':'裝置離線'; }
window.addEventListener('online',connection); window.addEventListener('offline',connection); connection();
setInterval(()=>{if(running){const seconds=Math.floor((performance.now()-started)/1000);$('elapsed').textContent=`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')} 執行中`;}},1000);
async function start(){
  if(!isSecureContext||!navigator.storage?.getDirectory||!navigator.locks||!window.WebAssembly)throw new Error('此環境需要 HTTPS、WebAssembly、Web Locks 與 OPFS 支援。');
  if(!('serviceWorker'in navigator))throw new Error('瀏覽器未提供 Service Worker，無法建立離線與隔離環境。');
  await navigator.serviceWorker.register('./sw.js',{scope:'./'});
  await navigator.serviceWorker.ready;
  if(!navigator.serviceWorker.controller){
    status('正在啟用本機隔離環境…');
    await new Promise(resolve=>navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true}));
    location.reload();return;
  }
  if(!crossOriginIsolated)throw new Error('跨來源隔離尚未啟用，無法配置 SharedArrayBuffer。請關閉同網域舊分頁後重新開啟。');
  if (typeof WebAssembly.Suspending !== 'function' || typeof WebAssembly.promising !== 'function') throw new Error('此瀏覽器缺少 WebAssembly JSPI，無法啟動核心。');
  await refresh();manifest=await loadManifest();status('準備就緒。選擇或建立本機磁碟。');
  if (!list.length) term.writeln('請在「設定」建立資料磁碟，再啟動 Arch Linux。');
}
start().catch(fail).finally(update);

export {term as terminal};
