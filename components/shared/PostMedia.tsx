'use client';

import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';
import { useInView } from '@/hooks/useInView';
import { claimPlayback } from '@/lib/videoSlots';
import { SmartImage } from '@/components/shared/SmartImage';
import { SmartVideo } from '@/components/shared/SmartVideo';

/**
 * Превью поста в полке или в гриде ленты.
 *
 * Раньше карточка монтировала медиа сразу: главная с десятью полками
 * запрашивала больше сотни файлов, из которых почти половина — mp4 по 0.5–2.7 МБ
 * с `autoPlay preload="auto"`. Телефон захлёбывался на декоде, скролл лагал.
 *
 * Здесь две ступени экономии:
 *  1. Медиа вообще не монтируется, пока карточка не подошла к экрану
 *     (`rootMargin` даёт запас, чтобы к моменту появления кадр уже был).
 *     Один раз показанное остаётся смонтированным — иначе при скролле
 *     туда-обратно всё перезагружалось бы.
 *  2. Видео играет только пока карточка видна И получила слот из общего
 *     бюджета (lib/videoSlots.ts). Остальные видимые ролики стоят на первом
 *     кадре: визуально то же превью, нагрузки нет.
 *
 * Качество не понижается — отдаётся тот же файл, что и раньше.
 */
export function PostMedia({
  url,
  isVideo,
  className,
  mediaClassName,
  eager = false,
  playback = 'auto',
  ctx,
}: {
  url?: string | null;
  isVideo?: boolean;
  /** Классы обёртки — позиционирование и радиус задаёт карточка. */
  className?: string;
  /** Дополнительные классы самого <img>/<video>. */
  mediaClassName?: string;
  /** Первые карточки первого экрана: грузим не дожидаясь пересечения. */
  eager?: boolean;
  /**
   * 'off' — показать первый кадр и не проигрывать. Нужно в плотных гридах,
   * где двигаться должно ничего: ролик тогда тянет только метаданные, а не
   * весь файл целиком.
   */
  playback?: 'auto' | 'off';
  ctx?: Record<string, unknown>;
}) {
  // Порог 0 — карточке достаточно задеть расширенную область: полки
  // прокручиваются горизонтально, и половина видимой карточки это норма.
  const [ref, inView] = useInView<HTMLDivElement>(0, '250px');

  // Один раз показанное остаётся смонтированным: иначе при скролле
  // туда-обратно медиа перезагружалось бы. Защёлка вычисляется прямо в
  // рендере — эффект здесь был бы лишним проходом.
  const [mounted, setMounted] = useState(eager);
  if (inView && !mounted) setMounted(true);

  // Слот на воспроизведение — внешняя подписка: снятие слота (в cleanup)
  // само сообщит false, отдельный сброс состояния не нужен.
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (playback === 'off' || !isVideo || !mounted || !inView) return;
    return claimPlayback(setPlaying);
  }, [playback, isVideo, mounted, inView]);

  return (
    <div ref={ref} className={cn('relative overflow-hidden bg-zinc-900', className)}>
      {!url ? (
        <div className="absolute inset-0 flex items-center justify-center bg-white/5 text-[28px]">
          ✨
        </div>
      ) : !mounted ? (
        // Скелетон ровно того же размера — при подстановке медиа вёрстка
        // не дёргается (высота задана aspect-ratio карточки).
        <div className="absolute inset-0 animate-pulse bg-white/[0.04]" />
      ) : isVideo ? (
        <SmartVideo
          src={url}
          active={playing}
          autoPlay={playback !== 'off'}
          className="absolute inset-0 h-full w-full"
          videoClassName={mediaClassName}
          ctx={ctx}
        />
      ) : (
        <SmartImage
          src={url}
          loading={eager ? 'eager' : 'lazy'}
          className="absolute inset-0 h-full w-full"
          imgClassName={mediaClassName}
          ctx={ctx}
        />
      )}
    </div>
  );
}

export default PostMedia;
