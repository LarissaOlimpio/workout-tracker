import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddYoutubeVideoCatalog1794070000000 implements MigrationInterface {
  name = 'AddYoutubeVideoCatalog1794070000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "videos" ALTER COLUMN "youtubeId" DROP NOT NULL`);
    await queryRunner.query(`ALTER TABLE "videos" ADD "channelTitle" character varying(255)`);
    await queryRunner.query(`ALTER TABLE "videos" ADD "thumbnailUrl" character varying(512)`);
    await queryRunner.query(`ALTER TABLE "videos" ADD "source" character varying(20) NOT NULL DEFAULT 'seed'`);
    await queryRunner.query(`ALTER TABLE "videos" ADD "fetchedAt" TIMESTAMP`);
    await queryRunner.query(`CREATE TABLE "video_query_cache" ("queryKey" character varying(500) PRIMARY KEY, "executedAt" TIMESTAMP NOT NULL)`);
    await queryRunner.query(`CREATE TABLE "video_refresh_limits" ("userId" uuid PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE, "refreshedAt" TIMESTAMP NOT NULL)`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "video_refresh_limits"`);
    await queryRunner.query(`DROP TABLE "video_query_cache"`);
    await queryRunner.query(`ALTER TABLE "videos" DROP COLUMN "fetchedAt"`);
    await queryRunner.query(`ALTER TABLE "videos" DROP COLUMN "source"`);
    await queryRunner.query(`ALTER TABLE "videos" DROP COLUMN "thumbnailUrl"`);
    await queryRunner.query(`ALTER TABLE "videos" DROP COLUMN "channelTitle"`);
  }
}
