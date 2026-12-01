import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { UserProfileService } from '../user/profile/user-profile.service.js';
import { VideoFeedbackDto } from './dto/video-feedback.dto.js';
import { VideoService } from './video.service.js';

@Controller()
export class VideoController {
  constructor(
    private readonly videoService: VideoService,
    private readonly userProfileService: UserProfileService,
  ) {}

  @UseGuards(JwtAuthGuard)
  @Get('users/me/recommendations')
  async getRecommendations(@Req() req: { user: { userId: string } }) {
    const profile = await this.userProfileService.findForUser(req.user.userId);
    return this.videoService.getRecommendations(req.user.userId, profile.contentLanguage);
  }

  @UseGuards(JwtAuthGuard)
  @Get('users/me/recommendations/status')
  getRecommendationStatus(@Req() req: { user: { userId: string } }) {
    return { status: this.videoService.getStatus(req.user.userId) };
  }

  @UseGuards(JwtAuthGuard)
  @Post('users/me/recommendations/refresh')
  async refresh(
    @Req() req: { user: { userId: string } },
    @Query('force') force?: string,
  ) {
    const profile = await this.userProfileService.findForUser(req.user.userId);
    return this.videoService.refresh(req.user.userId, profile.contentLanguage, force === 'true');
  }

  @UseGuards(JwtAuthGuard)
  @Put('videos/:id/feedback')
  setFeedback(
    @Req() req: { user: { userId: string } },
    @Param('id') videoId: string,
    @Body() dto: VideoFeedbackDto,
  ) {
    return this.videoService.setFeedback(req.user.userId, videoId, dto);
  }

  @UseGuards(JwtAuthGuard)
  @Delete('videos/:id/feedback')
  @HttpCode(HttpStatus.NO_CONTENT)
  clearFeedback(
    @Req() req: { user: { userId: string } },
    @Param('id') videoId: string,
  ) {
    return this.videoService.clearFeedback(req.user.userId, videoId);
  }
}
