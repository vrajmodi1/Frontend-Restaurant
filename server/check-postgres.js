import 'dotenv/config';
import pg from 'pg';

const client = new pg.Client({
  connectionString: process.env.POSTGRES_DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

try {
  await client.connect();

  const result = await client.query(`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
    ORDER BY table_name;
  `);

  console.table(result.rows);
} catch (error) {
  console.error('Database check failed:', error.message);
} finally {
  await client.end();
}
