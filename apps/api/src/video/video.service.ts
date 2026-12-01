import { HttpException, HttpStatus, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { UserProfileResponseDto } from '../user/profile/dto/user-profile-response.dto.js';
import { UserProfileService } from '../user/profile/user-profile.service.js';
import { RecommendationResponseDto } from './dto/recommendation-response.dto.js';
import { VideoFeedbackDto } from './dto/video-feedback.dto.js';
import { VideoFeedback } from './video-feedback.entity.js';
import { Video } from './video.entity.js';
import { VideoRating } from './types/video-rating.enum.js';
import { YoutubeService } from './youtube/youtube.service.js';
import { RankingService } from './ranking.service.js';
import { QUERY_TERMS } from './youtube/youtube.service.js';
import { ContentLanguage, ProfileEquipment } from '../user/profile/types/user-profile.enums.js';
import { ProfileLevel } from '../user/profile/types/user-profile.enums.js';
import { LlmService } from '../llm/llm.service.js';
import { LlmUnavailableError } from '../llm/llm-unavailable.error.js';
import { createHash } from 'node:crypto';

const AI_FOCUS = ['full_body', 'upper_body', 'lower_body', 'core', 'glutes', 'cardio', 'stretching', 'mobility'] as const;
const CLASSIFICATION_SCHEMA = {
  type: 'OBJECT', properties: { items: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
    ref: { type: 'STRING' }, is_workout: { type: 'BOOLEAN' }, equipment: { type: 'ARRAY', items: { type: 'STRING' } },
    level: { type: 'STRING' }, focus: { type: 'ARRAY', items: { type: 'STRING' } },
  }, required: ['ref', 'is_workout', 'equipment', 'level', 'focus'] } } }, required: ['items'],
};
type Classification = { ref?: unknown; is_workout?: unknown; equipment?: unknown; level?: unknown; focus?: unknown };

export function buildQueryCacheKey(query: string, language: ContentLanguage): string {
  return JSON.stringify([language, normalizeQueryCacheText(query)]);
}

export function normalizeQueryCacheText(value: string): string {
  return value.toLowerCase().trim().replace(/\s+/g, ' ');
}

const QUERY_PLAN_SCHEMA = {
  type: 'OBJECT', properties: { queries: { type: 'ARRAY', maxItems: 3, items: { type: 'STRING' } } }, required: ['queries'],
};
type QueryPlanResult = { queries?: unknown };

@Injectable()
export class VideoService {
  private readonly logger = new Logger(VideoService.name);
  private static readonly refreshTimes = new Map<string, number>();
  private readonly userStatus = new Map<string, 'running' | 'idle'>();
  constructor(
    @InjectRepository(Video)
    private readonly videoRepo: Repository<Video>,
    @InjectRepository(VideoFeedback)
    private readonly feedbackRepo: Repository<VideoFeedback>,
    private readonly userProfileService: UserProfileService,
    private readonly youtubeService: YoutubeService,
    private readonly rankingService: RankingService,
    private readonly llm: LlmService,
  ) {}

  async getRecommendations(userId: string, language: ContentLanguage): Promise<RecommendationResponseDto> {
    const profile = await this.userProfileService.findForUser(userId);
    const [videos, feedback] = await Promise.all([
      this.videoRepo.find({ where: { source: 'youtube', language } }),
      this.feedbackRepo.find({ where: { userId } }),
    ]);
    const feedbackByVideo = new Map(feedback.map((item) => [item.videoId, item.rating]));
    const candidates = videos
      .filter((video) => {
        if (video.language !== language) return false;
        if (feedbackByVideo.get(video.id) === VideoRating.Dislike) return false;
        return this.isCompatible(video, profile);
      })
      .sort((left, right) => {
        const leftRating = feedbackByVideo.get(left.id) === VideoRating.Like;
        const rightRating = feedbackByVideo.get(right.id) === VideoRating.Like;
        if (leftRating !== rightRating) return leftRating ? -1 : 1;
        return this.score(right, profile) - this.score(left, profile);
      })
      .slice(0, 25);

    await this.rankingService.rank(userId, profile, language, candidates);
    const ranking = await this.rankingService.getRanked(userId);
    const hasRanking = candidates.some((video) => ranking.has(video.id));
    const recommended = (hasRanking
      ? [...candidates].filter((video) => ranking.has(video.id)).sort((a, b) => ranking.get(a.id)!.position - ranking.get(b.id)!.position)
      : candidates).slice(0, 8);

    return {
      videos: recommended.map((video) => ({
        id: video.id,
        youtubeId: video.youtubeId,
        channelTitle: video.channelTitle,
        thumbnailUrl: video.thumbnailUrl,
        title: video.title,
        channel: video.channel,
        durationSeconds: video.durationSeconds,
        myFeedback: feedbackByVideo.get(video.id) ?? null,
        reason: ranking.get(video.id)?.reason ?? null,
      })),
    };
  }

