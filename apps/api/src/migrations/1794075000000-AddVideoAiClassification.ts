import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddVideoAiClassification1794075000000 implements MigrationInterface {
  name = 'AddVideoAiClassification1794075000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "videos" ADD "isWorkout" boolean`);
    await queryRunner.query(`ALTER TABLE "videos" ADD "aiEquipment" text array`);
    await queryRunner.query(`ALTER TABLE "videos" ADD "aiLevel" character varying`);
    await queryRunner.query(`ALTER TABLE "videos" ADD "aiFocus" text array`);
    await queryRunner.query(`ALTER TABLE "videos" ADD "aiClassifiedAt" TIMESTAMP WITH TIME ZONE`);
  }

  async down(): Promise<void> {
    // Classification data is retained on rollback.
  }
}
