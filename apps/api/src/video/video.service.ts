import { HttpException, HttpStatus, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UserProfileResponseDto } from '../user/profile/dto/user-profile-response.dto.js';
import { UserProfileService } from '../user/profile/user-profile.service.js';
import { RecommendationResponseDto } from './dto/recommendation-response.dto.js';
import { VideoFeedbackDto } from './dto/video-feedback.dto.js';
import { VideoFeedback } from './video-feedback.entity.js';
import { Video } from './video.entity.js';
import { VideoRating } from './types/video-rating.enum.js';
import { YoutubeService } from './youtube/youtube.service.js';
import { QUERY_TERMS } from './youtube/youtube.service.js';
import { ContentLanguage, ProfileEquipment } from '../user/profile/types/user-profile.enums.js';

export function buildQueryCacheKey(goal: string, level: string, equipment: string, language: ContentLanguage): string {
  return JSON.stringify([goal, level, equipment, language]);
}

@Injectable()
export class VideoService {
  private readonly logger = new Logger(VideoService.name);
  private static readonly refreshTimes = new Map<string, number>();
  constructor(
    @InjectRepository(Video)
    private readonly videoRepo: Repository<Video>,
    @InjectRepository(VideoFeedback)
    private readonly feedbackRepo: Repository<VideoFeedback>,
    private readonly userProfileService: UserProfileService,
    private readonly youtubeService: YoutubeService,
  ) {}

  async getRecommendations(userId: string, language: ContentLanguage): Promise<RecommendationResponseDto> {
    const profile = await this.userProfileService.findForUser(userId);
    const [videos, feedback] = await Promise.all([
      this.videoRepo.find({ where: { source: 'youtube', language } }),
      this.feedbackRepo.find({ where: { userId } }),
    ]);
    const feedbackByVideo = new Map(feedback.map((item) => [item.videoId, item.rating]));
    const recommended = videos
      .filter((video) => {
        if (video.language !== language) return false;
        if (feedbackByVideo.get(video.id) === VideoRating.Dislike) return false;
        return (
          video.equipment.length === 0 ||
          video.equipment.every((item) => profile.equipment.includes(item))
        );
      })
      .sort((left, right) => {
        const leftRating = feedbackByVideo.get(left.id) === VideoRating.Like;
        const rightRating = feedbackByVideo.get(right.id) === VideoRating.Like;
        if (leftRating !== rightRating) return leftRating ? -1 : 1;
        return this.score(right, profile) - this.score(left, profile);
      })
      .slice(0, 8);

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
      })),
    };
  }

  async ingestForUser(userId: string, language: ContentLanguage, force = false): Promise<{ requestSent: boolean; skippedReason?: string }> {
    let requestSent = false;
    try {
      const profile = await this.userProfileService.findForUser(userId);
      this.logger.log(`Ingestion trigger fired for user ${userId}`);
      this.logger.log(`YouTube API key present=${this.youtubeService.isConfigured}`);
      if (!this.youtubeService.isConfigured) {
        this.logger.log('Ingestion skipped: missing_api_key');
        return { requestSent: false, skippedReason: 'missing_api_key' };
      }

      const equipment: ProfileEquipment[] = profile.equipment.length ? profile.equipment.slice(0, 3) : [ProfileEquipment.None];
      const terms = QUERY_TERMS[language];
      const queries = equipment.map((item) => ({
        item,
        text: `${terms.home} ${item === ProfileEquipment.None ? terms.bodyweight : terms.equipment[item]} ${terms.levels[profile.level]} ${terms.goals[profile.goal]}`,
        key: buildQueryCacheKey(profile.goal, profile.level, item, language),
      }));
      this.logger.log(`Ingestion queries built (${queries.length}): ${queries.map((item) => item.text).join(' | ')}`);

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
        return { requestSent: false, skippedReason: 'all_queries_cached' };
      }

      const ids = new Set<string>();
      for (const query of uncached) {
        try {
          const result = await this.youtubeService.search(query.text, language);
          requestSent ||= result.requestSent;
          for (const id of result.ids) ids.add(id);
        } catch (error) {
          requestSent ||= Boolean((error as { youtubeRequestSent?: boolean })?.youtubeRequestSent);
          throw error;
        }
      }

      const found = await this.youtubeService.details([...ids], language);
      let upsertedCount = 0;
      for (const item of found.filter((video) => video.durationSeconds >= 300 && video.durationSeconds <= 5400)) {
        const existing = await this.videoRepo.findOne({ where: { youtubeId: item.youtubeId } });
        const video = existing ?? this.videoRepo.create({ youtubeId: item.youtubeId });
        Object.assign(video, {
          title: item.title,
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
      return { requestSent };
    } catch (error) {
      requestSent ||= Boolean((error as { youtubeRequestSent?: boolean })?.youtubeRequestSent);
      const message = error instanceof Error
        ? error.message.replace(/https?:\/\/\S+/gi, '[request URL redacted]').replace(/AIza[\w-]+/g, '[key redacted]')
        : String(error);
      const status = (error as { response?: { status?: number }; status?: number })?.response?.status ?? (error as { status?: number })?.status;
      this.logger.error(`Ingestion failed: ${message}; HTTP status=${status ?? 'unknown'}`);
      return { requestSent, skippedReason: 'ingestion_failed' };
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
}
