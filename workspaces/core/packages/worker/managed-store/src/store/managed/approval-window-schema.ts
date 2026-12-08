// Changing the defaults leaves every previously issued deadline in force.
export const approvalWindowMigrationSql = `
ALTER TABLE mechane.exo_wake_requests ALTER COLUMN expires_at SET DEFAULT clock_timestamp()+interval '24 hours';
ALTER TABLE mechane.review_client_pairs ALTER COLUMN expires_at SET DEFAULT clock_timestamp()+interval '24 hours';
ALTER TABLE mechane.sharing_requests ALTER COLUMN expires_at SET DEFAULT clock_timestamp()+interval '24 hours';`;
