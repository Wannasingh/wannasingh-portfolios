// Usage: infisical run --env=dev -- npx tsx scripts/add-oci-skills.ts
import { randomUUID } from 'crypto';
import { closeDb, execute, queryRows } from '../src/app/lib/mariadb-client';

async function run() {
  try {
    console.log('Seeding OCI / Oracle specific skills...');
    
    const dbCategoryId = '9a8c7b6c-1122-3344-5566-778899aabbcc'; // Database & Oracle
    
    const ociSkills = [
      { name: 'OCI Infrastructure', icon_key: 'SiOracle', display_order: 5 },
      { name: 'OCI Virtual Cloud Network (VCN)', icon_key: 'SiShield', display_order: 6 },
      { name: 'Oracle DB Migration', icon_key: 'SiOracle', display_order: 7 },
      { name: 'OCI Autonomous Database', icon_key: 'SiOracle', display_order: 8 }
    ];
    
    for (const skill of ociSkills) {
      console.log(`Checking skill: "${skill.name}"...`);
      const existing = await queryRows(
        'SELECT `id` FROM `skills` WHERE `name` = ? AND `category_id` = ?',
        [skill.name, dbCategoryId],
        'primary'
      );

      if (existing.length > 0) {
        console.log(`Skill "${skill.name}" already exists. Updating order...`);
        await execute('UPDATE `skills` SET `display_order` = ? WHERE `id` = ?', [
          skill.display_order,
          existing[0].id,
        ]);
      } else {
        console.log(`Inserting new skill "${skill.name}"...`);
        await execute(
          'INSERT INTO `skills` (`id`, `name`, `icon_key`, `category_id`, `display_order`) VALUES (?, ?, ?, ?, ?)',
          [randomUUID(), skill.name, skill.icon_key, dbCategoryId, skill.display_order]
        );
      }
    }
    
    console.log('OCI / Oracle skills successfully seeded!');
  } catch (err) {
    console.error('Error seeding OCI skills:', err);
  } finally {
    await closeDb();
  }
}

run();
