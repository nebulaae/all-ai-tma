import {
  useQuery,
  useMutation,
  useQueryClient,
  useInfiniteQuery,
} from '@tanstack/react-query';
import api from '@/lib/api';
import { derivedSeed, feedSeed, seededShuffle } from '@/lib/feedShuffle';

export interface PostInputMedia {
  type: string;
  input: string | null;
  format: string;
  reference?: {
    hide?: boolean;
    replace?: boolean;
  };
}

export interface Post {
  id: number;
  bot_id: number;
  user_id: number;
  model_tech_name: string;
  version_label: string;
  inputs: {
    text: string | null;
    hide_text: boolean;
    media: {
      type: string;
      input: PostInputMedia;
    }[];
  };
  params: Record<string, any>;
  result: {
    url?: string;
    text?: string | null;
    media?: Array<{
      type: string;
      input: string;
      format: string;
    }>;
  };
  model_name?: string;
  name?: string | null;
  tag?: string | null;
  variables?: string[];
  cost?: number;
  priority: number;
  likes: number;
  liked?: boolean;
  published?: number; // 0 = на модерации, 1 = опубликован
  created_at: string;
  updated_at: string;
}

export interface GetPostsParams {
  bot_id?: number;
  user_id?: number;
  limit?: number;
  page?: number;
  min_likes?: number;
  /** Не подставлять user_id из сессии — иначе бекенд вернёт только свои посты */
  skipUserId?: boolean;
}
export interface PostsResponse {
  success: boolean;
  items: Post[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasNextPage: boolean;
}

// ─── Рандомизация выдачи ─────────────────────────────────────────────────────

/**
 * Порядок страниц ленты на один запуск приложения.
 *
 * Бекенд отдаёт 1500+ постов стабильно отсортированными, а фронт всегда просил
 * page=1 — поэтому при каждом заходе пользователь видел одни и те же двенадцать
 * карточек и те же полки. Теперь логическая страница №1 указывает на случайную
 * физическую, №2 — на следующую в перемешанном порядке, и так далее: за сеанс
 * лента всё равно обходит все страницы без повторов, но начинается каждый раз
 * с другого места.
 *
 * Чтобы узнать число страниц, нужен один лёгкий зонд (limit=1 отдаёт только
 * total). Результат кэшируется на модуле — зонд выполняется один раз за запуск.
 */
const pageOrderCache = new Map<number, Promise<number[]>>();

async function feedPageOrder(limit: number): Promise<number[]> {
  const cached = pageOrderCache.get(limit);
  if (cached) return cached;

  const request = (async () => {
    const { data } = await api.get('/api/posts', {
      params: { limit: 1, page: 1, skipUserId: true },
    });
    const total = Number(data?.total) || 0;
    const pages = Math.max(1, Math.ceil(total / limit));
    return seededShuffle(
      Array.from({ length: pages }, (_, i) => i + 1),
      derivedSeed(feedSeed(), `pages:${limit}`)
    );
  })();

  // Упавший зонд не кэшируем: иначе один сетевой сбой на старте навсегда
  // запирал ленту на первой странице.
  pageOrderCache.set(
    limit,
    request.catch((e) => {
      pageOrderCache.delete(limit);
      throw e;
    })
  );

  return pageOrderCache.get(limit)!;
}

export const usePosts = (params: GetPostsParams = {}) => {
  return useQuery({
    queryKey: ['posts', params],
    queryFn: async () => {
      const { data } = await api.get('/api/posts', { params });
      return data;
    },
  });
};

export const usePost = (id: number | string | null | undefined) => {
  return useQuery({
    queryKey: ['posts', id],
    queryFn: async () => {
      const { data } = await api.get(`/api/posts/${id}`, {
        params: { skipUserId: true },
      });
      return data as Post;
    },
    enabled: !!id,
  });
};

// GET /api/posts/one?bot_id=&post_id= — один пост по айди (bot_id добавит интерсептор)
export const usePostOne = (id: number | string | null | undefined) => {
  return useQuery({
    queryKey: ['posts', 'one', id],
    queryFn: async () => {
      const { data } = await api.get('/api/posts/one', {
        params: { post_id: id, skipUserId: true },
      });
      return data.post as Post;
    },
    enabled: !!id,
  });
};

// GET /api/posts/all?user_id=&bot_id=&limit=&page= — все посты юзера (включая на модерации)
export const useInfiniteUserPosts = (
  userId: number | null | undefined,
  params: { limit?: number } = {}
) => {
  return useInfiniteQuery({
    queryKey: ['posts', 'all', userId],
    queryFn: async ({ pageParam = 1 }) => {
      const { data } = await api.get('/api/posts/all', {
        params: {
          user_id: userId,
          page: pageParam,
          limit: params.limit || 12,
        },
      });
      return data as PostsResponse;
    },
    initialPageParam: 1,
    getNextPageParam: (lastPage) => {
      if (!lastPage?.hasNextPage) return undefined;
      return lastPage.page + 1;
    },
    enabled: !!userId,
  });
};

/**
 * Общая лента трендов со случайным порядком страниц и постов внутри страницы.
 *
 * pageParam здесь — ЛОГИЧЕСКИЙ номер (1, 2, 3…), а в запрос уходит физическая
 * страница из перемешанного порядка. Ответ возвращается с логическим page и
 * пересчитанным hasNextPage, иначе пагинация ушла бы по физическим номерам и
 * часть контента стала бы недостижимой.
 */
export const useInfinitePosts = (params: any = {}) => {
  const limit = params.limit || 12;

  return useInfiniteQuery({
    queryKey: ['posts', 'infinite'],

    queryFn: async ({ pageParam = 1 }) => {
      const order = await feedPageOrder(limit);
      const logical = Number(pageParam);
      const physical = order[logical - 1] ?? logical;

      const { data } = await api.get('/api/posts', {
        params: {
          ...params,
          page: physical,
          limit,
          skipUserId: true,
        },
      });

      const items: Post[] = Array.isArray(data?.items) ? data.items : [];

      return {
        ...data,
        // Внутри страницы тоже тасуем: иначе двенадцать карточек всегда идут в
        // одном и том же порядке, даже если сама страница выпала другая.
        items: seededShuffle(
          items,
          derivedSeed(feedSeed(), `page:${physical}`)
        ),
        page: logical,
        hasNextPage: logical < order.length,
      } as PostsResponse;
    },

    initialPageParam: 1,

    getNextPageParam: (lastPage) => {
      if (!lastPage?.hasNextPage) return undefined;
      return lastPage.page + 1;
    },
  });
};

/**
 * Выборка под полки главной.
 *
 * Берём не одну страницу, а две из разных случайных мест выдачи: одно окно из
 * 60 подряд идущих постов оказывается слишком однородным (бекенд отдаёт похожие
 * тренды рядом), и полок из него собиралось две-три. Два окна дают тот же вес
 * ответа, но заметно больше тем и нейросетей — и другие при каждом заходе.
 */
export const useShelfPosts = (limit = 60) => {
  const perWindow = Math.ceil(limit / 2);

  return useQuery({
    queryKey: ['posts', 'shelves', limit],
    queryFn: async () => {
      const order = await feedPageOrder(perWindow);
      const pages = [order[0] ?? 1, order[1] ?? order[0] ?? 1];

      const responses = await Promise.all(
        Array.from(new Set(pages)).map((page) =>
          api.get('/api/posts', {
            params: { limit: perWindow, page, skipUserId: true },
          })
        )
      );

      const items = responses.flatMap(({ data }) =>
        Array.isArray(data?.items) ? (data.items as Post[]) : []
      );

      return { items } as Pick<PostsResponse, 'items'>;
    },
    // Полки не должны перетасовываться при каждом возврате на главную внутри
    // одного сеанса — новизна привязана к заходу, а не к навигации.
    staleTime: Infinity,
  });
};

export const usePublishPost = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: Partial<Post>) => {
      const { data } = await api.post('/api/posts/publish', payload);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['posts'] });
    },
  });
};

