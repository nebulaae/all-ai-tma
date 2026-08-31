import type { Post } from '@/hooks/usePosts';
import { derivedSeed, seededSample, seededShuffle } from '@/lib/feedShuffle';

/**
 * Разбор ленты трендов на тематические полки.
 *
 * Зачем: главная показывала один сплошной грид «Тренды» — 1500+ постов подряд,
 * в котором видео, фото-шаблоны и разные нейросети свалены вместе. Понять, что
 * вообще есть в сервисе, по такому гриду невозможно, и пользователь уходит.
 * Полки («Видео», «Nano Banana», «Селфи»…) отвечают на вопрос «что тут есть»
 * за один экран, а общая лента остаётся ниже — для тех, кто хочет листать всё.
 *
 * Группы вычисляются из данных, а не из захардкоженного списка: бекенд не
 * отдаёт категорий, но у поста есть модель, название-тема и состав медиа.
 *
 * Состав и порядок полок рандомизируются по сиду запуска (lib/feedShuffle.ts):
 * бекенд отдаёт посты в стабильном порядке, поэтому раньше при каждом заходе
 * были ровно те же полки с теми же двенадцатью карточками — раздел выглядел
 * мёртвым до появления нового контента. Сид один на сеанс, так что внутри
 * захода ничего не «прыгает».
 */

export type PostGroup = {
  /** Стабильный id для ссылки «Все» → /trends?group=<id> */
  id: string;
  title: string;
  posts: Post[];
};

export type GroupLabels = {
  popular: string;
  video: string;
  photo: string;
};

/** Минимум постов, иначе полка выглядит пустой и только шумит. */
const MIN_GROUP_SIZE = 4;
/** Сколько постов показываем в одной полке (остальное — по кнопке «Все»). */
const RAIL_SIZE = 12;
/** Ограничение на число динамических полок, чтобы главная не стала бесконечной. */
const MAX_MODEL_RAILS = 4;
const MAX_THEME_RAILS = 5;
/**
 * Из скольких подходящих полок выбираем те MAX_*_RAILS, что покажем.
 * Раньше брались строго самые крупные по количеству постов — и это всегда были
 * одни и те же нейросети и темы. Теперь берём случайные из широкого топа.
 */
const MODEL_RAIL_POOL = MAX_MODEL_RAILS * 3;
const THEME_RAIL_POOL = MAX_THEME_RAILS * 3;

type PostWithMeta = Post & { name?: string; tag?: string | null };

export function postTitle(post: Post, fallback: string): string {
  const meta = post as PostWithMeta;
  return meta.name || post.inputs?.text || fallback;
}

export function postMediaUrl(post: Post): string | undefined {
  const media = post.result?.media?.[0];
  return media?.input || post.result?.url || undefined;
}

export function isVideoPost(post: Post): boolean {
  const media = post.result?.media?.[0];
  if (media?.type === 'video') return true;
  const url = postMediaUrl(post);
  return typeof url === 'string' && /\.(mp4|webm|mov)(\?|$)/i.test(url);
}

/** Пост-шаблон: нужно подставить своё фото. Самый короткий путь к результату. */
export function needsUserPhoto(post: Post): boolean {
  return (post.inputs?.media?.length ?? 0) > 0;
}

function modelKey(post: Post): string | null {
  const name = post.model_name?.trim();
  return name ? name : null;
}

function themeKey(post: Post): string | null {
  const name = (post as PostWithMeta).name?.trim();
  // Отсекаем «названия», которые на деле являются промптом целиком.
  if (!name || name.length > 32) return null;
  return name;
}

/**
 * Принадлежит ли пост группе с таким id. Используется на странице «Все»,
 * где полка разворачивается в полноценный список.
 */
export function matchesGroup(post: Post, groupId: string): boolean {
  if (groupId === 'video') return isVideoPost(post);
  if (groupId === 'photo') return needsUserPhoto(post);
  if (groupId === 'popular') return (post.likes ?? 0) > 0;

  const [kind, ...rest] = groupId.split(':');
  const value = rest.join(':');
  if (kind === 'model') return modelKey(post) === value;
  if (kind === 'theme') return themeKey(post) === value;
  return false;
}

