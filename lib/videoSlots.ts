/**
 * Бюджет одновременно играющих видео.
 *
 * Зачем: на главной и в полках почти каждый второй пост — mp4 на 0.5–2.7 МБ.
 * Раньше каждая карточка была `<video autoPlay preload="auto">`, и браузер
 * пытался тянуть и декодировать десятки роликов сразу — отсюда лаги даже на
 * мощном телефоне (у мобильных декодеров жёсткий лимит параллельных потоков,
 * дальше начинается софтверный декод и просадка кадров).
 *
 * Теперь право играть выдаётся по слотам: в один момент играют не больше
 * MAX_ACTIVE роликов, остальные видимые стоят на первом кадре — визуально
 * это то же самое превью, но без нагрузки.
 *
 * Приоритет у самых свежих запросов (LIFO): карточка, только что попавшая в
 * кадр, получает слот и отбирает его у самой давней — так «живым» всегда
 * оказывается то, на что пользователь смотрит прямо сейчас.
 */

type Listener = (active: boolean) => void;

/** Три потока — компромисс: рябь в полке видна, декодер не перегружен. */
const MAX_ACTIVE = 3;

const claims: Listener[] = [];

function rebalance(): void {
  const firstActive = Math.max(0, claims.length - MAX_ACTIVE);
  for (let i = 0; i < claims.length; i++) {
    claims[i](i >= firstActive);
  }
}

/**
 * Запросить право на воспроизведение. Колбэк вызывается с true/false при
 * каждом перераспределении слотов. Возвращает функцию освобождения.
 */
export function claimPlayback(onChange: Listener): () => void {
  claims.push(onChange);
  rebalance();

  let released = false;
  return () => {
    if (released) return;
    released = true;
    const i = claims.indexOf(onChange);
    if (i !== -1) claims.splice(i, 1);
    onChange(false);
    rebalance();
  };
}

export { MAX_ACTIVE as MAX_CONCURRENT_VIDEOS };
