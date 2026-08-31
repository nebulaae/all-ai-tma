'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useMemo, useRef } from 'react';
import { useTranslations } from 'next-intl';
import {
  ArrowUpRight,
  Heart,
  Loader2,
  Plus,
  RotateCw,
  Sparkles,
  Zap,
} from 'lucide-react';
import { useUser } from '@/hooks/useUser';
import { useBalance } from '@/hooks/useBalance';
import { useAIModels } from '@/hooks/useModels';
import { usePaymentLink } from '@/hooks/useApiExtras';
import { useInfinitePosts, useLikePost, useShelfPosts } from '@/hooks/usePosts';
import type { Post } from '@/hooks/usePosts';
import { buildPostGroups } from '@/lib/postGroups';
import { PromoBanners } from '@/components/home/PromoBanners';
import { TrendRail } from '@/components/home/TrendRail';
import { CreateCategories } from '@/components/home/CreateCategories';
import { PostMedia } from '@/components/shared/PostMedia';
import { feedSeed } from '@/lib/feedShuffle';
import { resolvePostMedia } from '@/lib/media';
import { cn } from '@/lib/utils';
import { useHaptic } from '@/hooks/useHaptic';

// Категории «что создаём» переехали в components/home/CreateCategories.tsx.
// Здесь остался только список ключей — по нему считаем модели в разделе.
const CREATE_CATS = ['text', 'image', 'video', 'music'] as const;

/**
 * Баланс в шапке.
 *
 * Пока баланс неизвестен — «···», а не «0»: раньше упавший или ещё не
 * пришедший запрос выглядел как обнулённый счёт, и это была одна из самых
 * частых жалоб. Если запрос упал совсем — чип превращается в кнопку повтора.
 */
function BalanceChip() {
  const t = useTranslations('Home');
  const router = useRouter();
  const haptic = useHaptic();
  const { tokens, known, isError, isFetching, refetch } = useBalance();

  const base =
    'flex items-center gap-2 rounded-full border px-4 py-2 text-[13px] font-bold backdrop-blur-2xl transition active:scale-95';

  if (isError && !known) {
    return (
      <button
        onClick={() => refetch()}
        aria-label={t('balanceUnknown')}
        className={cn(base, 'border-white/10 bg-white/[0.05] text-white/50')}
      >
        <RotateCw className={cn('size-3.5', isFetching && 'animate-spin')} />
        <span>···</span>
      </button>
    );
  }

  return (
    <button
      onClick={() => {
        haptic.light();
        router.push('/pay');
      }}
      className={cn(
        base,
        'border-cyan-400/20 bg-cyan-400/8 text-cyan-200 shadow-[inset_0_1px_0_rgba(255,255,255,0.15),0_8px_28px_rgba(34,211,238,0.10)]'
      )}
    >
      <span className="tabular-nums">{known ? tokens : '···'}</span>
      <span>{t('topUp')}</span>
    </button>
  );
}

function LikeButton({
  postId,
  botId,
  userId,
  liked,
  likes,
}: {
  postId: number;
  botId: number;
  userId: number;
  liked?: boolean;
  likes: number;
}) {
  const { mutate: likePost, isPending } = useLikePost();

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isPending) return;
    likePost({ post_id: postId, bot_id: botId, user_id: userId });
  };

  return (
    <button
      onClick={handleClick}
      className={`
        flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border transition-all duration-200 active:scale-90
        ${liked
          ? 'bg-red-500/20 border-red-500/40 text-red-400'
          : 'bg-black/60 border-white/10 text-white/50 hover:text-white/80 hover:bg-black/60'
        }
      `}
    >
      <Heart
        size={13}
        className={`transition-all duration-200 ${liked ? 'fill-red-400 text-red-400' : ''}`}
      />
      {likes > 0 && (
        <span className="text-[11px] font-bold leading-none">{likes}</span>
      )}
    </button>
  );
}

