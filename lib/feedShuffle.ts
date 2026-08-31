/**
 * Рандомизация выдачи главной и ленты.
 *
 * Зачем: бекенд отдаёт посты стабильно отсортированными и всегда с первой
 * страницы, поэтому при каждом заходе пользователь видел ровно те же полки с
 * тем же содержимым. Раздел выглядел мёртвым, пока модераторы не добавят
 * новый контент, и листать его переставали.
 *
 * Решение — не Math.random по месту вызова, а один сид на запуск приложения:
 *  - один сид → один и тот же порядок в пределах сеанса, поэтому полки и лента
 *    не «прыгают» при ре-рендере, переходе в пост и возврате назад;
 *  - новый заход (новая загрузка мини-аппа) → новый сид → другая подборка.
 */

/** Mulberry32 — компактный детерминированный PRNG (быстрее и ровнее, чем `x*9301%…`). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let cachedSeed: number | null = null;

/**
 * Сид на один запуск приложения.
 *
 * Ленивый, а не константа модуля: на сервере значение никогда не считается,
 * поэтому SSR-разметка не расходится с клиентской (данные ленты всё равно
 * приходят только на клиенте).
 */
export function feedSeed(): number {
  if (cachedSeed === null) {
    cachedSeed = ((Math.random() * 0xffffffff) >>> 0) || 1;
  }
  return cachedSeed;
}

/**
 * Производный сид: «Популярное», «Видео» и порядок полок должны
 * перемешиваться независимо, иначе разные секции получают одинаковую
 * перестановку и новизны почти не видно.
 */
export function derivedSeed(seed: number, salt: string): number {
  let h = (seed >>> 0) ^ 0x811c9dc5;
  for (let i = 0; i < salt.length; i++) {
    h = Math.imul(h ^ salt.charCodeAt(i), 0x01000193) >>> 0;
  }
  return h || 1;
}

/** Перемешивание Фишера–Йетса с заданным сидом. Исходный массив не меняется. */
export function seededShuffle<T>(items: readonly T[], seed: number): T[] {
  const out = items.slice();
  const rand = mulberry32(seed);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

/**
 * Берём случайные `count` элементов, но только из первых `poolSize` —
 * так в полку попадает разное, но всё ещё из релевантной части выборки
 * (например из топа по лайкам, а не из хвоста).
 */
export function seededSample<T>(
  items: readonly T[],
  count: number,
  seed: number,
  poolSize = count * 2
): T[] {
  if (items.length <= count) return items.slice();
  return seededShuffle(items.slice(0, Math.max(poolSize, count)), seed).slice(
    0,
    count
  );
}
