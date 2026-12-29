// Usage: infisical run --env=dev -- npx tsx scripts/seed-projects.ts
import { randomUUID } from 'crypto';
import { closeDb, execute, queryRows } from '../src/app/lib/mariadb-client';
import { projects } from '../src/data/projects';

async function run() {
  try {
    console.log(`Read ${projects.length} projects from local projects file.`);
    
    // 1. Delete the placeholder/generic projects from the previous step to clean up
    const placeholders = [
      'E-commerce Platform',
      'Task Management App',
      'AI-Powered Chatbot',
      'Fitness Tracking Mobile App'
    ];
    
    console.log('Cleaning up old placeholder projects from database...');
    for (const title of placeholders) {
      await execute('DELETE FROM `projects` WHERE `title` = ?', [title]);
    }
    
    // 2. Insert or update the new real desktop projects
    for (const proj of projects) {
      console.log(`Processing project: "${proj.name}"...`);
      
      const existing = await queryRows('SELECT `id` FROM `projects` WHERE `title` = ?', [proj.name], 'primary');
      
      const category = proj.name.includes("Oracle") || proj.name.includes("OCI") ? "Oracle & Cloud Infrastructure"
                       : proj.name.includes("master-data") || proj.name.includes("MDM") ? "Database & Enterprise"
                       : proj.name.includes("ETL") || proj.name.includes("ELT") ? "Data Engineering"
                       : proj.name.includes("Lab") || proj.name.includes("DevOps") ? "DevOps & Infrastructure"
                       : proj.name.includes("widget") || proj.name === "note-app" ? "Mobile App"
                       : "Full Stack App";
                       
      const solutionText = proj.solutions.join('\n');
      
      // Select appropriate image path or defaults
      const imagePath = proj.imagePath;
      const isFeatured = proj.name.includes("Oracle") || proj.name.includes("master-data") || proj.name.includes("ETL") || proj.name.includes("e-commerce");

      if (existing.length > 0) {
        console.log(`Project "${proj.name}" already exists. Updating...`);
        await execute(
          `UPDATE \`projects\`
           SET \`category\` = ?, \`overview\` = ?, \`tech_stack\` = ?, \`key_features\` = ?,
               \`challenges\` = ?, \`solution\` = ?, \`github_link\` = ?, \`demo_link\` = ?,
               \`image_path\` = ?, \`is_featured\` = ?
           WHERE \`title\` = ?`,
          [
            category,
            proj.overview,
            JSON.stringify(proj.technologies),
            JSON.stringify(proj.keyFeatures),
            JSON.stringify(proj.challenges),
            solutionText,
            proj.githubLink,
            proj.demoLink,
            imagePath,
            isFeatured,
            proj.name
          ]
        );
      } else {
        console.log(`Inserting new project "${proj.name}"...`);
        await execute(
          `INSERT INTO \`projects\`
           (\`id\`, \`title\`, \`category\`, \`overview\`, \`tech_stack\`, \`key_features\`, \`challenges\`, \`solution\`, \`github_link\`, \`demo_link\`, \`image_path\`, \`is_featured\`)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            randomUUID(),
            proj.name,
            category,
            proj.overview,
            JSON.stringify(proj.technologies),
            JSON.stringify(proj.keyFeatures),
            JSON.stringify(proj.challenges),
            solutionText,
            proj.githubLink,
            proj.demoLink,
            imagePath,
            isFeatured
          ]
        );
      }
    }
    console.log('Database project seeding completed successfully!');
  } catch (err) {
    console.error('Error seeding database:', err);
  } finally {
    await closeDb();
  }
}

run();
