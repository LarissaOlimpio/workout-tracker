import { Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../user.entity.js';
import { UserProfileDto } from './dto/user-profile.dto.js';
import { UserProfileResponseDto } from './dto/user-profile-response.dto.js';
import { UserProfile } from './user-profile.entity.js';
import { Measurement } from '../../measurement/measurement.entity.js';
import { ContentLanguage } from './types/user-profile.enums.js';

@Injectable()
export class UserProfileService {
  private readonly logger = new Logger(UserProfileService.name);
  constructor(
    @InjectRepository(UserProfile)
    private readonly profileRepo: Repository<UserProfile>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(Measurement)
    private readonly measurementRepo: Repository<Measurement>,
    @Optional() private readonly moduleRef?: ModuleRef,
  ) {}

  async findForUser(userId: string): Promise<UserProfileResponseDto> {
    const profile = await this.profileRepo.findOne({ where: { userId } });
    if (!profile) {
      throw new NotFoundException('User profile not found');
    }
    return this.toResponse(profile);
  }

  async replaceForUser(
    userId: string,
    dto: UserProfileDto,
  ): Promise<UserProfileResponseDto> {
    const contentLanguage = dto.contentLanguage ?? ContentLanguage.PT;
    const user = await this.userRepo.findOne({
      where: { id: userId },
      select: { id: true },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const previous = await this.profileRepo.findOne({ where: { userId } });
    const profileChanged = !previous || previous.goal !== dto.goal || previous.level !== dto.level ||
      previous.contentLanguage !== contentLanguage ||
      [...previous.equipment].sort().join(',') !== [...dto.equipment].sort().join(',');
    const profile =
      previous ??
      this.profileRepo.create({ userId, user });

    Object.assign(profile, {
      goal: dto.goal,
      level: dto.level,
      contentLanguage,
      daysPerWeek: dto.daysPerWeek,
      equipment: [...dto.equipment],
      weightKg: dto.weightKg,
      targetWeightKg: dto.targetWeightKg ?? null,
      heightCm: dto.heightCm,
      chestCm: dto.chestCm ?? null,
      waistCm: dto.waistCm ?? null,
      hipCm: dto.hipCm ?? null,
      birthDate: dto.birthDate.toISOString().slice(0, 10),
    });

    const savedProfile = await this.profileRepo.save(profile);
    await this.syncLatestMeasurement(savedProfile);
    if (profileChanged) {
      this.logger.log(`Profile-save ingestion trigger fired for user ${userId}`);
      try {
        const videos = this.moduleRef?.get<{ ingestForUser(id: string, language: ContentLanguage): Promise<unknown> }>(
          'VideoService', { strict: false },
        );
        if (videos) void videos.ingestForUser(userId, contentLanguage).catch((error: unknown) => {
          const message = error instanceof Error
            ? error.message.replace(/https?:\/\/\S+/gi, '[request URL redacted]').replace(/AIza[\w-]+/g, '[key redacted]')
            : String(error);
          const status = (error as { response?: { status?: number }; status?: number })?.response?.status ?? (error as { status?: number })?.status;
          this.logger.error(`Profile video ingestion failed: ${message}; HTTP status=${status ?? 'unknown'}`);
        });
        else this.logger.warn(`Profile-save ingestion skipped for user ${userId}: VideoService unavailable`);
      } catch {
        this.logger.warn('Video ingestion service unavailable; profile saved without ingestion');
      }
    } else {
      this.logger.log(`Profile-save ingestion skipped for user ${userId}: goal, level, equipment, and content language unchanged`);
    }
    return this.toResponse(savedProfile);
  }

  private toResponse(profile: UserProfile): UserProfileResponseDto {
    return {
      goal: profile.goal,
      level: profile.level,
      contentLanguage: profile.contentLanguage ?? ContentLanguage.PT,
      daysPerWeek: profile.daysPerWeek,
      equipment: [...profile.equipment],
      weightKg: profile.weightKg,
      targetWeightKg: profile.targetWeightKg,
      heightCm: profile.heightCm,
      chestCm: profile.chestCm,
      waistCm: profile.waistCm,
      hipCm: profile.hipCm,
      birthDate: profile.birthDate,
    };
  }

  private async syncLatestMeasurement(profile: UserProfile): Promise<void> {
    const latest = await this.measurementRepo.findOne({
      where: { userId: profile.userId },
      order: { measuredAt: 'DESC' },
    });
    if (
      latest &&
      latest.weightKg === profile.weightKg &&
      latest.chestCm === profile.chestCm &&
      latest.waistCm === profile.waistCm &&
      latest.hipCm === profile.hipCm
    ) {
      return;
    }

    const measuredAt = new Date().toISOString().slice(0, 10);
    const todayMeasurement =
      (await this.measurementRepo.findOne({
        where: { userId: profile.userId, measuredAt },
      })) ??
      this.measurementRepo.create({ userId: profile.userId, measuredAt });
    Object.assign(todayMeasurement, {
      weightKg: profile.weightKg,
      chestCm: profile.chestCm,
      waistCm: profile.waistCm,
      hipCm: profile.hipCm,
    });
    await this.measurementRepo.save(todayMeasurement);
  }
}
