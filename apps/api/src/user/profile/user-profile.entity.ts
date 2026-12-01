import { Column, Entity, JoinColumn, OneToOne, PrimaryColumn } from 'typeorm';
import { User } from '../user.entity.js';
import {
  ProfileEquipment,
  ProfileGoal,
  ProfileLevel,
  ContentLanguage,
} from './types/user-profile.enums.js';

@Entity('user_profiles')
export class UserProfile {
  @PrimaryColumn('uuid')
  userId!: string;

  @OneToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user!: User;

  @Column({
    type: 'enum',
    enum: ProfileGoal,
    enumName: 'user_profiles_goal_enum',
  })
  goal!: ProfileGoal;

  @Column({
    type: 'enum',
    enum: ProfileLevel,
    enumName: 'user_profiles_level_enum',
  })
  level!: ProfileLevel;

  @Column({ type: 'varchar', length: 2, default: 'pt' })
  contentLanguage!: ContentLanguage;

  @Column({ type: 'integer' })
  daysPerWeek!: number;

  @Column({
    type: 'enum',
    enum: ProfileEquipment,
    enumName: 'user_profiles_equipment_enum',
    array: true,
  })
  equipment!: ProfileEquipment[];

  @Column({ type: 'double precision' })
  weightKg!: number;

  @Column({ type: 'double precision', nullable: true })
  targetWeightKg!: number | null;

  @Column({ type: 'double precision' })
  heightCm!: number;

  @Column({ type: 'double precision', nullable: true })
  chestCm!: number | null;

  @Column({ type: 'double precision', nullable: true })
  waistCm!: number | null;

  @Column({ type: 'double precision', nullable: true })
  hipCm!: number | null;

  @Column({ type: 'date' })
  birthDate!: string;
}
