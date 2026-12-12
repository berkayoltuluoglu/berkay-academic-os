import { emptyState } from './core.mjs';
let database;
function open() {
  if (!database) database = new Promise((resolve, reject) => {
    const request = indexedDB.open('academic-os-mobile', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('accounts');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('Cihaz depolaması açılamadı. Tarayıcı ayarlarını kontrol et.'));
  });
  return database;
}
export async function loadAccount(userId) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('accounts', 'readonly');
    const request = tx.objectStore('accounts').get(userId);
    tx.oncomplete = () => resolve(request.result || emptyState());
    tx.onerror = () => reject(tx.error);
  });
}
export async function saveAccount(userId, state) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('accounts', 'readwrite');
    tx.objectStore('accounts').put(state, userId);
    tx.oncomplete = resolve;
    tx.onabort = () => reject(new Error('Kayıt cihazda saklanamadı. Depolama alanını kontrol et.'));
    tx.onerror = () => reject(tx.error);
  });
}
export async function clearAccount(userId) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('accounts', 'readwrite');
    tx.objectStore('accounts').delete(userId);
    tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
  });
}
let fallback = Promise.resolve();
export function accountLock(userId, work) {
  if (navigator.locks) return navigator.locks.request(`academic-os:${userId}`, work);
  const result = fallback.then(work); fallback = result.catch(() => {}); return result;
}