/** Заголовок группы для страницы «Все» — по id, без исходного списка постов. */
export function groupTitle(groupId: string, labels: GroupLabels): string {
  if (groupId === 'video') return labels.video;
  if (groupId === 'photo') return labels.photo;
  if (groupId === 'popular') return labels.popular;

  const [kind, ...rest] = groupId.split(':');
  const value = rest.join(':');
  if (kind === 'model' || kind === 'theme') return value;
  return '';
}

function byCountDesc<T>(map: Map<string, T[]>): Array<[string, T[]]> {
  return Array.from(map.entries()).sort((a, b) => b[1].length - a[1].length);
}

export function buildPostGroups(
  posts: Post[],
  labels: GroupLabels,
  /**
   * Сид рандомизации. Без него функция работает по-старому, детерминированно —
   * это нужно там, где стабильность важнее новизны.
   */
  seed?: number
): PostGroup[] {
  if (!posts.length) return [];

  const salt = (name: string) => (seed ? derivedSeed(seed, name) : undefined);

  /** Случайные RAIL_SIZE из первых 2×RAIL_SIZE — новизна без ухода в хвост. */
  const pickPosts = (items: Post[], id: string) => {
    const s = salt(id);
    return s
      ? seededSample(items, RAIL_SIZE, s, RAIL_SIZE * 2)
      : items.slice(0, RAIL_SIZE);
  };

  const build = (id: string, title: string, items: Post[]): PostGroup | null =>
    items.length < MIN_GROUP_SIZE ? null : { id, title, posts: pickPosts(items, id) };

  // Базовый пул тоже перемешиваем: у «Видео» и «Под своё фото» нет своей
  // сортировки, и без этого они всегда начинались с одних и тех же постов.
  const poolSalt = salt('pool');
  const pool = poolSalt ? seededShuffle(posts, poolSalt) : posts;

  // Базовые полки — всегда сверху и в этом порядке: «Популярное» это самый
  // сильный контент, и уводить его вниз ради новизны смысла нет.
  const base = [
    // Популярное сортируем по лайкам, а не по дате; рандом выбирает из топа.
    build(
      'popular',
      labels.popular,
      posts.filter((p) => (p.likes ?? 0) > 0).sort((a, b) => b.likes - a.likes)
    ),
    // Видео — самый заметный по вау-эффекту формат, его прячет общий грид.
    build('video', labels.video, pool.filter(isVideoPost)),
    // Шаблоны под своё фото — вход с наименьшим порогом.
    build('photo', labels.photo, pool.filter(needsUserPhoto)),
  ];

  // Тематические полки: по нейросетям (Nano Banana, Seedance…) и по названиям
  // трендов (Селфи, Портрет…).
  const dynamic = [
    ...railCandidates(
      groupBy(pool, modelKey),
      MAX_MODEL_RAILS,
      MODEL_RAIL_POOL,
      salt('models')
    ).map(([name, items]) => build(`model:${name}`, name, items)),
    ...railCandidates(
      groupBy(pool, themeKey),
      MAX_THEME_RAILS,
      THEME_RAIL_POOL,
      salt('themes')
    ).map(([name, items]) => build(`theme:${name}`, name, items)),
  ].filter((g): g is PostGroup => g !== null);

  const orderSalt = salt('order');
  return [
    ...base.filter((g): g is PostGroup => g !== null),
    // Порядок тематических полок тасуем: иначе «Nano Banana → Seedance →
    // Селфи» запоминается с первого захода.
    ...(orderSalt ? seededShuffle(dynamic, orderSalt) : dynamic),
  ];
}

function groupBy(
  posts: Post[],
  key: (post: Post) => string | null
): Map<string, Post[]> {
  const map = new Map<string, Post[]>();
  for (const post of posts) {
    const k = key(post);
    if (!k) continue;
    const list = map.get(k);
    if (list) list.push(post);
    else map.set(k, [post]);
  }
  return map;
}

/**
 * Какие тематические полки показать: сначала отбираем достаточно наполненные и
 * самые крупные, затем случайные из них — чтобы это были не всегда одни и те же.
 */
function railCandidates(
  map: Map<string, Post[]>,
  limit: number,
  poolSize: number,
  seed?: number
): Array<[string, Post[]]> {
  const eligible = byCountDesc(map).filter(
    ([, items]) => items.length >= MIN_GROUP_SIZE
  );
  if (!seed) return eligible.slice(0, limit);
  return seededShuffle(eligible.slice(0, poolSize), seed).slice(0, limit);
}
