/** One line of `npm run db:apply-migrations -- --status --json` (storage template ADR 011). */
export type StorageMigrationStatus = {
  database: string;
  exists: boolean;
  tracking: boolean;
  applied: string[];
  pending: string[];
};
