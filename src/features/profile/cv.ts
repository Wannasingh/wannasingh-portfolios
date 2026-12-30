// Static CV content shown on About (not yet stored in the database).

export const LANGUAGES: Array<[name: string, level: string]> = [
  ["English", "Fluent / Business"],
  ["Thai", "Native"],
];

export const INTERESTS = [
  "Database Tuning & Architecture",
  "Technical Writing & Documentation",
  "Open-Source Systems",
  "Gym & Strength Training",
  "Traveling & Photography",
];

export const SKILLS: Array<[skill: string, level: string]> = [
  ["Oracle 19c/21c Database Administration", "Advanced"],
  ["SQL & PL/SQL Query Optimization", "Advanced"],
  ["Database Partitioning & Design", "Advanced"],
  ["RMAN Backup & Restore Operations", "Advanced"],
  ["Oracle Data Guard Configurations", "Advanced"],
  ["Oracle Cloud Infrastructure (OCI) Services", "Advanced"],
  ["React & Next.js Frameworks", "Intermediate"],
  ["TypeScript & modern ES6+ JS", "Intermediate"],
  ["Node.js API Development", "Intermediate"],
  ["PostgreSQL & Redis Caching", "Intermediate"],
  ["Docker Container Management", "Intermediate"],
  ["CI/CD Pipeline Configurations", "Intermediate"],
];

export const TOOLS: Array<[tool: string, kind: string, level: string]> = [
  ["Oracle SQL Developer", "Database", "Advanced"],
  ["PL/SQL Developer", "Database", "Advanced"],
  ["OCI Cloud Console & CLI", "Cloud", "Advanced"],
  ["VS Code & Git", "Editor", "Advanced"],
  ["Docker Desktop", "Containers", "Intermediate"],
  ["Figma", "Design", "Intermediate"],
  ["Postman / REST Client", "API", "Intermediate"],
];

/** What I work with, shown on the landing page and by `cat stack.txt`. */
export const STACK = ["Rust · axum", "TypeScript · Next.js", "MariaDB · Oracle", "Redis · RabbitMQ", "Docker · Jenkins"];

export const DEFAULT_SERVICES = ["Full-stack apps", "Database design", "Performance tuning"];
