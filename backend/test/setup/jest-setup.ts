import { resetDb, closeDb } from './db';
import { BACKEND_SECRET } from './backend-secret';

process.env.BACKEND_SECRET = BACKEND_SECRET;

afterEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await closeDb();
});
