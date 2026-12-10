import { createAdminUser } from './auth.mjs';
import { openDatabase, closeDatabase } from './db.mjs';

const { TAKECASH_ADMIN_EMAIL: email, TAKECASH_ADMIN_PASSWORD: password, TAKECASH_ADMIN_PSEUDONYM: pseudonym } = process.env;
if (!email || !password) {
  console.error('Set TAKECASH_ADMIN_EMAIL and TAKECASH_ADMIN_PASSWORD via a local secret manager or a protected environment file. Do not pass passwords as command-line arguments.');
  process.exitCode = 2;
} else {
  const database = openDatabase();
  try {
    const user = await createAdminUser(database, { email, password, pseudonym: pseudonym || null });
    console.log(`Administrator account created: ${user.email} (${user.id}).`);
    console.log('The password is stored as a salted scrypt hash; the CLI does not print credentials.');
  } catch (error) {
    console.error(error?.message ?? 'Unable to create the administrator account.');
    process.exitCode = 1;
  } finally {
    closeDatabase(database);
  }
}
