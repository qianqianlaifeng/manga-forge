/* ============================================================
   store.js —— 用 IndexedDB 存原图，避免 localStorage 撑爆
   key: 图片 id（这里用分镜 id），value: dataURL
   ============================================================ */

const DB_NAME = 'bdmx.assets';
const STORE = 'images';
let dbp = null;

function openDB() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    let req;
    try { req = indexedDB.open(DB_NAME, 1); } catch (e) { reject(e); return; }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }).catch(() => null);
  return dbp;
}

async function tx(mode, fn) {
  const db = await openDB();
  if (!db) return null;
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const st = t.objectStore(STORE);
    let out;
    try { out = fn(st); } catch (e) { reject(e); return; }
    t.oncomplete = () => resolve(out && typeof out === 'object' && 'result' in out ? out.result : out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export async function putImage(id, dataUrl) {
  try { await tx('readwrite', (st) => st.put(dataUrl, id)); return true; } catch { return false; }
}

export async function getImage(id) {
  try { return await tx('readonly', (st) => st.get(id)); } catch { return null; }
}

export async function delImage(id) {
  try { await tx('readwrite', (st) => st.delete(id)); } catch {}
}

export async function allIds() {
  try { return (await tx('readonly', (st) => st.getAllKeys())) || []; } catch { return []; }
}

export async function clearAll() {
  try { await tx('readwrite', (st) => st.clear()); } catch {}
}
