import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddVideoDescriptions1794073000000 implements MigrationInterface {
  name = 'AddVideoDescriptions1794073000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "videos" ADD "description" text');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "videos" DROP COLUMN "description"');
  }
}
