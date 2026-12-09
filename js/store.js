/* Undo, redo, persisted project settings and imported media. */
(() => {
  const C=window.Cal,KEY='amphoreus-calendar-project-v3';
  let dbPromise=null;
  function db(){
    if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
      if(!window.indexedDB){reject(Error('IndexedDB unavailable'));return;}
      const r=indexedDB.open(KEY,1);
      r.onupgradeneeded=()=>r.result.createObjectStore('state');
      r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
      r.onblocked=()=>reject(Error('Storage blocked'));
    });
    return dbPromise;
  }
  async function read(){
    try{
      const d=await db();
      const v=await new Promise((resolve,reject)=>{
        const r=d.transaction('state','readonly').objectStore('state').get('current');
        r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
      });
      if(v)return v;
    }catch(error){}
    try{const v=localStorage.getItem(KEY);return v?JSON.parse(v):null;}catch(error){return null;}
  }
  async function write(state){
    try{
      const d=await db();
      await new Promise((resolve,reject)=>{
        const t=d.transaction('state','readwrite');t.objectStore('state').put(state,'current');
        t.oncomplete=()=>resolve();t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error);
      });
      return true;
    }catch(error){
      try{localStorage.setItem(KEY,JSON.stringify(state));return true;}catch(error){return false;}
    }
  }
  C.PackStore=class {
    constructor(){this.state=C.defaultState();this.past=[];this.future=[];this.editStart=null;this.listeners=new Set();this.timer=null;this.onSave=()=>{};}
    async init(){
      const v=await read();if(v){try{this.state=C.normalizeState(v);}catch(error){}}
      this.emit('init');
    }
    listen(fn){this.listeners.add(fn);return()=>this.listeners.delete(fn);}
    emit(reason){for(const f of this.listeners)f(reason,this.state);}
    push(s){this.past.push(s);if(this.past.length>40)this.past.shift();this.future=[];}
    finish(){if(this.editStart){this.push(this.editStart);this.editStart=null;this.emit('finish');}}
    mutate(fn,opts={}){
      if(opts.live){
        if(!this.editStart)this.editStart=C.clone(this.state);
        fn(this.state);this.emit('live');
      }else{
        this.finish();
        if(opts.history!==false)this.push(C.clone(this.state));
        fn(this.state);this.emit(opts.reason||'change');
      }
      this.schedule();
    }
    replace(state){this.finish();this.push(C.clone(this.state));this.state=C.normalizeState(state);this.emit('replace');this.schedule();}
    undo(){
      this.finish();if(!this.past.length)return;
      this.future.push(C.clone(this.state));this.state=this.past.pop();this.emit('undo');this.schedule();
    }
    redo(){
      this.finish();if(!this.future.length)return;
      this.past.push(C.clone(this.state));this.state=this.future.pop();this.emit('redo');this.schedule();
    }
    schedule(){
      clearTimeout(this.timer);this.onSave('pending');
      this.timer=setTimeout(()=>this.flush(),320);
    }
    async flush(){
      clearTimeout(this.timer);
      const snapshot=C.clone(this.state);
      const ok=await write(snapshot);this.onSave(ok?'saved':'error');
      return ok;
    }
  };
})();
