// 驗證規則放在前後端共用的 public/js/schema.js；這裡只補上伺服器才需要的 nameKey。
import { parseStore as parseShared } from '../../public/js/schema.js';

export { assertStation, ValidationError } from '../../public/js/schema.js';

export function parseStore(body) {
  const store = parseShared(body);
  return { ...store, nameKey: store.name.toLowerCase() };
}
