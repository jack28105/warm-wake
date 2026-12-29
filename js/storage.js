// Local state, sleep/wake logs, streaks, and IndexedDB photo album

const SETTINGS_KEY = 'warmwake_settings_v1';
const LOGS_KEY = 'warmwake_logs_v1';
const COMMIT_KEY = 'warmwake_bedtime_commits_v1';

export const DEFAULT_RITUALS = [
  '喝一杯温热的水',
  '把厚外套先拉进被窝暖 1 分钟',
  '冲一杯热美式 / 热牛奶',
  '热水洗把脸，彻底赶走寒意',
  '拉开窗帘晒 2 分钟冬日晨光',
  '放一首提神歌，换好出门衣服'
];

export const DEFAULT_SETTINGS = {
  wakeTime: '07:30',
  bedTime: '23:30',
  selectedRitual: DEFAULT_RITUALS[0],
  cityId: 'auto',
  persona: 'warm', // warm | savage | crisp
  sound: 'chime', // chime | chord | pulse
  warmupSeconds: 60,
  enableVoice: true,
  enableQuiz: true,
  enablePhoto: true
};

export function getTodayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(patch) {
  const next = { ...loadSettings(), ...patch };
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  } catch {
    // ignore quota errors
  }
  return next;
}

export function loadLogs() {
  try {
    const raw = localStorage.getItem(LOGS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveWakeLog(entry) {
  const logs = loadLogs();
  const idx = logs.findIndex((item) => item.date === entry.date);
  if (idx >= 0) {
    logs[idx] = { ...logs[idx], ...entry };
  } else {
    logs.unshift(entry);
  }
  logs.sort((a, b) => (a.date < b.date ? 1 : -1));
  try {
    localStorage.setItem(LOGS_KEY, JSON.stringify(logs));
  } catch {
    // ignore
  }
  return logs;
}

export function loadBedtimeCommits() {
  try {
    const raw = localStorage.getItem(COMMIT_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function recordBedtimeCommit(bedTimeStr) {
  const now = new Date();
  const dateKey = getTodayKey(now);
  const [bh, bm] = bedTimeStr.split(':').map(Number);
  const nowMins = now.getHours() * 60 + now.getMinutes();
  const bedMins = bh * 60 + bm;

  // Consider "on time" if committed within evening hours before target bedtime (or before midnight if target is <= 23:59)
  const isOnTime = nowMins >= 18 * 60 && nowMins <= bedMins + 15;
  const commits = loadBedtimeCommits();
  const existing = commits.find((c) => c.date === dateKey);
  if (!existing) {
    commits.unshift({
      date: dateKey,
      time: now.toTimeString().slice(0, 5),
      onTime: isOnTime
    });
    try {
      localStorage.setItem(COMMIT_KEY, JSON.stringify(commits.slice(0, 60)));
    } catch {
      // ignore
    }
  }
  return { isOnTime, commits };
}

export function computeStats() {
  const logs = loadLogs();
  const commits = loadBedtimeCommits();
  const dateSet = new Set(logs.map((l) => l.date));
  const todayKey = getTodayKey();

  // Compute current consecutive wake-up streak (including today or up to yesterday)
  let streak = 0;
  const cursor = new Date();
  if (!dateSet.has(todayKey)) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (dateSet.has(getTodayKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  const total = logs.length;
  const avgSec = total
    ? Math.round(logs.reduce((acc, l) => acc + (l.elapsedSec || 0), 0) / total)
    : 0;
  const earlyBedCount = commits.filter((c) => c.onTime).length;
  const todayDone = dateSet.has(todayKey);

  // Hearth level
  let tierName = '星火微光 · Lv.1';
  if (streak >= 14) tierName = '满室生春 · Lv.4';
  else if (streak >= 7) tierName = '噼啪柴火 · Lv.3';
  else if (streak >= 3) tierName = '暖炭生烟 · Lv.2';

  return {
    streak,
    total,
    avgSec,
    earlyBedCount,
    todayDone,
    tierName,
    logs
  };
}

// ================= IndexedDB Photo Album =================
const DB_NAME = 'warmwake_photos_db';
const STORE_NAME = 'photos';

function openPhotoDB() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function savePhotoRecord(record) {
  try {
    const db = await openPhotoDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve(record);
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Graceful fallback: store up to 5 recent photos in localStorage
    try {
      const fallback = JSON.parse(localStorage.getItem('warmwake_photos_fb') || '[]');
      fallback.unshift(record);
      localStorage.setItem('warmwake_photos_fb', JSON.stringify(fallback.slice(0, 5)));
    } catch {
      // ignore
    }
    return record;
  }
}

export async function listPhotoRecords() {
  try {
    const db = await openPhotoDB();
    const items = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    return items.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  } catch {
    try {
      return JSON.parse(localStorage.getItem('warmwake_photos_fb') || '[]');
    } catch {
      return [];
    }
  }
}

export async function deletePhotoRecord(id) {
  try {
    const db = await openPhotoDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    try {
      const fallback = JSON.parse(localStorage.getItem('warmwake_photos_fb') || '[]');
      localStorage.setItem(
        'warmwake_photos_fb',
        JSON.stringify(fallback.filter((p) => p.id !== id))
      );
    } catch {
      // ignore
    }
  }
}

export async function clearAllData() {
  localStorage.removeItem(LOGS_KEY);
  localStorage.removeItem(COMMIT_KEY);
  localStorage.removeItem('warmwake_photos_fb');
  try {
    const db = await openPhotoDB();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}
