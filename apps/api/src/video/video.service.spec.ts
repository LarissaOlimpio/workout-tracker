import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { UserProfileService } from '../user/profile/user-profile.service.js';
import {
  ProfileEquipment,
  ProfileGoal,
  ProfileLevel,
  ContentLanguage,
} from '../user/profile/types/user-profile.enums.js';
import { VideoFeedbackDto } from './dto/video-feedback.dto.js';
import { VideoFeedback } from './video-feedback.entity.js';
import { Video } from './video.entity.js';
import { VideoRating } from './types/video-rating.enum.js';
import { buildQueryCacheKey, VideoService } from './video.service.js';
import { YoutubeService } from './youtube/youtube.service.js';
import { RankingService } from './ranking.service.js';
import { LlmService } from '../llm/llm.service.js';

describe('VideoService', () => {
  let service: VideoService;
  let moduleRef: TestingModule;
  let videoRepo: {
    find: ReturnType<typeof vi.fn>;
    findOne: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
    manager: { query: ReturnType<typeof vi.fn> };
  };
  let feedbackRepo: {
    create: ReturnType<typeof vi.fn>;
    find: ReturnType<typeof vi.fn>;
    findOne: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
  };
  let profileService: { findForUser: ReturnType<typeof vi.fn> };
  let llm: { generateJson: ReturnType<typeof vi.fn> };
  let youtube: { isConfigured: boolean; search: ReturnType<typeof vi.fn>; details: ReturnType<typeof vi.fn> };

  const userId = 'a4360fd3-3448-4f4c-a18e-1410c91940bd';
  const makeVideo = (id: string, overrides: Partial<Video> = {}): Video =>
    ({
      id,
      youtubeId: `youtube-${id}`,
      title: `Video ${id}`,
      channel: 'Train Up',
      durationSeconds: 1800,
      source: 'youtube',
      channelTitle: 'Train Up',
      thumbnailUrl: null,
      language: ContentLanguage.PT,
      goals: [ProfileGoal.LoseWeight],
      levels: [ProfileLevel.Beginner],
      equipment: [],
      ...overrides,
    }) as Video;
  const profile = {
    goal: ProfileGoal.LoseWeight,
    level: ProfileLevel.Beginner,
    daysPerWeek: 3,
    equipment: [ProfileEquipment.Dumbbells],
  };

  it('normalizes query cache keys and keeps languages separate', () => {
    expect(buildQueryCacheKey('  HOME   Workout ', ContentLanguage.PT)).toBe(buildQueryCacheKey('home workout', ContentLanguage.PT));
    expect(buildQueryCacheKey('home workout', ContentLanguage.PT)).not.toBe(buildQueryCacheKey('home workout', ContentLanguage.EN));
  });

  beforeEach(async () => {
    videoRepo = { find: vi.fn(), findOne: vi.fn(), create: vi.fn((row) => ({ ...row })), save: vi.fn(async (row) => row), manager: { query: vi.fn().mockResolvedValue([]) } };
    feedbackRepo = {
      create: vi.fn((value) => ({ ...value })),
      find: vi.fn(),
      findOne: vi.fn(),
      save: vi.fn(),
      delete: vi.fn(),
    };
    profileService = { findForUser: vi.fn() };
    llm = { generateJson: vi.fn() };
    youtube = { isConfigured: true, search: vi.fn().mockResolvedValue({ ids: [], requestSent: true }), details: vi.fn().mockResolvedValue([]) };
    moduleRef = await Test.createTestingModule({
      providers: [
        VideoService,
        { provide: getRepositoryToken(Video), useValue: videoRepo },
        { provide: getRepositoryToken(VideoFeedback), useValue: feedbackRepo },
        { provide: UserProfileService, useValue: profileService },
        { provide: YoutubeService, useValue: youtube },
        { provide: RankingService, useValue: { rank: vi.fn(), getRanked: vi.fn().mockResolvedValue(new Map()) } },
        { provide: LlmService, useValue: llm },
      ],
    }).compile();
    service = moduleRef.get(VideoService);
  });

  afterEach(async () => moduleRef.close());

  it('scores profile matches, filters unavailable equipment and dislikes, and ranks likes first', async () => {
    profileService.findForUser.mockResolvedValue(profile);
    const liked = makeVideo('liked', {
      equipment: [ProfileEquipment.Dumbbells],
    });
    const similar = makeVideo('similar', {
      equipment: [ProfileEquipment.Dumbbells],
    });
    const noGear = makeVideo('no-gear');
    const wrongGoal = makeVideo('goal', { goals: [ProfileGoal.GainMuscle] });
    const wrongLevel = makeVideo('level', { levels: [ProfileLevel.Advanced] });
    const unavailable = makeVideo('gear', {
      equipment: [ProfileEquipment.Treadmill],
    });
    const disliked = makeVideo('disliked');
    videoRepo.find.mockResolvedValue([
      noGear,
      wrongGoal,
      wrongLevel,
      unavailable,
      disliked,
      similar,
      liked,
    ]);
    feedbackRepo.find.mockResolvedValue([
      { videoId: 'liked', rating: VideoRating.Like },
      { videoId: 'disliked', rating: VideoRating.Dislike },
    ]);

    const result = await service.getRecommendations(userId, ContentLanguage.PT);

    expect(result.videos.map((video) => video.id)).toEqual([
      'liked',
      'no-gear',
      'similar',
      'level',
      'goal',
    ]);
    expect(result.videos[0].myFeedback).toBe(VideoRating.Like);
    expect(profileService.findForUser).toHaveBeenCalledWith(userId);
  });

  it('returns up to eight compatible videos even when none match the profile tags', async () => {
    profileService.findForUser.mockResolvedValue(profile);
    videoRepo.find.mockResolvedValue(Array.from({ length: 10 }, (_, index) =>
      makeVideo(`v${index}`, {
        goals: [ProfileGoal.GainMuscle],
        levels: [ProfileLevel.Advanced],
      }),
    ));
    feedbackRepo.find.mockResolvedValue([]);

    const result = await service.getRecommendations(userId, ContentLanguage.PT);

    expect(result.videos).toHaveLength(8);
  });

  it('returns no recommendations when no YouTube videos match', async () => {
    profileService.findForUser.mockResolvedValue(profile);
    videoRepo.find.mockResolvedValue([]);
    feedbackRepo.find.mockResolvedValue([]);

    await expect(service.getRecommendations(userId, ContentLanguage.PT)).resolves.toEqual({ videos: [] });
  });

  it('excludes videos in other content languages', async () => {
    profileService.findForUser.mockResolvedValue(profile);
    videoRepo.find.mockResolvedValue([
      makeVideo('pt'),
      makeVideo('en', { language: ContentLanguage.EN }),
      makeVideo('unknown', { language: null }),
    ]);
    feedbackRepo.find.mockResolvedValue([]);

    const result = await service.getRecommendations(userId, ContentLanguage.PT);

    expect(videoRepo.find).toHaveBeenCalledWith({
      where: { source: 'youtube', language: ContentLanguage.PT },
    });
    expect(result.videos.map((video) => video.id)).toEqual(['pt']);
  });

  it('filters AI classification by workout, required gear and level while treating none as compatible', async () => {
    profileService.findForUser.mockResolvedValue(profile);
    const nonWorkout = makeVideo('non', { isWorkout: false, aiClassifiedAt: new Date(), aiEquipment: [], aiLevel: 'all' });
    const needsTreadmill = makeVideo('treadmill', { aiClassifiedAt: new Date(), aiEquipment: ['treadmill'], aiLevel: 'all' });
    const bodyweight = makeVideo('bodyweight', { aiClassifiedAt: new Date(), aiEquipment: ['none'], aiLevel: 'all' });
    videoRepo.find.mockResolvedValue([nonWorkout, needsTreadmill, bodyweight]);
    feedbackRepo.find.mockResolvedValue([]);
    const result = await service.getRecommendations(userId, ContentLanguage.PT);
    expect(result.videos.map((video) => video.id)).toEqual(['bodyweight']);
  });

  it('drops invalid classification enum values', async () => {
    const video = makeVideo('classify');
    videoRepo.find.mockResolvedValue([video]);
    llm.generateJson.mockResolvedValue({ items: [{ ref: 'v1', is_workout: true, equipment: ['jetpack', 'none'], level: 'expert', focus: ['arms'] }] });
    await (service as unknown as { classifyPendingVideos: (language: ContentLanguage) => Promise<void> }).classifyPendingVideos(ContentLanguage.PT);
    expect(video.aiEquipment).toEqual(['none']);
    expect(video.aiLevel).toBeNull();
    expect(video.aiFocus).toEqual([]);
    expect(video.aiClassifiedAt).toBeInstanceOf(Date);
  });

  it('leaves failed classifications pending and continues ingestion successfully', async () => {
    const video = makeVideo('retry');
    videoRepo.find.mockResolvedValue([video]);
    llm.generateJson.mockRejectedValue(new Error('unavailable'));
    await expect((service as unknown as { classifyPendingVideos: (language: ContentLanguage) => Promise<void> }).classifyPendingVideos(ContentLanguage.PT)).resolves.toBeUndefined();
    expect(video.aiClassifiedAt).toBeUndefined();
    expect(videoRepo.save).not.toHaveBeenCalled();
  });

  it('only asks the LLM about videos returned as unclassified', async () => {
    const pending = makeVideo('pending');
    videoRepo.find.mockResolvedValue([pending]);
    llm.generateJson.mockResolvedValue({ items: [{ ref: 'v1', is_workout: true, equipment: [], level: 'all', focus: [] }] });
    await (service as unknown as { classifyPendingVideos: (language: ContentLanguage) => Promise<void> }).classifyPendingVideos(ContentLanguage.PT);
    expect(videoRepo.find).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ aiClassifiedAt: expect.anything() }) }));
    expect(llm.generateJson).toHaveBeenCalledTimes(1);
    expect(JSON.parse(llm.generateJson.mock.calls[0][0].user).videos[0].ref).toBe('v1');
  });

  it('uses valid LLM generated queries', async () => {
    llm.generateJson.mockResolvedValue({ queries: ['treino em casa iniciante', 'força com halteres'] });
    const result = await (service as unknown as { getSearchQueries: (profile: typeof profile, language: ContentLanguage) => Promise<string[]> }).getSearchQueries(profile, ContentLanguage.PT);
    expect(result).toEqual(['treino em casa iniciante', 'força com halteres']);
    expect(JSON.parse(llm.generateJson.mock.calls[0][0].user)).toEqual({
      goal: profile.goal, level: profile.level, equipment: profile.equipment, language: ContentLanguage.PT, daysPerWeek: profile.daysPerWeek,
    });
  });

  it('drops duplicate and overlong generated queries', async () => {
    llm.generateJson.mockResolvedValue({ queries: [' treino em casa ', 'TREINO   EM CASA', 'x'.repeat(81), 'halteres para iniciantes'] });
    const result = await (service as unknown as { getSearchQueries: (profile: typeof profile, language: ContentLanguage) => Promise<string[]> }).getSearchQueries(profile, ContentLanguage.PT);
    expect(result).toEqual(['treino em casa', 'halteres para iniciantes']);
  });

  it('falls back to template queries when LLM generation fails', async () => {
    llm.generateJson.mockRejectedValue(new Error('offline'));
    const result = await (service as unknown as { getSearchQueries: (profile: typeof profile, language: ContentLanguage) => Promise<string[]> }).getSearchQueries(profile, ContentLanguage.PT);
    expect(result[0]).toContain('treino em casa');
    expect(result[0]).toContain('iniciante');
  });

  it('reuses a query plan younger than seven days without calling the LLM', async () => {
    videoRepo.manager.query.mockResolvedValueOnce([{ queries: ['treino em casa iniciante'] }]);
    const result = await (service as unknown as { getSearchQueries: (profile: typeof profile, language: ContentLanguage) => Promise<string[]> }).getSearchQueries(profile, ContentLanguage.PT);
    expect(result).toEqual(['treino em casa iniciante']);
    expect(llm.generateJson).not.toHaveBeenCalled();
  });

  it('skips YouTube search when every normalized query is cached', async () => {
    profileService.findForUser.mockResolvedValue(profile);
    videoRepo.manager.query.mockImplementation(async (sql: string) => {
      if (sql.includes('search_query_plans')) return [{ queries: ['  TREINO   em casa iniciante '] }];
      if (sql.includes('SELECT "executedAt"')) return [{ executedAt: new Date() }];
      return [];
    });
    videoRepo.find.mockResolvedValue([]);
    feedbackRepo.find.mockResolvedValue([]);
    const result = await service.ingestForUser(userId, ContentLanguage.PT);
    expect(result.skippedReason).toBe('all_queries_cached');
    expect(youtube.search).not.toHaveBeenCalled();
    expect(buildQueryCacheKey('treino em casa iniciante', ContentLanguage.PT)).toBe(buildQueryCacheKey('  TREINO   em casa iniciante ', ContentLanguage.PT));
  });

  it('persists feedback for an existing video and updates an existing row', async () => {
    videoRepo.findOne.mockResolvedValue(makeVideo('one'));
    const existing = { userId, videoId: 'one', rating: VideoRating.Like } as VideoFeedback;
    feedbackRepo.findOne.mockResolvedValue(existing);
    feedbackRepo.save.mockImplementation(async (row) => row);
    const dto = { rating: VideoRating.Dislike } as VideoFeedbackDto;

    await expect(service.setFeedback(userId, 'one', dto)).resolves.toEqual({
      rating: VideoRating.Dislike,
    });
    expect(feedbackRepo.create).not.toHaveBeenCalled();
    expect(feedbackRepo.save).toHaveBeenCalledWith({
      ...existing,
      rating: VideoRating.Dislike,
    });
  });

  it('rejects feedback for an unknown video', async () => {
    videoRepo.findOne.mockResolvedValue(null);

    await expect(
      service.setFeedback(userId, 'missing', { rating: VideoRating.Like }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(feedbackRepo.save).not.toHaveBeenCalled();
  });

  it('clears only the requesting user feedback for the selected video', async () => {
    await service.clearFeedback(userId, 'one');

    expect(feedbackRepo.delete).toHaveBeenCalledWith({ userId, videoId: 'one' });
  });
});
