import { DataSource } from 'typeorm';
import { CreateUsersAndChannels1775687773260 } from './migrations/1775687773260-CreateUsersAndChannels';
import { CreateAuthTokens1777579850478 } from './migrations/1777579850478-CreateAuthTokens';
import { CreateVideos1798420411982 } from './migrations/1798420411982-CreateVideos';
import {
  ALL_ENTITIES,
  createTestDataSource,
} from '../test/create-test-data-source';

const MANAGED_TABLES = [
  'channels',
  'refresh_tokens',
  'users',
  'verification_tokens',
  'videos',
];

const MANAGED_ENUMS = ['verification_tokens_type_enum', 'videos_status_enum'];

describe('Database migrations (integration)', () => {
  let dataSource: DataSource;

  async function findExistingTables(): Promise<string[]> {
    const rows = await dataSource.query<{ table_name: string }[]>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public'
         AND table_name = ANY($1::text[])
       ORDER BY table_name`,
      [MANAGED_TABLES],
    );
    return rows.map((row) => row.table_name);
  }

  async function findExistingEnums(): Promise<string[]> {
    const rows = await dataSource.query<{ typname: string }[]>(
      `SELECT typname FROM pg_type WHERE typname = ANY($1::text[]) ORDER BY typname`,
      [MANAGED_ENUMS],
    );
    return rows.map((row) => row.typname);
  }

  beforeAll(async () => {
    dataSource = createTestDataSource(ALL_ENTITIES, {
      synchronize: false,
      migrations: [
        CreateUsersAndChannels1775687773260,
        CreateAuthTokens1777579850478,
        CreateVideos1798420411982,
      ],
    });

    await dataSource.initialize();

    // One at a time: dropping linked tables together can make them block each other.
    for (const table of [...MANAGED_TABLES, 'migrations']) {
      await dataSource.query(`DROP TABLE IF EXISTS "${table}" CASCADE`);
    }
    // Dropping a table does not drop the enum type its column uses.
    for (const enumType of MANAGED_ENUMS) {
      await dataSource.query(`DROP TYPE IF EXISTS "${enumType}"`);
    }
  });

  afterAll(async () => {
    // The tests below undo migrations, leaving tables missing.
    // Re-apply so the shared DB is fully migrated when subsequent suites run.
    await dataSource.runMigrations();
    await dataSource.destroy();
  });

  it('should apply all migrations and create all tables', async () => {
    const ranMigrations = await dataSource.runMigrations();

    expect(ranMigrations).toHaveLength(3);
    expect(await findExistingTables()).toEqual(MANAGED_TABLES);
    expect(await findExistingEnums()).toEqual(MANAGED_ENUMS);
  });

  it('should revert the videos migration and keep the previous tables', async () => {
    await dataSource.undoLastMigration();

    expect(await findExistingTables()).toEqual([
      'channels',
      'refresh_tokens',
      'users',
      'verification_tokens',
    ]);
    expect(await findExistingEnums()).toEqual([
      'verification_tokens_type_enum',
    ]);
  });

  it('should revert the auth tokens migration and remove token tables', async () => {
    await dataSource.undoLastMigration();

    expect(await findExistingTables()).toEqual(['channels', 'users']);
    expect(await findExistingEnums()).toEqual([]);
  });
});
