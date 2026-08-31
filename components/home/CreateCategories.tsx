'use client';

import { useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { ImageIcon, Music, PenLine, Video } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useHaptic } from '@/hooks/useHaptic';
import { cn } from '@/lib/utils';
import { PostMedia } from '@/components/shared/PostMedia';

/**
 * Карточки категорий: вход в генерацию по типу результата.
 *
 * Фоны собраны из реального контента сервиса — так карточка сама показывает,
 * что за ней есть. Раньше они жили прямо в Home.tsx, а фон видео-карточки
 * монтировался безусловно: ролик на 0.5–2.7 МБ качался наравне с полками.
 * Теперь видео идёт через PostMedia и делит общий бюджет одновременно
 * играющих роликов, а полосы превью и звуковая дорожка анимируют только
 * transform — это композиторные свойства, без пересчёта раскладки.
 */

type CategoryKey = 'text' | 'image' | 'video' | 'music';

const CATEGORIES: Array<{
  key: CategoryKey;
  href: string;
  icon: LucideIcon;
  gradient: string;
  glow: string;
}> = [
  {
    key: 'text',
    href: '/generate?cat=text',
    icon: PenLine,
    gradient: 'from-sky-400/30 via-cyan-300/15 to-transparent',
    glow: 'rgba(34,211,238,0.18)',
  },
  {
    key: 'image',
    href: '/generate?cat=image',
    icon: ImageIcon,
    gradient: 'from-emerald-400/25 via-cyan-300/12 to-transparent',
    glow: 'rgba(52,211,153,0.18)',
  },
  {
    key: 'video',
    href: '/generate?cat=video',
    icon: Video,
    gradient: 'from-violet-400/25 via-sky-400/12 to-transparent',
    glow: 'rgba(139,92,246,0.18)',
  },
  {
    key: 'music',
    href: '/generate?cat=audio',
    icon: Music,
    gradient: 'from-rose-400/22 via-pink-300/10 to-transparent',
    glow: 'rgba(251,113,133,0.18)',
  },
];

/** Пять уникальных превью на полосу: меньше файлов — меньше декодов. */
const STRIP_SIZE = 5;

function ThumbMarquee({ photos }: { photos: string[] }) {
  // ×3 копии нужны, чтобы сдвиг на треть замкнул цикл бесшовно.
  const strip = useMemo(() => {
    const base = photos.slice(0, STRIP_SIZE);
    return base.length ? [...base, ...base, ...base] : [];
  }, [photos]);

  if (!strip.length) return null;

  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col justify-center gap-1.5 opacity-50">
      {[
        'animate-[marquee_26s_linear_infinite]',
        'animate-[marquee_34s_linear_infinite_reverse]',
      ].map((anim, row) => (
        <div key={row} className={cn('flex w-max gap-1.5', anim)}>
          {strip.map((src, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={`${row}-${i}`}
              src={src}
              alt=""
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="size-14 rounded-xl object-cover"
            />
          ))}
        </div>
      ))}
    </div>
  );
}

function SoundWaves() {
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-[3px] opacity-40">
      {Array.from({ length: 26 }).map((_, i) => (
        <span
          key={i}
          className="h-8 w-1 origin-center rounded-full bg-gradient-to-t from-rose-400 to-pink-200 animate-[soundwave_1.1s_ease-in-out_infinite]"
          style={{ animationDelay: `${(i % 9) * 0.11}s` }}
        />
      ))}
    </div>
  );
}

function WordMarquee({ words }: { words: string[] }) {
  const strip = [...words, ...words, ...words];
  const rows = [
    'animate-[marquee_24s_linear_infinite]',
    'animate-[marquee_32s_linear_infinite_reverse]',
    'animate-[marquee_28s_linear_infinite]',
  ];

  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col justify-center gap-2 opacity-[0.16]">
      {rows.map((anim, row) => (
        <div
          key={row}
          className={cn('flex w-max gap-4 whitespace-nowrap', anim)}
        >
          {strip.map((word, i) => (
            <span
              key={`${row}-${i}`}
              className="text-[15px] font-black uppercase tracking-tight text-white"
            >
              {word}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

export function CreateCategories({
  photos,
  videoUrl,
  modelCounts,
}: {
  /** Превью из ленты — фон фото-карточки. */
  photos: string[];
  /** Ролик из ленты — фон видео-карточки. */
  videoUrl?: string;
  modelCounts: Record<string, number>;
}) {
  const t = useTranslations('Home');
  const router = useRouter();
  const haptic = useHaptic();

  const words = [
    t('marqueeText'),
    t('marqueeImage'),
    t('marqueeVideo'),
    t('marqueeMusic'),
  ];

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-1">
      {CATEGORIES.map((cat) => {
        const Icon = cat.icon;
        const count = modelCounts[cat.key] ?? 0;

        return (
          <button
            key={cat.key}
            onClick={() => {
              haptic.selection();
              router.push(cat.href);
            }}
            className={cn(
              'group relative min-h-[172px] overflow-hidden rounded-[26px] border border-white/[0.10] bg-white/[0.06] p-4 text-left',
              'shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]',
              'transition-all duration-300 active:scale-[0.97]',
              'hover:border-white/20'
            )}
          >
            {/* Живой фон из реального контента сервиса */}
            {cat.key === 'image' && <ThumbMarquee photos={photos} />}
            {cat.key === 'video' &&
              (videoUrl ? (
                <PostMedia
                  url={videoUrl}
                  isVideo
                  className="absolute inset-0 opacity-45"
                  ctx={{ surface: 'home-category' }}
                />
              ) : (
                <ThumbMarquee photos={photos} />
              ))}
            {cat.key === 'music' && <SoundWaves />}
            {cat.key === 'text' && <WordMarquee words={words} />}

            {/* Акцент категории */}
            <div
              className={cn('absolute inset-0 bg-gradient-to-br', cat.gradient)}
            />
            {/* Читаемость подписей поверх любого фона */}
            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent" />
            <div
              className="absolute -left-6 -top-6 h-28 w-28 rounded-full opacity-60 blur-2xl transition-opacity duration-500 group-hover:opacity-90"
              style={{ background: cat.glow }}
            />

            <div className="relative z-10 flex h-full min-h-[140px] flex-col justify-between">
              <div className="flex items-start justify-between gap-2">
                <div className="grid size-12 place-items-center rounded-2xl border border-white/[0.12] bg-black/40">
                  <Icon className="size-5 text-white" />
                </div>
                {/* Сколько моделей внутри — видно до перехода в раздел.
                    Пока не загрузилось — чипа нет вовсе: «0» читается как
                    «раздел пустой». */}
                {count > 0 && (
                  <span className="rounded-full border border-white/[0.12] bg-black/45 px-2 py-0.5 text-[11px] font-black text-white/60">
                    {count}
                  </span>
                )}
              </div>
              <div>
                <p className="text-[17px] font-black tracking-tight">
                  {t(`cat.${cat.key}.title`)}
                </p>
                <p className="mt-1 line-clamp-2 min-h-[2.6em] text-[12px] leading-snug text-white/55">
                  {t(`cat.${cat.key}.subtitle`)}
                </p>
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}

export default CreateCategories;
