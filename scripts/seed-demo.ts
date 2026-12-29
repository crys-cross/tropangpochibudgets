// LOCAL DEMO ONLY. Creates sample members and requests so the UI has something to show.
// Passwords are random, printed once to this terminal, and never written to disk.
//   npm run demo:seed               -> members must change password at first login
//   npm run demo:seed -- --skip-password-change   -> convenient for local screenshots
import { randomBytes, randomUUID } from "node:crypto";
import { parseArgs } from "./_env";
import { getConfig } from "@/server/config";
import { getPool } from "@/server/db";
import { hashPassword } from "@/server/auth/password";
import { cancelRequest, createRequest } from "@/server/services/requests";
import { createGroup, inviteMember } from "@/server/services/groups";
import { recordPayment } from "@/server/services/payments";
import type { CreateRequestInput } from "@/server/validation";

const members = [
  { login: "mika", name: "Mika" },
  { login: "jun", name: "Jun" },
  { login: "bea", name: "Bea" },
  { login: "paolo", name: "Paolo" },
  { login: "carla", name: "Carla" },
  { login: "tester", name: "Test User" },
];

function shiftDate(days: number): string {
  const tz = getConfig().timezone;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const [y, m, d] = today.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10);
}

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("Refusing to seed demo data in production.");
  const args = parseArgs();
  const mustChange = args["skip-password-change"] !== "true";
  const pool = getPool();

  const existing = await pool.query(`SELECT 1 FROM users LIMIT 1`);
  if (existing.rowCount && args.force !== "true") throw new Error("Users already exist. Demo seeding only runs on an empty database.");

  const ids: Record<string, string> = {};
  console.log("\nDemo members (shown once):");
  for (const m of members) {
    const password = randomBytes(15).toString("base64url");
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO users (login_name, display_name, password_hash, must_change_password) VALUES ($1, $2, $3, $4) RETURNING id`,
      [m.login, m.name, await hashPassword(password), mustChange],
    );
    ids[m.login] = rows[0]!.id;
    console.log(`  ${m.login.padEnd(6)} ${password}`);
  }

  const peso = (n: string) => n.replace(".", "");
  const { group } = await createGroup(ids.mika!, "Example Barkada", randomUUID());
  for (const m of members.slice(1)) await inviteMember(ids.mika!, group.id, m.login);
  await createGroup(ids.mika!, "Example Beach Trip", randomUUID());

  const make = async (creator: string, input: CreateRequestInput) => (await createRequest(ids[creator]!, group.id, input, randomUUID())).id;
  const share = async (requestId: string, login: string) => {
    const { rows } = await pool.query<{ id: string; allocated_amount_minor: string }>(
      `SELECT id, allocated_amount_minor FROM request_allocations WHERE request_id = $1 AND user_id = $2`,
      [requestId, ids[login]],
    );
    return rows[0]!;
  };
  const pay = async (requestId: string, login: string, amount?: string) => {
    const s = await share(requestId, login);
    await recordPayment(ids[login]!, s.id, amount ? peso(amount) : s.allocated_amount_minor, randomUUID());
  };
  const everyone = (logins: string[]) => logins.map((l) => ids[l]!);

  const dinner = await make("jun", {
    payName: "Friday dinner at the grill house",
    description: "Pork BBQ, sisig, two pitchers of iced tea. Tip included.",
    dueDate: shiftDate(5),
    totalAmountMinor: peso("2450.00"),
    splitMode: "even",
    participantIds: everyone(["mika", "jun", "bea", "paolo"]),
  });
  await pay(dinner, "jun");
  await pay(dinner, "bea", "300.00");

  const power = await make("mika", {
    payName: "Condo electric bill, October",
    description: "Statement for Oct 1–31. Aircon share is bigger for the two bedrooms.",
    dueDate: shiftDate(12),
    totalAmountMinor: peso("3860.75"),
    splitMode: "custom",
    allocations: [
      { userId: ids.mika!, amountMinor: peso("1600.25") },
      { userId: ids.carla!, amountMinor: peso("1460.50") },
      { userId: ids.paolo!, amountMinor: peso("800.00") },
    ],
  });
  await pay(power, "carla");

  await make("bea", {
    payName: "Streaming plan, November",
    description: "",
    dueDate: shiftDate(0),
    totalAmountMinor: peso("549.00"),
    splitMode: "even",
    participantIds: everyone(["mika", "bea", "carla"]),
  });

  const van = await make("paolo", {
    payName: "Beach trip van rental",
    description: "Two-day van with driver to La Union. Gas and toll were paid separately by Paolo.",
    dueDate: shiftDate(-5),
    totalAmountMinor: peso("9000.00"),
    splitMode: "even",
    participantIds: everyone(["mika", "jun", "bea", "paolo", "carla"]),
  });
  await pay(van, "paolo");
  await pay(van, "jun");
  await pay(van, "mika", "1000.00");

  await make("carla", {
    payName: "Grocery run for movie night",
    description: "Chips, ice cream, and the good popcorn.",
    dueDate: shiftDate(-11),
    totalAmountMinor: peso("1275.50"),
    splitMode: "even",
    participantIds: everyone(["mika", "jun", "carla"]),
  });

  const cake = await make("mika", {
    payName: "Birthday cake for Bea",
    description: "Ube cake with her name on it. Don't tell her.",
    dueDate: shiftDate(-3),
    totalAmountMinor: peso("1200.00"),
    splitMode: "even",
    participantIds: everyone(["mika", "jun", "paolo", "carla"]),
  });
  for (const l of ["mika", "jun", "paolo", "carla"]) await pay(cake, l);

  const router = await make("jun", {
    payName: "Wi-Fi router replacement",
    description: "The old one finally gave up.",
    dueDate: shiftDate(2),
    totalAmountMinor: peso("2999.99"),
    splitMode: "even",
    participantIds: everyone(["mika", "jun", "bea"]),
  });
  for (const l of ["bea", "jun", "mika"]) await pay(router, l);

  const karaoke = await make("bea", {
    payName: "Karaoke night",
    description: "Moved to next month.",
    dueDate: shiftDate(9),
    totalAmountMinor: peso("1800.00"),
    splitMode: "even",
    participantIds: everyone(["mika", "jun", "bea"]),
  });
  await cancelRequest(ids.bea!, karaoke);

  console.log("\nSeeded 2 groups and 8 sample requests.", mustChange ? "Members must change password at first login." : "");
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => getPool().end());
