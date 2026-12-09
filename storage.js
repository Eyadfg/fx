/* ============================================================
   نظام تخزين محمي v6.1
   حماية ثلاثية ضد فقدان البيانات:
   1. localStorage (سريع، حد 5-10MB)
   2. IndexedDB (مستقر، حد مئات MB)
   3. تذكير دوري بالتصدير
   ============================================================ */
"use strict";

const Storage = (function(){

  const DB_NAME = 'tradingAgent_v61';
  const STORE_NAME = 'main';
  const DB_VERSION = 1;
  let db = null;

  /* فتح IndexedDB */
  function openDB(){
    return new Promise((resolve,reject)=>{
      if(db){ resolve(db); return; }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onerror = ()=>reject(req.error);
      req.onsuccess = ()=>{ db = req.result; resolve(db); };
      req.onupgradeneeded = (e)=>{
        const database = e.target.result;
        if(!database.objectStoreNames.contains(STORE_NAME)){
          database.createObjectStore(STORE_NAME, { keyPath:'key' });
        }
      };
    });
  }

  /* حفظ في IndexedDB */
  async function saveToIDB(key, value){
    try{
      const database = await openDB();
      return new Promise((resolve,reject)=>{
        const tx = database.transaction([STORE_NAME], 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.put({ key, value, updatedAt: new Date().toISOString() });
        req.onsuccess = ()=>resolve(true);
        req.onerror = ()=>reject(req.error);
      });
    }catch(e){ console.warn('IDB save failed', e); return false; }
  }

  /* قراءة من IndexedDB */
  async function loadFromIDB(key){
    try{
      const database = await openDB();
      return new Promise((resolve,reject)=>{
        const tx = database.transaction([STORE_NAME], 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(key);
        req.onsuccess = ()=>resolve(req.result ? req.result.value : null);
        req.onerror = ()=>reject(req.error);
      });
    }catch(e){ console.warn('IDB load failed', e); return null; }
  }

  /* حفظ مزدوج */
  async function save(key, value){
    let lsSuccess = false, idbSuccess = false;
    try{
      localStorage.setItem(key, JSON.stringify(value));
      lsSuccess = true;
    }catch(e){ console.warn('localStorage full or blocked', e); }
    idbSuccess = await saveToIDB(key, value);
    return { lsSuccess, idbSuccess };
  }

  /* قراءة بأولوية IndexedDB ثم localStorage */
  async function load(key){
    // جرّب IndexedDB أولاً (أكثر استقراراً)
    try{
      const idbValue = await loadFromIDB(key);
      if(idbValue !== null && idbValue !== undefined) return idbValue;
    }catch(e){}
    // ارجع لـ localStorage
    try{
      const lsValue = localStorage.getItem(key);
      if(lsValue) return JSON.parse(lsValue);
    }catch(e){}
    return null;
  }

  /* تصدير كامل البيانات لملف */
  async function exportAll(keys){
    const result = {};
    for(const key of keys){
      result[key] = await load(key);
    }
    return {
      exportedAt: new Date().toISOString(),
      version: '6.1',
      data: result
    };
  }

  /* استيراد كامل */
  async function importAll(exportData){
    if(!exportData || !exportData.data) throw new Error('ملف غير صالح');
    const keys = Object.keys(exportData.data);
    for(const key of keys){
      if(exportData.data[key] !== null){
        await save(key, exportData.data[key]);
      }
    }
    return keys.length;
  }

  /* فحص آخر تصدير - للتذكير الدوري */
  async function getLastExportDate(){
    const date = await load('lastExportDate');
    return date || null;
  }
  async function markExportDate(){
    await save('lastExportDate', new Date().toISOString());
  }
  async function daysSinceLastExport(){
    const date = await getLastExportDate();
    if(!date) return 999;
    const diff = Date.now() - new Date(date).getTime();
    return Math.floor(diff / (1000*60*60*24));
  }

  /* فحص صحة التخزين عند البداية */
  async function healthCheck(criticalKeys){
    const report = { lsAvailable:false, idbAvailable:false, dataSynced:true, issues:[] };
    try{
      localStorage.setItem('__test__','1');
      localStorage.removeItem('__test__');
      report.lsAvailable = true;
    }catch(e){ report.issues.push('localStorage غير متاح'); }
    try{
      await openDB();
      report.idbAvailable = true;
    }catch(e){ report.issues.push('IndexedDB غير متاح'); }
    // فحص توافق البيانات بين الطبقتين
    for(const key of criticalKeys){
      try{
        const ls = localStorage.getItem(key);
        const idb = await loadFromIDB(key);
        if(ls && !idb){
          // البيانات في LS فقط - انسخها لـ IDB
          await saveToIDB(key, JSON.parse(ls));
          report.issues.push('تم نسخ '+key+' من LS إلى IDB');
        } else if(!ls && idb){
          // البيانات في IDB فقط - استرجعها لـ LS
          try{ localStorage.setItem(key, JSON.stringify(idb)); }catch(e){}
        }
      }catch(e){}
    }
    return report;
  }

  return { save, load, exportAll, importAll, healthCheck, daysSinceLastExport, markExportDate };
})();

if(typeof module!=='undefined' && module.exports){ module.exports = Storage; }
