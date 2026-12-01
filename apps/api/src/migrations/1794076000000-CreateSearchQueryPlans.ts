import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateSearchQueryPlans1794076000000 implements MigrationInterface {
  name = 'CreateSearchQueryPlans1794076000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "search_query_plans" ("profile_hash" character varying NOT NULL, "language" character varying NOT NULL, "queries" jsonb NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_search_query_plans_profile_language" UNIQUE ("profile_hash", "language"))`);
  }

  async down(): Promise<void> {
    // Keep saved query plans on rollback.
  }
}
