import type { MigrationInterface, QueryRunner } from 'typeorm';

export class RemoveSeedVideos1794071000000 implements MigrationInterface {
  name = 'RemoveSeedVideos1794071000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "videos" WHERE "source" = 'seed' OR "youtubeId" IS NULL`);
    await queryRunner.query(`ALTER TABLE "videos" ALTER COLUMN "youtubeId" SET NOT NULL`);
    await queryRunner.query(`ALTER TABLE "videos" ALTER COLUMN "source" SET DEFAULT 'youtube'`);
    await queryRunner.query(`ALTER TABLE "videos" ADD CONSTRAINT "CHK_videos_source_youtube" CHECK ("source" = 'youtube')`);
  }

  async down(): Promise<void> {
    // Seed video rows were deleted permanently.
  }
}
