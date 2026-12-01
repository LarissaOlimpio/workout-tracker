import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateUserVideoRecommendations1794074000000 implements MigrationInterface {
  name = 'CreateUserVideoRecommendations1794074000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "user_video_recommendations" (
      "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
      "userId" uuid NOT NULL,
      "videoId" uuid NOT NULL,
      "position" integer NOT NULL,
      "reason" text NOT NULL,
      "language" character varying(2) NOT NULL,
      "profileHash" character varying(64) NOT NULL,
      "rankedAt" TIMESTAMP WITH TIME ZONE NOT NULL,
      CONSTRAINT "PK_user_video_recommendations_id" PRIMARY KEY ("id"),
      CONSTRAINT "UQ_user_video_recommendations_user_video" UNIQUE ("userId", "videoId"),
      CONSTRAINT "FK_user_video_recommendations_user" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE,
      CONSTRAINT "FK_user_video_recommendations_video" FOREIGN KEY ("videoId") REFERENCES "videos"("id") ON DELETE CASCADE
    )`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "user_video_recommendations"');
  }
}
