let registration=null,applying=false;
export const pwaState={status:'pwaPreparing',waiting:false};
// Publish worker readiness without coupling cache lifecycle to library state.
function notify(){window.dispatchEvent(new Event('pwa-state'));}
// Register the offline shell and announce waiting updates without interrupting an open editor.
export async function startPwa(){
  if(!('serviceWorker' in navigator)||!window.isSecureContext){pwaState.status='pwaUnavailable';notify();return;}
  navigator.serviceWorker.addEventListener('controllerchange',()=>{if(applying)location.reload();else{pwaState.status='pwaReload';notify();}});
  try{
    registration=await navigator.serviceWorker.register('./sw.js',{type:'module',updateViaCache:'none'});
    // Reflect cache availability after worker lifecycle transitions.
    const sync=()=>{pwaState.waiting=Boolean(registration.waiting);pwaState.status=registration.active?'pwaReady':'pwaPreparing';notify();};
    // Capture the installing worker before it can become redundant on a failed precache.
    const watch=()=>{const worker=registration.installing;worker?.addEventListener('statechange',()=>{sync();if(worker.state==='redundant'&&!registration.active){pwaState.status='pwaFailed';notify();}});};
    registration.addEventListener('updatefound',watch);watch();
    sync();await navigator.serviceWorker.ready;sync();
  }catch{pwaState.status='pwaFailed';notify();}
}
// Request activation for an explicitly selected update and reload only this requesting tab.
export function applyUpdate(){if(registration?.waiting){applying=true;registration.waiting.postMessage({type:'APPLY_UPDATE'});}}
