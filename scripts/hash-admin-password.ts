// Usage: infisical run --env=<dev|staging|prod> -- npx tsx scripts/hash-admin-password.ts <email> <password>
async function main() {
  const email = process.argv[2];
  const password = process.argv[3];
  if (!email || !password) {
    console.error('Usage: infisical run --env=dev -- npx tsx scripts/hash-admin-password.ts <email> <password>');
    process.exit(1);
  }

  const { hashPassword } = await import('../src/app/lib/auth-utils');
  const { execute, closeDb } = await import('../src/app/lib/mariadb-client');
  try {
    const hash = hashPassword(password);
    const result = await execute('UPDATE `admin_emails` SET `password_hash` = ? WHERE `email` = ?', [hash, email]);
    if (result.affectedRows === 0) {
      console.error(`No admin_emails row for ${email}`);
      process.exitCode = 1;
    } else {
      console.log(`Password hash successfully set for ${email}`);
    }
  } catch (error) {
    console.error('Failed to hash and update password:', error);
    process.exitCode = 1;
  } finally {
    await closeDb();
  }
}

main();