  async ingestForUser(userId: string, language: ContentLanguage, force = false): Promise<{ requestSent: boolean; skippedReason?: string }> {
    const pipelineStarted = Date.now();
    this.userStatus.set(userId, 'running');
    let requestSent = false;
    try {
      const profile = await this.userProfileService.findForUser(userId);
      this.logger.log(`Ingestion trigger fired for user ${userId}`);
      this.logger.log(`YouTube API key present=${this.youtubeService.isConfigured}`);
      if (!this.youtubeService.isConfigured) {
        this.logger.log('Ingestion skipped: missing_api_key');
        await this.rankForUser(userId, language, force);
        return { requestSent: false, skippedReason: 'missing_api_key' };
      }

      let stepStarted = Date.now();
      const queryTexts = await this.getSearchQueries(profile, language);
      this.logDuration('query generation', stepStarted);
      const queries = queryTexts.map((text) => ({ text, key: buildQueryCacheKey(text, language) }));
      this.logger.log(`Ingestion queries built (${queries.length})`);

      const uncached: typeof queries = [];
      let cacheAvailable = true;
      for (const query of queries) {
        if (force) {
          this.logger.log(`Query cache bypassed by force for key=${query.key}`);
          uncached.push(query);
          continue;
        }
        let cached: unknown[] = [];
        if (cacheAvailable) {
          try {
            cached = await this.videoRepo.manager.query(
              `SELECT "executedAt" FROM "video_query_cache" WHERE "queryKey" = $1 AND "language" = $2 AND "executedAt" > NOW() - INTERVAL '7 days'`,
              [query.key, language],
            );
          } catch (error) {
            cacheAvailable = false;
            const message = error instanceof Error ? error.message : String(error);
            const status = (error as { response?: { status?: number }; status?: number })?.response?.status ?? (error as { status?: number })?.status;
            this.logger.warn(`Query cache unavailable; proceeding without cache: ${message}; HTTP status=${status ?? 'unknown'}`);
          }
        }
        this.logger.log(`Query cache ${cached.length ? 'hit' : 'miss'} for key=${query.key}`);
        if (!cached.length) uncached.push(query);
      }
      if (!uncached.length) {
        this.logger.log('Ingestion skipped: all_queries_cached');
        await this.rankForUser(userId, language, force);
        return { requestSent: false, skippedReason: 'all_queries_cached' };
      }

      stepStarted = Date.now();
      const searchResults = await Promise.all(uncached.map(async (query) => {
        try { return await this.youtubeService.search(query.text, language); }
        catch (error) {
          requestSent ||= Boolean((error as { youtubeRequestSent?: boolean })?.youtubeRequestSent);
          throw error;
        }
      }));
      const ids = new Set<string>();
      for (const result of searchResults) {
        requestSent ||= result.requestSent;
        for (const id of result.ids) ids.add(id);
      }
      this.logDuration('search', stepStarted);
      stepStarted = Date.now();
      const found = await this.youtubeService.details([...ids], language);
      this.logDuration('details', stepStarted);
      let upsertedCount = 0;
      for (const item of found.filter((video) => video.durationSeconds >= 300 && video.durationSeconds <= 5400)) {
        const existing = await this.videoRepo.findOne({ where: { youtubeId: item.youtubeId } });
        const video = existing ?? this.videoRepo.create({ youtubeId: item.youtubeId });
        Object.assign(video, {
          title: item.title,
          description: item.description,
          channel: item.channelTitle,
          channelTitle: item.channelTitle,
          durationSeconds: item.durationSeconds,
          thumbnailUrl: item.thumbnailUrl,
          language: item.language,
          source: 'youtube',
          fetchedAt: new Date(),
          goals: [...new Set([...(video.goals ?? []), profile.goal])],
          levels: [...new Set([...(video.levels ?? []), profile.level])],
          equipment: [...new Set([...(video.equipment ?? []), ...profile.equipment])],
        });
        await this.videoRepo.save(video);
        upsertedCount++;
        this.logger.log(`YouTube video upserted: ${item.youtubeId}`);
      }
      stepStarted = Date.now();
      await this.classifyPendingVideos(language);
      this.logDuration('classification', stepStarted);
      if (cacheAvailable) {
        for (const query of uncached) {
          try {
            await this.videoRepo.manager.query(
              `INSERT INTO "video_query_cache" ("queryKey", "language", "executedAt") VALUES ($1, $2, NOW()) ON CONFLICT ("queryKey", "language") DO UPDATE SET "executedAt" = EXCLUDED."executedAt"`,
              [query.key, language],
            );
          } catch (error) {
            cacheAvailable = false;
            const message = error instanceof Error ? error.message : String(error);
            const status = (error as { response?: { status?: number }; status?: number })?.response?.status ?? (error as { status?: number })?.status;
            this.logger.warn(`Query cache write failed after video saves: ${message}; HTTP status=${status ?? 'unknown'}`);
            break;
          }
        }
      }
      this.logger.log(`Ingestion complete: ${upsertedCount} videos upserted; cache available=${cacheAvailable}`);
      await this.rankForUser(userId, language, force);
      return { requestSent };
    } catch (error) {
      requestSent ||= Boolean((error as { youtubeRequestSent?: boolean })?.youtubeRequestSent);
      const status = (error as { response?: { status?: number }; status?: number })?.response?.status ?? (error as { status?: number })?.status;
      this.logger.error(`Ingestion failed; HTTP status=${status ?? 'unknown'}`);
      return { requestSent, skippedReason: 'ingestion_failed' };
    } finally {
      this.userStatus.set(userId, 'idle');
      this.logDuration('pipeline total', pipelineStarted);
    }
  }

