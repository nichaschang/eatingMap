// 在 CSS 載入前套用使用者選的深淺色，避免閃一下。
try {
  const t = localStorage.getItem('eatingmap.theme');
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
} catch { /* localStorage 不可用就跟隨系統 */ }
