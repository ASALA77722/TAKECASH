import path from 'node:path';
import { createEncryptedBackup, decodeBackupEncryptionKey, restoreEncryptedBackup } from './backup.mjs';
import { closeDatabase, openDatabase } from './db.mjs';
import { validateProductionConfig } from './production-config.mjs';

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const config = validateProductionConfig();
  const encryptionKey = config?.backupKey ?? decodeBackupEncryptionKey(process.env.TAKECASH_BACKUP_ENCRYPTION_KEY);

  if (command === 'create') {
    if (args.length !== 0) throw new Error('Usage: npm run backup:create');
    const backupDirectory = config?.backupDirectory ?? process.env.TAKECASH_BACKUP_DIR;
    if (!backupDirectory) throw new Error('Set TAKECASH_BACKUP_DIR before creating a backup.');
    const database = openDatabase(config?.databasePath);
    try {
      const result = await createEncryptedBackup(database, {
        backupDirectory,
        encryptionKey,
        retentionCount: config?.backupRetentionCount ?? Number(process.env.TAKECASH_BACKUP_RETENTION_COUNT ?? 14),
      });
      console.log(`Encrypted backup created: ${result.path} (schema v${result.schemaVersion}).`);
    } finally {
      closeDatabase(database);
    }
    return;
  }

  if (command === 'restore') {
    const [backupPath, targetPath, ...extra] = args;
    if (!backupPath || !targetPath || extra.length || !path.isAbsolute(backupPath) || !path.isAbsolute(targetPath)) {
      throw new Error('Usage: npm run backup:restore -- /absolute/path/to/backup.sqlite.aesgcm /absolute/path/to/new-restore.sqlite');
    }
    if (config && path.resolve(targetPath) === config.databasePath) {
      throw new Error('Restore to a new file first; the CLI will never replace the production database in place.');
    }
    const result = await restoreEncryptedBackup({ backupPath, targetPath, encryptionKey });
    console.log(`Backup restored to new file: ${result.path} (schema v${result.schemaVersion}).`);
    console.log('The existing database was not overwritten. Stop the service and follow the documented swap procedure only after verifying the restored copy.');
    return;
  }

  throw new Error('Usage: npm run backup:create | npm run backup:restore -- /absolute/backup/path /absolute/new/restore/path');
}

main().catch((error) => {
  console.error(error?.message ?? 'Backup operation failed.');
  process.exitCode = 1;
});