  getStatus(userId: string): 'running' | 'idle' {
    return this.userStatus.get(userId) ?? 'idle';
  }

  private logDuration(step: string, startedAt: number): void {
    this.logger.log(`Pipeline ${step} duration=${Date.now() - startedAt}ms`);
  }

  private async getSearchQueries(profile: UserProfileResponseDto, language: ContentLanguage): Promise<string[]> {
    const profileHash = createHash('sha256').update(JSON.stringify([
      profile.goal, profile.level, [...profile.equipment].sort(), language,
    ])).digest('hex');
    try {
      const plans = await this.videoRepo.manager.query(
        `SELECT "queries" FROM "search_query_plans" WHERE "profile_hash" = $1 AND "language" = $2 AND "created_at" > NOW() - INTERVAL '7 days'`,
        [profileHash, language],
      ) as { queries?: unknown }[];
      const reused = this.validateQueries(plans[0]?.queries);
      if (reused.length) return reused;
    } catch (error) {
      this.logger.warn('Search query plan lookup failed; generating a new plan');
    }

    const equipment: ProfileEquipment[] = profile.equipment.length ? profile.equipment.slice(0, 3) : [ProfileEquipment.None];
    const terms = QUERY_TERMS[language];
    const fallback = equipment.map((item) =>
      `${terms.home} ${item === ProfileEquipment.None ? terms.bodyweight : terms.equipment[item]} ${terms.levels[profile.level]} ${terms.goals[profile.goal]}`,
    );
    try {
      const generated = await this.llm.generateJson<QueryPlanResult>({
        purpose: 'youtube_search_query_plan',
        maxOutputTokens: 1024,
        system: `Generate up to three distinct YouTube search queries in ${language === ContentLanguage.PT ? 'Brazilian Portuguese' : 'English'} for home workout videos matching the goal and level, using only equipment the user has. Never require equipment the user lacks. Use different angles such as duration, muscle focus, and style so queries do not overlap. Each query must contain 3 to 8 words.`,
        user: JSON.stringify({ goal: profile.goal, level: profile.level, equipment: profile.equipment, language, daysPerWeek: profile.daysPerWeek }),
        schema: QUERY_PLAN_SCHEMA,
      });
      const queries = this.validateQueries(generated?.queries);
      if (queries.length) {
        try {
          await this.videoRepo.manager.query(
            `INSERT INTO "search_query_plans" ("profile_hash", "language", "queries", "created_at") VALUES ($1, $2, $3::jsonb, NOW()) ON CONFLICT ("profile_hash", "language") DO UPDATE SET "queries" = EXCLUDED."queries", "created_at" = EXCLUDED."created_at"`,
            [profileHash, language, JSON.stringify(queries)],
          );
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          this.logger.warn(`Search query plan save failed: ${message}`);
        }
        return queries;
      }
      this.logger.warn('LLM returned no valid YouTube search queries; using template queries');
    } catch (error) {
      this.logger.warn(`${error instanceof LlmUnavailableError ? 'LLM query generation unavailable' : 'LLM query generation failed'}; using template queries`);
    }
    return fallback;
  }