// ─── Like / Unlike ───────────────────────────────────────────────────────────

interface LikeParams {
  post_id: number;
  bot_id: number;
  user_id: number;
}

interface LikeResponse {
  success: boolean;
  liked: boolean;
  likes: number;
}

export const useLikePost = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ post_id, bot_id, user_id }: LikeParams) => {
      const { data } = await api.post<LikeResponse>('/api/posts/like', null, {
        params: { bot_id, post_id, user_id },
      });
      return data;
    },

    // Optimistic update — мгновенно обновляем лайк в кэше
    onMutate: async ({ post_id }) => {
      await queryClient.cancelQueries({ queryKey: ['posts', 'infinite'] });

      const previousData = queryClient.getQueryData(['posts', 'infinite']);

      queryClient.setQueryData(['posts', 'infinite'], (old: any) => {
        if (!old?.pages) return old;
        return {
          ...old,
          pages: old.pages.map((page: any) => ({
            ...page,
            items: page.items.map((post: Post) => {
              if (post.id !== post_id) return post;
              const newLiked = !post.liked;
              return {
                ...post,
                liked: newLiked,
                likes: newLiked ? post.likes + 1 : Math.max(0, post.likes - 1),
              };
            }),
          })),
        };
      });

      return { previousData };
    },

    // При ошибке — откатываем
    onError: (_err, _vars, context) => {
      if (context?.previousData) {
        queryClient.setQueryData(['posts', 'infinite'], context.previousData);
      }
    },

    // После успешного ответа — синхронизируем реальные данные с сервера
    onSuccess: (data, { post_id }) => {
      queryClient.setQueryData(['posts', 'infinite'], (old: any) => {
        if (!old?.pages) return old;
        return {
          ...old,
          pages: old.pages.map((page: any) => ({
            ...page,
            items: page.items.map((post: Post) => {
              if (post.id !== post_id) return post;
              return { ...post, liked: data.liked, likes: data.likes };
            }),
          })),
        };
      });

      // Обновляем и одиночный пост если он в кэше
      queryClient.setQueryData(['posts', post_id], (old: Post | undefined) => {
        if (!old) return old;
        return { ...old, liked: data.liked, likes: data.likes };
      });
    },
  });
};
