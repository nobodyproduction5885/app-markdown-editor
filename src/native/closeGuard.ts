// Native close requests arrive synchronously, before the asynchronous React
// Save / Discard / Cancel guard can complete. Prevent the OS close immediately,
// then destroy the window only when the document controller approves.
//
// Window.destroy() bypasses another closeRequested event. This helper is the
// only authorized caller and must never bypass a rejected document decision.
export interface CloseRequest {preventDefault():void}
export function guardedClose(
 canClose:()=>Promise<boolean>,
 approvedDestroy:()=>Promise<void>,
 reportFailure:(message:string)=>void
):(event:CloseRequest)=>void{
 let pending=false;
 return event=>{
  event.preventDefault();
  if(pending)return;
  pending=true;
  void Promise.resolve()
   .then(canClose)
   .then(async approved=>{if(approved)await approvedDestroy();})
   .catch(()=>{
    reportFailure('The Windows close operation could not finish. Your document remains open; review unsaved changes and retry.');
   })
   .finally(()=>{pending=false;});
 };
}
