import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateVideosAndFeedback1793982000000
  implements MigrationInterface
{
  name = 'CreateVideosAndFeedback1793982000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."video_feedback_rating_enum" AS ENUM('like', 'dislike')`,
    );
    await queryRunner.query(
      `CREATE TABLE "videos" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "youtubeId" character varying(20) NOT NULL,
        "title" character varying(255) NOT NULL,
        "channel" character varying(255) NOT NULL,
        "durationSeconds" integer NOT NULL,
        "goals" "public"."user_profiles_goal_enum" array NOT NULL,
        "levels" "public"."user_profiles_level_enum" array NOT NULL,
        "equipment" "public"."user_profiles_equipment_enum" array NOT NULL,
        CONSTRAINT "PK_videos_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_videos_youtubeId" UNIQUE ("youtubeId")
      )`,
    );
    await queryRunner.query(
      `CREATE TABLE "video_feedback" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "userId" uuid NOT NULL,
        "videoId" uuid NOT NULL,
        "rating" "public"."video_feedback_rating_enum" NOT NULL,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_video_feedback_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_video_feedback_user_video" UNIQUE ("userId", "videoId"),
        CONSTRAINT "FK_video_feedback_user" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_video_feedback_video" FOREIGN KEY ("videoId") REFERENCES "videos"("id") ON DELETE CASCADE
      )`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "video_feedback"`);
    await queryRunner.query(`DROP TABLE "videos"`);
    await queryRunner.query(
      `DROP TYPE "public"."video_feedback_rating_enum"`,
    );
  }
}
