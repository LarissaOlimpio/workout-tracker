import { createHash } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LlmService } from '../llm/llm.service.js';
import { LlmUnavailableError } from '../llm/llm-unavailable.error.js';
import { UserProfileResponseDto } from '../user/profile/dto/user-profile-response.dto.js';
import { ContentLanguage } from '../user/profile/types/user-profile.enums.js';
import { Video } from './video.entity.js';
import { UserVideoRecommendation } from './user-video-recommendation.entity.js';

const RANKING_SCHEMA = {
  type: 'OBJECT',
  properties: {
    ranking: {
      type: 'ARRAY',
      maxItems: 10,
      items: {
        type: 'OBJECT',
        properties: { ref: { type: 'STRING' }, reason: { type: 'STRING' } },
        required: ['ref', 'reason'],
      },
    },
  },
  required: ['ranking'],
};

type RankResult = { ranking?: { ref?: unknown; reason?: unknown }[] };

@Injectable()
export class RankingService {
  private readonly logger = new Logger(RankingService.name);

  constructor(
    @InjectRepository(UserVideoRecommendation) private readonly recommendationRepo: Repository<UserVideoRecommendation>,
    private readonly llm: LlmService,
  ) {}

  async rank(userId: string, profile: UserProfileResponseDto, language: ContentLanguage, candidates: Video[], force = false): Promise<void> {
    const hash = createHash('sha256').update(JSON.stringify([
      profile.goal, profile.level, [...profile.equipment].sort(), language,
    ])).digest('hex');
    const stored = await this.recommendationRepo.find({ where: { userId }, order: { position: 'ASC' } });
    const fresh = stored.length > 0 && stored.every((row) => row.profileHash === hash) &&
      stored[0].rankedAt.getTime() > Date.now() - 24 * 60 * 60 * 1000;
    if (fresh && !force) return;
    if (stored.length) await this.recommendationRepo.delete({ userId });
    if (!candidates.length) return;

    const shortlist = candidates.slice(0, 15);
    const refs = new Map(shortlist.map((video, index) => [`v${index + 1}`, video]));
    const user = JSON.stringify({
      profile: { goal: profile.goal, level: profile.level, equipment: profile.equipment, language },
      candidates: shortlist.map((video, index) => ({
        ref: `v${index + 1}`,
        title: video.title.slice(0, 100),
        channel: (video.channelTitle ?? video.channel).slice(0, 100),
        durationMinutes: Math.round(video.durationSeconds / 60),
        description: (video.description ?? '').slice(0, 120),
      })),
    });
    let result: RankResult;
    try {
      result = await this.llm.generateJson<RankResult>({
        purpose: 'video_recommendation_ranking',
        maxOutputTokens: 1024,
        system: 'Pick the videos that best fit the profile (equipment actually needed, level, goal, reasonable length). Only use refs from the list. Each reason is one short sentence of max 120 chars in Portuguese. No medical advice.',
        user,
        schema: RANKING_SCHEMA,
      });
    } catch (error) {
      if (!(error instanceof LlmUnavailableError)) this.logger.warn('Video ranking unavailable; rule-based order retained');
      return;
    }

    const valid: { video: Video; reason: string }[] = [];
    const seen = new Set<string>();
    for (const item of Array.isArray(result?.ranking) ? result.ranking : []) {
      if (typeof item.ref !== 'string' || typeof item.reason !== 'string' || !refs.has(item.ref) || seen.has(item.ref)) continue;
      const reason = item.reason.trim().slice(0, 120);
      if (!reason) continue;
      seen.add(item.ref);
      valid.push({ video: refs.get(item.ref)!, reason });
      if (valid.length === 10) break;
    }
    if (valid.length < 3) return;
    await this.recommendationRepo.delete({ userId });
    const rankedAt = new Date();
    await this.recommendationRepo.save(valid.map(({ video, reason }, position) => this.recommendationRepo.create({
      userId, videoId: video.id, position, reason, language, profileHash: hash, rankedAt,
    })));
  }

  async getRanked(userId: string): Promise<Map<string, { position: number; reason: string }>> {
    const rows = await this.recommendationRepo.find({ where: { userId }, order: { position: 'ASC' } });
    return new Map(rows.map((row) => [row.videoId, { position: row.position, reason: row.reason }]));
  }
}
