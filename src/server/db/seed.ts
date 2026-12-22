import { sql } from "drizzle-orm";
import { createDb } from "./client";
import { settings } from "./schema";
import { seedDemoBookings } from "./seed-demo";
import { seedSalon } from "./seed-salon";
import { DEMO_USERS, seedUsers } from "./seed-users";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
if (!["localhost", "127.0.0.1", "db"].includes(new URL(url).hostname)) {
  throw new Error("Seeding is only allowed against a local database");
}

const { db, client } = createDb(url, { max: 1, onnotice: () => {} });
try {
  // `docker compose up` seeds on every start, so keep whatever is already there
  if (process.argv.includes("--if-empty") && (await db.$count(settings)) > 0) {
    console.log("✓ database already has data, nothing to seed");
    process.exit(0);
  }

  const tables = await db.execute<{ tablename: string }>(
    sql`select tablename from pg_tables where schemaname = 'public'`,
  );
  const names = tables.map((t) => `"${t.tablename}"`).join(", ");
  if (names) await db.execute(sql.raw(`truncate ${names} restart identity cascade`));

  const year = new Date().getFullYear();
  const result = await seedSalon(db, { years: [year, year + 1] });
  console.log(`✓ seeded ${result.services.length} services, ${result.staff.length} staff members`);

  const password = process.env.SEED_DEMO_PASSWORD;
  if (password) {
    await seedUsers(db, Object.fromEntries(result.staff.map((m) => [m.slug, m.id])), password);
    console.log(`✓ demo logins: ${DEMO_USERS.map((u) => `${u.email} (${u.role})`).join(", ")}, password: SEED_DEMO_PASSWORD`);
  }

  if (process.argv.includes("--demo")) {
    const demo = await seedDemoBookings(db, { services: result.services, staff: result.staff });
    console.log(`✓ ${demo.created} demo appointments (two weeks back, ten days ahead)`);
  }
} finally {
  await client.end();
  // the auth module keeps its own pool open – exit explicitly
  process.exit(0);
}
