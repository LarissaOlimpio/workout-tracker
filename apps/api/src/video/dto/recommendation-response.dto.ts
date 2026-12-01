import { VideoRating } from '../types/video-rating.enum.js';

export class RecommendationResponseDto {
  videos!: {
    id: string;
    youtubeId: string | null;
    title: string;
    channel: string;
    channelTitle: string | null;
    durationSeconds: number;
    thumbnailUrl: string | null;
    myFeedback: VideoRating | null;
    reason: string | null;
  }[];
}
