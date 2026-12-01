import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddVideoContentLanguages1794072000000 implements MigrationInterface {
  name = 'AddVideoContentLanguages1794072000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "user_profiles" ADD "contentLanguage" character varying(2) NOT NULL DEFAULT 'pt'`);
    await queryRunner.query(`ALTER TABLE "videos" ADD "language" character varying(2)`);
    await queryRunner.query(`ALTER TABLE "video_query_cache" ADD "language" character varying(2) NOT NULL DEFAULT 'pt'`);
    await queryRunner.query(`ALTER TABLE "video_query_cache" DROP CONSTRAINT "video_query_cache_pkey"`);
    await queryRunner.query(`ALTER TABLE "video_query_cache" ADD CONSTRAINT "PK_video_query_cache_queryKey_language" PRIMARY KEY ("queryKey", "language")`);
  }

  async down(): Promise<void> {
    // Keep language metadata and cache keys intact on rollback.
  }
}
