export function activateGeneration(database: { run(sql: string): void }): void {
  database.run('supersede the previous generation and activate the completed replacement');
}
