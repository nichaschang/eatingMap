import { STATION_NAMES } from '../../public/js/stations.js';

export const CATEGORIES = ['麵食', '飯類', '小吃', '甜點', '飲料', '咖啡', '早午餐', '異國', '火鍋', '其他'];
export const LIMITS = { name: 40, note: 200 };

export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
  }
}

const clean = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

export function assertStation(station) {
  if (typeof station !== 'string' || !STATION_NAMES.has(station)) {
    throw new ValidationError('找不到這個車站');
  }
  return station;
}

export function parseStore(body) {
  if (!body || typeof body !== 'object') throw new ValidationError('資料格式錯誤');
  const station = assertStation(body.station);
  const name = clean(body.name);
  const category = clean(body.category);
  const note = clean(body.note);
  if (!name) throw new ValidationError('請輸入店名');
  if (name.length > LIMITS.name) throw new ValidationError(`店名最多 ${LIMITS.name} 個字`);
  if (category && !CATEGORIES.includes(category)) throw new ValidationError('類型不在選項內');
  if (note.length > LIMITS.note) throw new ValidationError(`備註最多 ${LIMITS.note} 個字`);
  return { station, name, nameKey: name.toLowerCase(), category, note };
}