  private validateQueries(value: unknown): string[] {
    if (!Array.isArray(value)) return [];
    const result: string[] = [];
    const seen = new Set<string>();
    for (const item of value) {
      if (typeof item !== 'string') continue;
      const query = item.trim();
      const normalized = normalizeQueryCacheText(query);
      if (!normalized || query.length > 80 || seen.has(normalized)) continue;
      seen.add(normalized);
      result.push(query);
      if (result.length === 3) break;
    }
    return result;
  }

  private async classifyPendingVideos(language: ContentLanguage): Promise<void> {
    const pending = (await this.videoRepo.find({ where: { source: 'youtube', language, aiClassifiedAt: IsNull() } })).slice(0, 60);
    const equipmentValues = [...Object.values(ProfileEquipment)];
    const levelValues = [...Object.values(ProfileLevel)];
    for (let offset = 0; offset < pending.length; offset += 30) {
      const batch = pending.slice(offset, offset + 30);
      const refs = new Map(batch.map((video, index) => [`v${index + 1}`, video]));
      try {
        const result = await this.llm.generateJson<{ items?: Classification[] }>({
          purpose: 'video_classification',
          maxOutputTokens: 1024,
          system: `Classify each video. is_workout is false for vlogs, ads, music, diet or product videos. Equipment lists what is REQUIRED to follow the video. If unsure, return the most likely. Equipment values: ${[...equipmentValues, 'none'].join(', ')}. Level values: ${[...levelValues, 'all'].join(', ')}. Focus values: ${AI_FOCUS.join(', ')}.`,
          user: JSON.stringify({ videos: batch.map((video, index) => ({
            ref: `v${index + 1}`, title: video.title.slice(0, 100), channel: (video.channelTitle ?? video.channel).slice(0, 100),
            durationMinutes: Math.round(video.durationSeconds / 60), description: (video.description ?? '').slice(0, 120),
          })) }),
          schema: CLASSIFICATION_SCHEMA,
        });
        if (!Array.isArray(result?.items)) throw new Error('Invalid classification output');
        for (const item of result.items) {
          if (typeof item.ref !== 'string' || !refs.has(item.ref) || typeof item.is_workout !== 'boolean' || !Array.isArray(item.equipment) || !Array.isArray(item.focus)) {
            this.logger.warn('Invalid video classification item; video will be retried');
            continue;
          }
          const video = refs.get(item.ref)!;
          const aiEquipment = [...new Set(item.equipment.filter((value): value is string => typeof value === 'string' && (equipmentValues.includes(value as ProfileEquipment) || value === 'none')))];
          const aiFocus = [...new Set(item.focus.filter((value): value is string => typeof value === 'string' && AI_FOCUS.includes(value as typeof AI_FOCUS[number])))];
          const aiLevel = typeof item.level === 'string' && (levelValues.includes(item.level as ProfileLevel) || item.level === 'all') ? item.level : null;
          video.isWorkout = item.is_workout;
          video.aiEquipment = aiEquipment;
          video.aiLevel = aiLevel;
          video.aiFocus = aiFocus;
          video.aiClassifiedAt = new Date();
          await this.videoRepo.save(video);
        }
      } catch (error) {
        this.logger.warn(`${error instanceof LlmUnavailableError ? 'Video classification unavailable' : 'Video classification failed'}; retrying later`);
      }
    }
  }

