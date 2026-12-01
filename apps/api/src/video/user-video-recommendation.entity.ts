import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique } from 'typeorm';
import { User } from '../user/user.entity.js';
import { Video } from './video.entity.js';

@Entity('user_video_recommendations')
@Unique('UQ_user_video_recommendations_user_video', ['userId', 'videoId'])
export class UserVideoRecommendation {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user!: User;

  @Column({ type: 'uuid' })
  videoId!: string;

  @ManyToOne(() => Video, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'videoId' })
  video!: Video;

  @Column({ type: 'integer' })
  position!: number;

  @Column({ type: 'text' })
  reason!: string;

  @Column({ type: 'varchar', length: 2 })
  language!: string;

  @Column({ type: 'varchar', length: 64 })
  profileHash!: string;

  @Column({ type: 'timestamptz' })
  rankedAt!: Date;
}
