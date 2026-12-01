import {
  Column,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';
import {
  ProfileEquipment,
  ProfileGoal,
  ProfileLevel,
  ContentLanguage,
} from '../user/profile/types/user-profile.enums.js';

@Entity('videos')
export class Video {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 20, unique: true })
  youtubeId!: string;

  @Column({ type: 'varchar', length: 255 })
  title!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ type: 'varchar', length: 255 })
  channel!: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  channelTitle!: string | null;

  @Column({ type: 'integer' })
  durationSeconds!: number;

  @Column({ type: 'varchar', length: 512, nullable: true })
  thumbnailUrl!: string | null;

  @Column({ type: 'varchar', length: 20, default: 'youtube' })
  source!: 'youtube';

  @Column({ type: 'varchar', length: 2, nullable: true })
  language!: ContentLanguage | null;

  @Column({ type: 'boolean', nullable: true })
  isWorkout!: boolean | null;

  @Column({ type: 'text', array: true, nullable: true })
  aiEquipment!: string[] | null;

  @Column({ type: 'varchar', nullable: true })
  aiLevel!: string | null;

  @Column({ type: 'text', array: true, nullable: true })
  aiFocus!: string[] | null;

  @Column({ type: 'timestamptz', nullable: true })
  aiClassifiedAt!: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  fetchedAt!: Date | null;

  @Column({
    type: 'enum',
    enum: ProfileGoal,
    enumName: 'user_profiles_goal_enum',
    array: true,
  })
  goals!: ProfileGoal[];

  @Column({
    type: 'enum',
    enum: ProfileLevel,
    enumName: 'user_profiles_level_enum',
    array: true,
  })
  levels!: ProfileLevel[];

  @Column({
    type: 'enum',
    enum: ProfileEquipment,
    enumName: 'user_profiles_equipment_enum',
    array: true,
  })
  equipment!: ProfileEquipment[];
}
