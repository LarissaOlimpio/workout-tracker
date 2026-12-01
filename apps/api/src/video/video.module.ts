import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserModule } from '../user/user.module.js';
import { VideoController } from './video.controller.js';
import { VideoFeedback } from './video-feedback.entity.js';
import { Video } from './video.entity.js';
import { VideoService } from './video.service.js';
import { YoutubeService } from './youtube/youtube.service.js';
import { LlmModule } from '../llm/llm.module.js';
import { RankingService } from './ranking.service.js';
import { UserVideoRecommendation } from './user-video-recommendation.entity.js';

@Module({
  imports: [UserModule, LlmModule, TypeOrmModule.forFeature([Video, VideoFeedback, UserVideoRecommendation])],
  controllers: [VideoController],
  providers: [
    VideoService,
    YoutubeService,
    RankingService,
    { provide: 'VideoService', useExisting: VideoService },
  ],
})
export class VideoModule {}