export const Home = () => {
  const t = useTranslations('Home');
  const router = useRouter();
  const haptic = useHaptic();
  const { data: userData } = useUser();
  const { data: paymentUrl } = usePaymentLink();
  const { data, isLoading, fetchNextPage, hasNextPage, isFetchingNextPage } =
    useInfinitePosts({ limit: 12 });
  // useMemo обязателен: flatMap отдаёт новый массив на каждый рендер, и без
  // мемоизации полки и фоны категорий пересобирались бы на каждом проходе.
  const posts = useMemo(
    () => data?.pages.flatMap((page) => page.items) ?? [],
    [data]
  );

  // Медиа из трендов для анимированных фонов карточек-категорий: никаких
  // дополнительных запросов, только те превью, что уже пришли с лентой.
  const { photoUrls, videoUrl } = useMemo(() => {
    const media = posts.map((p) => resolvePostMedia(p));
    return {
      photoUrls: media
        .filter((m) => m.url && !m.isVideo)
        .map((m) => m.url as string)
        .slice(0, 5),
      videoUrl: media.find((m) => m.url && m.isVideo)?.url ?? undefined,
    };
  }, [posts]);

  const userId = userData?.user?.user_id ?? 0;
  const observer = useRef<IntersectionObserver | null>(null);

  // Отдельная выборка под полки: из 12 постов одной страницы ленты осмысленных
  // групп не собрать, а грузить ради этого всю ленту нельзя. Хук берёт два
  // случайных окна выдачи — за счёт этого полки и их состав меняются от захода
  // к заходу (см. useShelfPosts).
  //
  // skipUserId внутри обязателен — ровно как в ленте. Без него перехватчик
  // подставляет в /api/posts текущий user_id, и авторизованному пользователю
  // возвращаются только его собственные посты: у большинства их нет, выборка
  // приходит пустой, и полки просто не отрисовываются (в браузере без входа
  // при этом всё работало — оттого баг и не был виден сразу).
  const { data: sample } = useShelfPosts(60);

  const groups = useMemo(() => {
    const source = (sample?.items as Post[]) || [];
    // Если выборка ещё не пришла или упала — строим полки из того, что уже
    // загружено лентой. Лучше меньше полок, чем пустая главная.
    const input = source.length ? source : posts;
    return buildPostGroups(
      input,
      {
        popular: t('groupPopular'),
        video: t('groupVideo'),
        photo: t('groupPhoto'),
      },
      // Сид запуска: состав и порядок полок разные при каждом заходе, но
      // стабильные внутри сеанса — иначе полки перетасовывались бы на каждом
      // возврате с экрана тренда.
      feedSeed()
    );
  }, [sample, posts, t]);

  // Число моделей в каждой категории — показываем на плитке, чтобы состав
  // раздела был понятен до перехода. Ключ категории на главной («music»)
  // не совпадает с категорией моделей на бекенде («audio»).
  const { data: allModels } = useAIModels();
  const modelCounts = useMemo(() => {
    const models = allModels || [];
    const counts: Record<string, number> = {};
    for (const key of CREATE_CATS) {
      const modelCat = key === 'music' ? 'audio' : key;
      counts[key] = models.filter(
        (m) => m.mainCategory === modelCat || m.categories?.includes(modelCat)
      ).length;
    }
    return counts;
  }, [allModels]);

  const lastPostRef = useCallback(
    (node: HTMLDivElement | null) => {
      if (observer.current) observer.current.disconnect();
      observer.current = new IntersectionObserver(
        (entries) => {
          if (entries[0].isIntersecting && hasNextPage && !isFetchingNextPage) {
            fetchNextPage();
          }
        },
        { rootMargin: '360px' }
      );
      if (node) observer.current.observe(node);
    },
    [fetchNextPage, hasNextPage, isFetchingNextPage]
  );

  return (
    <div className="min-h-svh overflow-x-hidden text-white pb-[calc(92px+max(16px,var(--sa-bottom)))]">
      {/* Aurora background — статичные блюр-орбы.
          Раньше анимировались (transform/scale) бесконечно: перерисовка
          гигантских размытых поверхностей каждый кадр давала жёсткий лаг на
          мобильных. Статичные орбы рисуются один раз и просто композитятся. */}
      <div className="fixed inset-0 -z-10 overflow-hidden">
        <div className="absolute -top-40 -left-20 w-[600px] h-[600px] rounded-full bg-cyan-500/4 blur-[120px]" />
        <div className="absolute top-20 right-0 w-[500px] h-[500px] rounded-full bg-emerald-500/6 blur-[120px]" />
        <div className="absolute bottom-0 left-1/3 w-[400px] h-[400px] rounded-full bg-sky-500/6 blur-[100px]" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_20%_0%,rgba(34,211,238,0.12),transparent_55%)]" />
        <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(5,7,11,0.2),#05070b_70%)]" />
      </div>

      {/* Header */}
      <header className="sticky top-0 z-40 px-5 pb-3.5 pt-[calc(0.875rem+var(--sa-top))]">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
          <button
            onClick={() => router.push('/')}
            className="flex items-center gap-3 rounded-2xl text-left transition active:scale-95"
          >
            <div>
              <p className="text-[18px] font-black tracking-tight font-mono">Sibneuro</p>
            </div>
          </button>
          <div className="flex  gap-2">
            <button
              onClick={() =>
                router.push('https://t.me/cubixvpnbot?start=HYDylP')
              }
              className="flex items-center gap-2 rounded-full border border-cyan-400/20 bg-cyan-400/8 px-4 py-2 text-[13px] font-bold text-cyan-200 shadow-[inset_0_1px_0_rgba(255,255,255,0.15),0_8px_28px_rgba(34,211,238,0.10)] backdrop-blur-2xl transition active:scale-95"
            >
              <Zap className="size-4" />
              Vpn
            </button>

            <BalanceChip />
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-col gap-10 px-5 pt-7">
        {/* Hero + Category cards */}
        {/* 75/25 вместо прежних почти равных долей: при 50/50 герой-карточке
            не хватало ширины и заголовок ломался по одному слову в строке.
            minmax(160px,…) не даёт колонке категорий схлопнуться. */}
        <section className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(160px,1fr)] lg:items-start">
          {/* Hero card.
              min-w-0 обязателен: внутри лежит промо-скроллер, а у grid-детей
              min-width по умолчанию auto — без этого широкий трек растягивает
              колонку и весь экран уезжает вправо. */}
          <div className="min-h-full min-w-0 overflow-hidden rounded-[32px] border border-white/[0.10] bg-white/[0.06] p-5 sm:p-8">
            <div className="mb-4 inline-flex sm:mb-7 items-center gap-2 rounded-full border border-cyan-400/20 bg-cyan-400/8 px-3 py-1.5 text-[12px] font-bold text-cyan-200 backdrop-blur-xl">
              <span className="size-1.5 rounded-full bg-cyan-300 shadow-[0_0_10px_rgba(34,211,238,0.9)]" />
              {t('heroKicker')}
            </div>
            {/* Кегль тянется от ширины экрана: фиксированные 42px на узких
                телефонах вылезали за карточку. */}
            <h1 className="max-w-[560px] text-[clamp(28px,7.5vw,58px)] font-black leading-[0.96] tracking-tight">
              {t('heroTitle')}{' '}
              <span className="bg-gradient-to-r from-cyan-200 via-sky-300 to-emerald-300 bg-clip-text text-transparent">
                {t('heroAccent')}
              </span>
            </h1>
            <p className="mt-3.5 max-w-[480px] text-[14.5px] leading-6 text-white/50 sm:mt-5 sm:text-[16px] sm:leading-7">
              {t('heroSubtitle')}
            </p>
            <div className="mt-5 flex flex-wrap justify-self-end gap-3 sm:mt-8">
              <button
                onClick={() => {
                  haptic.light();
                  router.push('/generate');
                }}
                className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-3 text-[14px] font-black text-black transition active:scale-95"
              >
                {t('startCreate')}
                <ArrowUpRight className="size-4" />
              </button>
              <button
                onClick={() => router.push('/trends')}
                className="inline-flex items-center gap-2 rounded-full border border-white/[0.12] bg-white/[0.07] px-5 py-3 text-[14px] font-bold text-white/65 backdrop-blur-2xl transition active:scale-95"
              >
                {t('watchTrends')}
              </button>
            </div>

            {/* Промо-скроллер прямо в герое: веб-версия, партнёрка, лента,
                пополнение. Раньше об этих возможностях нельзя было узнать,
                не полазив по меню. */}
            <div className="mt-6 sm:mt-8">
              <PromoBanners />
            </div>
          </div>

          {/* Category 2×2 grid */}
          <CreateCategories
            photos={photoUrls}
            videoUrl={videoUrl}
            modelCounts={modelCounts}
          />
        </section>

        {/* ── С чего начать ────────────────────────────────────────────────
            Ответ на «зашёл, а что делать»: два явных маршрута вместо одного
            общего «начать создание». «По шаблону» ведёт в тренды, где нужно
            лишь подставить своё фото — это самый короткий путь до первого
            результата, и именно его не хватало новым пользователям. */}
        <section className="flex flex-col gap-3">
          <h2 className="px-1 text-[13px] font-black uppercase tracking-widest text-white/30">
            {t('startTitle')}
          </h2>

          <div className="grid gap-3 sm:grid-cols-2">
            <button
              onClick={() => {
                haptic.light();
                router.push('/trends');
              }}
              className="flex items-center gap-4 rounded-[26px] border border-cyan-400/25 bg-cyan-400/[0.08] p-4 text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.14)] backdrop-blur-2xl transition active:scale-[0.98] hover:border-cyan-400/40"
            >
              <div className="grid size-11 shrink-0 place-items-center rounded-2xl bg-cyan-400/15 border border-cyan-400/25">
                <Sparkles className="size-5 text-cyan-200" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[16px] font-black tracking-tight">
                  {t('startTemplate')}
                </p>
                <p className="truncate text-[12.5px] font-medium text-white/45">
                  {t('startTemplateHint')}
                </p>
              </div>
              <ArrowUpRight className="size-4 shrink-0 text-cyan-200" />
            </button>

            <button
              onClick={() => {
                haptic.light();
                router.push('/generate');
              }}
              className="flex items-center gap-4 rounded-[26px] border border-white/[0.10] bg-white/[0.055] p-4 text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-2xl transition active:scale-[0.98] hover:border-white/20"
            >
              <div className="grid size-11 shrink-0 place-items-center rounded-2xl border border-white/[0.12] bg-white/[0.06]">
                <Plus className="size-5 text-white/70" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[16px] font-black tracking-tight">
                  {t('startScratch')}
                </p>
                <p className="truncate text-[12.5px] font-medium text-white/45">
                  {t('startScratchHint')}
                </p>
              </div>
              <ArrowUpRight className="size-4 shrink-0 text-white/25" />
            </button>
          </div>
        </section>

        {/* Раньше здесь была декоративная бегущая строка с теми же четырьмя
            подписями, что уже стоят на карточках категорий выше. Полосы она
            занимала как полноценная секция и отодвигала первую полку
            контента ниже экрана — убрали. */}

        {/* ── Полки по темам ───────────────────────────────────────────────
            Раньше здесь сразу шёл сплошной грид из полутора тысяч постов, в
            котором видео, фото-шаблоны и разные нейросети лежали вперемешку.
            Теперь контент разложен по полкам — видно, что вообще есть, и в
            каждую можно провалиться целиком. Общая лента осталась ниже. */}
        {groups.length > 0 && (
          <section className="flex flex-col gap-8">
            <h2 className="px-1 text-[13px] font-black uppercase tracking-widest text-white/30">
              {t('trending')}
            </h2>
            {groups.map((group) => (
              <TrendRail
                key={group.id}
                groupId={group.id}
                title={group.title}
                posts={group.posts}
                allLabel={t('all')}
                fallbackTitle={t('trend')}
              />
            ))}
          </section>
        )}

        {/* Лента — общий бесконечный грид, после всех полок */}
        <section className="pb-32">
          <div className="flex items-center justify-between mb-6 px-2">
            <h2 className="text-[24px] font-black text-cyan-400 tracking-tight">
              {t('feedTitle')}
            </h2>
            <button
              onClick={() => router.push('/trends')}
              className="text-[14px] font-medium text-white/40 hover:text-white transition-colors"
            >
              {t('all')} →
            </button>
          </div>

          <div className="grid grid-cols-2 gap-4">
            {isLoading
              ? Array.from({ length: 6 }).map((_, i) => (
                <div
                  key={i}
                  className="aspect-3/4 rounded-3xl animate-pulse bg-white/5 border border-white/10"
                />
              ))
              : posts.map((post, index) => {
                const { url: mediaUrl, isVideo } = resolvePostMedia(post);
                const trendName =
                  post.name || post.inputs?.text || t('trend');
                const isLast = index === posts.length - 1;

                return (
                  <div key={post.id} ref={isLast ? lastPostRef : null}>
                    <div
                      onClick={() => {
                        sessionStorage.setItem(
                          `trend_post_${post.id}`,
                          JSON.stringify(post)
                        );
                        router.push(`/trend/${post.id}`);
                      }}
                      className="group relative aspect-3/4 rounded-3xl overflow-hidden bg-zinc-900 border border-white/10 transition-all duration-500 hover:scale-[1.02] active:scale-[0.98] hover:border-white/20 hover:shadow-[0_20px_50px_rgba(0,0,0,0.5)] w-full cursor-pointer"
                    >
                      {/* Media.
                          active={true} на каждой карточке значило, что все
                          видимые (и уже прокрученные) ролики играют разом —
                          десятки mp4 по 0.5–2.7 МБ. PostMedia монтирует медиа
                          по подходу к экрану и отдаёт право играть только трём
                          роликам одновременно. */}
                      <PostMedia
                        url={mediaUrl}
                        isVideo={isVideo}
                        className="absolute inset-0"
                        mediaClassName="transition-transform duration-700 group-hover:scale-110"
                        // Первые четыре карточки — первый экран: грузим сразу,
                        // не дожидаясь пересечения.
                        eager={index < 4}
                        ctx={{ surface: 'home-grid', postId: post.id }}
                      />

                      {/* Gradient overlay */}
                      <div className="absolute inset-0 bg-linear-to-t from-neutral-950/90 via-neutral-950/20 to-transparent opacity-80 group-hover:opacity-100 transition-opacity" />

                      {/* Tag + Like — top right */}
                      <div
                        className="absolute top-3 right-3 flex flex-col items-end gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <LikeButton
                          postId={post.id}
                          botId={post.bot_id}
                          userId={userId}
                          liked={post.liked}
                          likes={post.likes}
                        />
                      </div>

                      {/* Bottom info */}
                      <div className="absolute inset-x-0 bottom-0 p-4 transform transition-transform duration-500">
                        <div className="flex flex-col items-start justify-between gap-2">
                          <span
                            key={post.tag}
                            className="bg-black/65 border border-white/15 px-2 py-0.5 rounded-full text-[9px] font-black text-white/95 shadow-md uppercase tracking-wider"
                          >
                            {post.tag}
                          </span>
                          <h3 className="text-base text-start font-black text-white line-clamp-2 leading-tight group-hover:text-[#007AFF] transition-colors">
                            {trendName}
                          </h3>
                        </div>
                      </div>

                      {/* Cost badge — top right */}
                      {/* <div className="absolute top-4 right-4">
                      <div className="backdrop-blur-xl border border-white/10 px-3 py-1 rounded-full text-[12px] font-bold text-white shadow-lg">
                        ◈ {post.cost || 15}
                      </div>
                    </div> */}

                    </div>
                  </div>
                );
              })}
          </div>

          {isFetchingNextPage && (
            <div className="flex justify-center py-10">
              <Loader2 className="size-7 animate-spin text-white/40" />
            </div>
          )}

          {!isLoading && posts.length === 0 && (
            <div className="flex flex-col items-center justify-center py-20 text-center opacity-40 px-10">
              <div className="w-16 h-16 rounded-3xl border-2 border-dashed border-white/20 flex items-center justify-center mb-4">
                <span className="text-2xl">⚡️</span>
              </div>
              <p className="text-[14px] font-medium">
                {t('noTrends') || 'No trends yet'}
              </p>
            </div>
          )}
        </section>
      </main>

      <style>{`
        @keyframes marquee {
          from { transform: translateX(0); }
          to { transform: translateX(-33.333%); }
        }
        @keyframes soundwave {
          0%, 100% { transform: scaleY(0.3); }
          50% { transform: scaleY(1); }
        }
        @media (prefers-reduced-motion: reduce) {
          .animate-\[marquee_30s_linear_infinite\],
          [class*='animate-[marquee'] { animation: none !important; }
        }
      `}</style>
    </div>
  );
};

export default Home;