  async refresh(userId: string, language: ContentLanguage, force = false): Promise<{ accepted: boolean; reason?: string }> {
    const forceAllowed = force && process.env.NODE_ENV !== 'production';
    this.logger.log(`Refresh trigger fired for user ${userId}; force=${forceAllowed}`);
    const now = Date.now();
    const previous = VideoService.refreshTimes.get(userId) ?? 0;
    if (!forceAllowed && now - previous < 3600000) {
      this.logger.log('Refresh skipped: hourly_limit');
      throw new HttpException('Refresh available once per hour', HttpStatus.TOO_MANY_REQUESTS);
    }
    const result = await this.ingestForUser(userId, language, forceAllowed);
    if (forceAllowed) return { accepted: result.requestSent, ...(result.skippedReason ? { reason: result.skippedReason } : {}) };
    if (!result.requestSent) {
      this.logger.log(`Refresh skipped: ${result.skippedReason ?? 'no_request_sent'}`);
      return { accepted: false, reason: result.skippedReason ?? 'no_request_sent' };
    }
    VideoService.refreshTimes.set(userId, now);
    return { accepted: true };
  }

  async setFeedback(
    userId: string,
    videoId: string,
    dto: VideoFeedbackDto,
  ): Promise<{ rating: VideoRating }> {
    const video = await this.videoRepo.findOne({ where: { id: videoId } });
    if (!video) throw new NotFoundException('Video not found');

    const existing = await this.feedbackRepo.findOne({
      where: { userId, videoId },
    });
    const feedback = existing ?? this.feedbackRepo.create({ userId, videoId });
    feedback.rating = dto.rating;
    await this.feedbackRepo.save(feedback);
    return { rating: feedback.rating };
  }

  async clearFeedback(userId: string, videoId: string): Promise<void> {
    await this.feedbackRepo.delete({ userId, videoId });
  }

  private score(video: Video, profile: UserProfileResponseDto): number {
    return (video.goals.includes(profile.goal) ? 2 : 0) +
      (video.levels.includes(profile.level) ? 1 : 0);
  }

  private async rankForUser(userId: string, language: ContentLanguage, force: boolean): Promise<void> {
    const startedAt = Date.now();
    try {
      const profile = await this.userProfileService.findForUser(userId);
      const [videos, feedback] = await Promise.all([
        this.videoRepo.find({ where: { source: 'youtube', language } }),
        this.feedbackRepo.find({ where: { userId } }),
      ]);
      const feedbackByVideo = new Map(feedback.map((item) => [item.videoId, item.rating]));
      const candidates = videos.filter((video) =>
        video.language === language && feedbackByVideo.get(video.id) !== VideoRating.Dislike &&
        this.isCompatible(video, profile)
      ).sort((left, right) => {
        const leftLike = feedbackByVideo.get(left.id) === VideoRating.Like;
        const rightLike = feedbackByVideo.get(right.id) === VideoRating.Like;
        if (leftLike !== rightLike) return leftLike ? -1 : 1;
        return this.score(right, profile) - this.score(left, profile);
      });
      await this.rankingService.rank(userId, profile, language, candidates, force);
    } catch (error) {
      this.logger.warn('Recommendation ranking skipped');
    } finally {
      this.logDuration('ranking', startedAt);
    }
  }

  private isCompatible(video: Video, profile: UserProfileResponseDto): boolean {
    if (video.isWorkout === false) return false;
    if (video.aiClassifiedAt) {
      if (video.aiEquipment?.some((item) => item !== ProfileEquipment.None && !profile.equipment.includes(item as ProfileEquipment))) return false;
      if (video.aiLevel && video.aiLevel !== 'all' && video.aiLevel !== profile.level) return false;
      return true;
    }
    return video.equipment.length === 0 || video.equipment.every((item) => profile.equipment.includes(item));
  }
}
