const {test}=require('node:test'); const assert=require('node:assert/strict');
const ts=require('typescript'), fs=require('node:fs'), vm=require('node:vm'),path=require('node:path');
function harness(){
 const storage=new Map();let online=true;const mod={exports:{}};
 const source=fs.readFileSync(path.join(__dirname,'../src/services/offlineService.ts'),'utf8');
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true,target:ts.ScriptTarget.ES2020}}).outputText;
 const deps={'@react-native-async-storage/async-storage':{getItem:async k=>storage.get(k)||null,setItem:async(k,v)=>storage.set(k,v),removeItem:async k=>storage.delete(k)},'@react-native-community/netinfo':{fetch:async()=>({isConnected:online}),addEventListener:()=>()=>{}}};
 vm.runInNewContext(code,{module:mod,exports:mod.exports,require:id=>deps[id],console,Date,Math});
 return {api:mod.exports,storage,setOnline:v=>online=v};
}
const request={method:'PUT',url:'/tasks/123456789012345678901234',data:{status:'COMPLETED'}};
test('sends before removing and retries failure without losing data',async()=>{
 const {api}=harness();api.setOfflineOwner('user-a');let attempts=0;
 api.setOfflineTransport(async()=>{if(++attempts===1)throw new Error('offline');});
 await api.addToQueue(request);await api.syncQueue();
 assert.equal((await api.getQueue()).length,1);assert.equal((await api.getQueue())[0].retries,1);
 await api.syncQueue();assert.equal(attempts,2);assert.equal((await api.getQueue()).length,0);
});
test('parallel enqueue and sync preserve all changes and send once',async()=>{
 const {api}=harness();api.setOfflineOwner('user-a');let sent=0;api.setOfflineTransport(async()=>{sent++});
 await Promise.all(Array.from({length:20},()=>api.addToQueue(request)));
 assert.equal((await api.getQueue()).length,20);
 await Promise.all([api.syncQueue(),api.syncQueue()]);assert.equal(sent,20);assert.equal((await api.getQueue()).length,0);
});
test('never replays another account or offline requests',async()=>{
 const {api,setOnline}=harness();api.setOfflineOwner('user-a');let sent=0;api.setOfflineTransport(async()=>sent++);
 await api.addToQueue(request);api.setOfflineOwner('user-b');await api.syncQueue();assert.equal(sent,0);
 api.setOfflineOwner('user-a');setOnline(false);await api.syncQueue();assert.equal(sent,0);assert.equal((await api.getQueue()).length,1);
});
test('does not persist authentication or non-idempotent requests',async()=>{
 const {api}=harness();api.setOfflineOwner('user-a');
 await assert.rejects(api.addToQueue({method:'POST',url:'/auth/login',data:{password:'secret'}}));
 await assert.rejects(api.addToQueue({method:'POST',url:'/tasks',data:{title:'new'}}));
 assert.equal((await api.getQueue()).length,0);
});
test('stops on a failed update, retaining later ordered updates',async()=>{
 const {api}=harness();api.setOfflineOwner('user-a');let sent=0;api.setOfflineTransport(async()=>{sent++;throw new Error('denied')});
 await api.addToQueue(request);await api.addToQueue(request);await api.syncQueue();assert.equal(sent,1);assert.equal((await api.getQueue()).length,2);
});
