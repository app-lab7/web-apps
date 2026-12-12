import { amountFields, fields, plans, safeUrl, stages } from './model.js';
import { browserDeviceStore } from './progress-device.mjs?v=3';

const database = indexedDB.open('iroha-mint-projects-v1', 1);
const ready = new Promise((resolve, reject) => {
  database.onupgradeneeded = () => database.result.createObjectStore('projects', { keyPath: 'id' });
  database.onsuccess = () => resolve(database.result);
  database.onerror = () => reject(new Error('このブラウザで案件の保存領域を開けませんでした。'));
  database.onblocked = () => reject(new Error('別のタブで管理サイトを閉じてから再読み込みしてください。'));
});
ready.catch(() => {});
const staleText = '別の画面で案件が更新されました。再読み込みしてから操作してください。';

function normalize(input) {
  if (!input || typeof input !== 'object') throw new Error('案件の形式を確認してください。');
  const record = { prototypeReady: input.prototypeReady === true };
  for (const [key, limit] of Object.entries(fields)) {
    const raw = input[key] ?? '';
    if (typeof raw !== 'string' || raw.length > limit) throw new Error('案件の入力内容を確認してください。');
    record[key] = raw.trim();
  }
  for (const [key, label] of Object.entries(amountFields)) {
    const value = input[key] ?? '';
    if (typeof value !== 'string' || (value !== '' && !/^\d{1,12}$/.test(value))) {
      throw new Error(label + 'には12桁以内の整数を入力してください。');
    }
    record[key] = value === '' ? '' : BigInt(value).toString();
  }
  if (!record.customer || !record.title || !stages.some(([stage]) => stage === record.stage) || !plans.includes(record.plan)) {
    throw new Error('お客様名・案件名・制作段階・プランを確認してください。');
  }
  if (record.deadline && (!/^\d{4}-\d{2}-\d{2}$/.test(record.deadline) ||
      Number.isNaN(Date.parse(record.deadline)) ||
      new Date(record.deadline).toISOString().slice(0, 10) !== record.deadline)) {
    throw new Error('公開予定日を確認してください。');
  }
  if (['preview', 'live', 'materials'].some(key => record[key] && !safeUrl(record[key]))) {
    throw new Error('URLは http:// または https:// から入力してください。');
  }
  return record;
}

async function transaction(mode, operation) {
  const db = await ready;
  return new Promise((resolve, reject) => {
    const tx = db.transaction('projects', mode);
    let result;
    let error;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(error || new Error('案件の読み込み・保存に失敗しました。'));
    operation(tx.objectStore('projects'), value => { result = value; }, failure => {
      error = failure;
      tx.abort();
    });
  });
}

// 案件データの保存先は Supabase(署名つきAPI)。この端末のIndexedDBは、初回の移行元としてだけ読む。
const API = 'https://sqtgtzouaodytpkapmqn.supabase.co/functions/v1/iroha-minto-projects-v1';
const MIGRATED = 'iroha-mint-projects:supabase-migrated-v1';
const deviceStore = browserDeviceStore();
let lastAt = 0;

async function call(kind, fields = {}) {
  const identity = await deviceStore.get().catch(() => null);
  if (!identity?.privateKey) throw new Error('この端末は未登録です。「進捗共有」から端末を登録してください。');
  lastAt = Math.max(Date.now(), lastAt + 1);
  const body = JSON.stringify({ v: 1, kind, at: lastAt, ...fields });
  const raw = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, identity.privateKey, new TextEncoder().encode(body)));
  const sig = btoa(String.fromCharCode(...raw)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  let response;
  try {
    response = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, body: JSON.stringify({ body, sig }), credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(20000) });
  } catch {
    throw new Error('サーバーに接続できませんでした。通信を確認してもう一度お試しください。');
  }
  if (response.status === 409) throw new Error(staleText);
  if (response.status === 401 || response.status === 403) throw new Error('この端末はまだ登録されていません。');
  if (!response.ok) throw new Error('サーバーの処理に失敗しました。時間をおいてもう一度お試しください。');
  return response.json();
}

function legacyList() {
  return transaction('readonly', (store, finish) => {
    const request = store.getAll();
    request.onsuccess = () => finish(request.result);
  });
}

// この端末に昔の案件が残っていれば、サーバーへ一度だけ移す(同じIDは上書きしない)。端末側は消さない。
async function migrateOnce() {
  try { if (localStorage.getItem(MIGRATED)) return; } catch { return; }
  let rows;
  try { rows = await legacyList(); } catch { return; }
  if (rows.length) {
    for (let i = 0; i < rows.length; i += 100) await call('restore', { rows: rows.slice(i, i + 100) });
  }
  try { localStorage.setItem(MIGRATED, new Date().toISOString()); } catch {}
}

export const projectStore = {
  async list() {
    await migrateOnce();
    const result = await call('list');
    return (result.records || []).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },
  async save(input, id) {
    const record = normalize(input);
    const result = await call('put', { id: id || null, expect: id ? input.updatedAt : null, record });
    return result.record;
  },
  async remove(id, updatedAt) {
    await call('remove', { id, expect: updatedAt });
  },
  async restore(backup) {
    if (backup?.version !== 1 || !Array.isArray(backup.records)) throw new Error('バックアップの形式が異なります。');
    const rows = [];
    for (const entry of backup.records) {
      const record = normalize(entry);
      if (typeof entry.id !== 'string' || !/^[a-f0-9-]{36}$/i.test(entry.id) ||
          typeof entry.updatedAt !== 'string' || Number.isNaN(Date.parse(entry.updatedAt))) {
        throw new Error('バックアップ内の案件情報が破損しています。');
      }
      rows.push({ ...record, id: entry.id, updatedAt: new Date(entry.updatedAt).toISOString() });
    }
    let added = 0;
    for (let i = 0; i < rows.length; i += 100) added += (await call('restore', { rows: rows.slice(i, i + 100) })).added;
    return added;
  },
};
