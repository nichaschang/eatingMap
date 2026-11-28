// 前後端共用的欄位規則與驗證（伺服器與示範模式都用這一份）。
import { STATION_NAMES } from './stations.js';

export const CATEGORIES = ['麵食', '飯類', '小吃', '甜點', '飲料', '咖啡', '早午餐', '異國', '火鍋', '其他'];
export const LIMITS = { name: 40, note: 200 };
export const STATUS = { visited: '去過', want: '想去' };
export const PRICE_LABELS = ['', '$', '$$', '$$$', '$$$$'];
export const PRICE_HINTS = ['', '150 元內', '150–300 元', '300–600 元', '600 元以上'];

export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
  }
}

const clean = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

const toInt = (v, max, label) => {
  if (v === undefined || v === null || v === '') return 0;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > max) throw new ValidationError(`${label}要是 0–${max}`);
  return n;
};

const isDate = (s) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

export function assertStation(station) {
  if (typeof station !== 'string' || !STATION_NAMES.has(station)) {
    throw new ValidationError('找不到這個車站');
  }
  return station;
}

// 回傳整理過的店家資料；不合規就丟 ValidationError。
export function parseStore(input) {
  if (!input || typeof input !== 'object') throw new ValidationError('資料格式錯誤');
  const station = assertStation(input.station);
  const name = clean(input.name);
  const category = clean(input.category);
  const note = clean(input.note);
  const status = input.status === undefined || input.status === '' ? 'visited' : input.status;
  const visitedOn = clean(input.visitedOn);

  if (!name) throw new ValidationError('請輸入店名');
  if (name.length > LIMITS.name) throw new ValidationError(`店名最多 ${LIMITS.name} 個字`);
  if (category && !CATEGORIES.includes(category)) throw new ValidationError('類型不在選項內');
  if (note.length > LIMITS.note) throw new ValidationError(`備註最多 ${LIMITS.note} 個字`);
  if (!Object.hasOwn(STATUS, status)) throw new ValidationError('狀態只能是想去或去過');
  if (visitedOn && !isDate(visitedOn)) throw new ValidationError('日期格式不對');

  return {
    station,
    name,
    category,
    note,
    rating: toInt(input.rating, 5, '評分'),
    price: toInt(input.price, 4, '價位'),
    status,
    visitedOn: status === 'visited' ? visitedOn : '',
  };
}

// 舊資料沒有新欄位時補上預設值
export function withDefaults(row) {
  return { category: '', note: '', rating: 0, price: 0, status: 'visited', visitedOn: '', ...row };
}
