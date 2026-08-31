'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Сообщает, находится ли элемент в зоне видимости.
 *
 * Нужен, чтобы полки и лента подгружали и проигрывали ТОЛЬКО то, что реально
 * видно: иначе десятки видео и картинок грузятся сразу и главная лагает.
 *
 * `amount` — порог «достаточно видно», `rootMargin` — запас, на котором
 * элемент считается видимым заранее (медиа успевает появиться до того, как
 * пользователь до него доскроллит).
 */
export function useInView<T extends HTMLElement = HTMLDivElement>(
  amount = 0.6,
  rootMargin = '0px'
): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      ([entry]) => setInView(entry.isIntersecting),
      { threshold: amount, rootMargin }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [amount, rootMargin]);

  return [ref, inView];
}
