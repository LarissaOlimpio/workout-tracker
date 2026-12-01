import axios, { type AxiosInstance } from 'axios';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ContentLanguage, ProfileEquipment, ProfileGoal, ProfileLevel } from '../../user/profile/types/user-profile.enums.js';

export type YouTubeVideo = {
  youtubeId: string;
  title: string;
  description: string;
  channelTitle: string;
  durationSeconds: number;
  thumbnailUrl: string | null;
  language: ContentLanguage;
};

export type YouTubeSearchResult = { ids: string[]; requestSent: boolean };

export const QUERY_TERMS = {
  pt: {
    home: 'treino em casa', bodyweight: 'sem equipamento',
    goals: { lose_weight: 'emagrecer', gain_muscle: 'ganhar massa muscular', conditioning: 'condicionamento', maintain_health: 'saúde' },
    levels: { beginner: 'iniciante', intermediate: 'intermediário', advanced: 'avançado' },
    equipment: { none: 'sem equipamento', dumbbells: 'halteres', resistance_bands: 'faixas elásticas', pull_up_bar: 'barra fixa', kettlebell: 'kettlebell', bench: 'banco de musculação', treadmill: 'esteira' },
  },
  en: {
    home: 'home workout', bodyweight: 'no equipment',
    goals: { lose_weight: 'weight loss', gain_muscle: 'build muscle', conditioning: 'conditioning', maintain_health: 'general fitness' },
    levels: { beginner: 'beginner', intermediate: 'intermediate', advanced: 'advanced' },
    equipment: { none: 'no equipment', dumbbells: 'dumbbell', resistance_bands: 'resistance bands', pull_up_bar: 'pull up bar', kettlebell: 'kettlebell', bench: 'weight bench', treadmill: 'treadmill' },
  },
} satisfies Record<ContentLanguage, {
  home: string;
  bodyweight: string;
  goals: Record<ProfileGoal, string>;
  levels: Record<ProfileLevel, string>;
  equipment: Record<ProfileEquipment, string>;
}>;

export const HEURISTICS = {
  pt: { accents: /[ãõáàâéêíóôúç]/i, words: /\b(treino|exercícios|em casa|sem equipamento|iniciante)\b/i },
  en: { accents: /[ãõáàâéêíóôúç]/i, words: /\b(workout|home|beginner|dumbbell|full body)\b/i },
} as const;

export function resolveVideoLanguage(
  snippet: { defaultAudioLanguage?: string; defaultLanguage?: string; title?: string; description?: string },
  requestedLanguage: ContentLanguage,
): ContentLanguage | null {
  const declared = snippet.defaultAudioLanguage || snippet.defaultLanguage;
  if (declared) {
    const base = declared.toLowerCase().split('-')[0];
    return base === requestedLanguage ? requestedLanguage : null;
  }
  const text = `${snippet.title ?? ''} ${snippet.description ?? ''}`;
  const heuristic = HEURISTICS[requestedLanguage];
  if (requestedLanguage === 'pt') {
    return heuristic.accents.test(text) || heuristic.words.test(text) ? requestedLanguage : null;
  }
  return !heuristic.accents.test(text) && heuristic.words.test(text) ? requestedLanguage : null;
}

const SEARCH_LOCALE: Record<ContentLanguage, { relevanceLanguage: string; regionCode: string }> = {
  pt: { relevanceLanguage: 'pt', regionCode: 'BR' },
  en: { relevanceLanguage: 'en', regionCode: 'US' },
};

@Injectable()
export class YoutubeService {
  private readonly client: AxiosInstance;
  private readonly apiKey: string | undefined;
  private readonly logger = new Logger(YoutubeService.name);

  constructor(config: ConfigService) {
    this.apiKey = config.get<string>('YOUTUBE_API_KEY');
    this.client = axios.create({
      baseURL: 'https://www.googleapis.com/youtube/v3',
      timeout: 10000,
    });
  }

  get isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  async search(query: string, language: ContentLanguage): Promise<YouTubeSearchResult> {
    if (!this.apiKey) {
      this.logger.log('YouTube search skipped: API key present=false');
      return { ids: [], requestSent: false };
    }
    try {
      this.logger.log('YouTube search request sent');
      const response = await this.client.get('/search', { params: {
        key: this.apiKey, q: query, part: 'snippet', type: 'video',
        videoEmbeddable: true, ...SEARCH_LOCALE[language],
        maxResults: 10, safeSearch: 'moderate',
      } });
      this.logger.log(`YouTube search response status=${response.status}`);
      return {
        ids: (response.data.items ?? []).map((item: any) => item.id?.videoId).filter(Boolean),
        requestSent: true,
      };
    } catch (error) {
      if (error && typeof error === 'object') Object.assign(error, { youtubeRequestSent: true });
      this.logFailure(error, 'search');
      throw error;
    }
  }

  async details(ids: string[], requestedLanguage: ContentLanguage): Promise<YouTubeVideo[]> {
    if (!ids.length || !this.apiKey) {
      this.logger.log(`YouTube details skipped: ids=${ids.length}, API key present=${Boolean(this.apiKey)}`);
      return [];
    }
    try {
      this.logger.log(`YouTube details request sent for ${Math.min(ids.length, 50)} video IDs`);
      const response = await this.client.get('/videos', { params: {
        key: this.apiKey, id: ids.slice(0, 50).join(','), part: 'contentDetails,snippet',
      } });
      this.logger.log(`YouTube details response status=${response.status}`);
      return (response.data.items ?? []).flatMap((item: any) => {
        const snippet = item.snippet ?? {};
        const language = resolveVideoLanguage(snippet, requestedLanguage);
        if (!language) return [];
        return [{
          youtubeId: item.id,
          title: snippet.title ?? '',
          description: (snippet.description ?? '').slice(0, 500),
          channelTitle: snippet.channelTitle ?? '',
          durationSeconds: parseIsoDuration(item.contentDetails?.duration ?? ''),
          thumbnailUrl: snippet.thumbnails?.high?.url ?? snippet.thumbnails?.medium?.url ?? snippet.thumbnails?.default?.url ?? null,
          language,
        }];
      });
    } catch (error) {
      if (error && typeof error === 'object') Object.assign(error, { youtubeRequestSent: true });
      this.logFailure(error, 'details');
      throw error;
    }
  }

  private logFailure(error: unknown, operation: string): void {
    const status = axios.isAxiosError(error) ? error.response?.status : undefined;
    const message = error instanceof Error ? error.message : String(error);
    const safeMessage = message
      .replace(this.apiKey ?? '\u0000', '[redacted]')
      .replace(/https?:\/\/\S+/gi, '[request URL redacted]');
    this.logger.error(`YouTube ${operation} failed: ${safeMessage}; HTTP status=${status ?? 'unknown'}`);
  }
}

export function parseIsoDuration(value: string): number {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(value);
  if (!match) return 0;
  return Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0);
}
