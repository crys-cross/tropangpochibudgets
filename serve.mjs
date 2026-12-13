// `node serve.mjs` — the CLAUDE.md entry point. Starts the embedded dev database (if it is not
// already running) and the Next.js dev server on http://localhost:3000.
import { spawn } from "node:child_process";
import net from "node:net";

const isOpen = (port) =>
  new Promise((resolve) => {
    const s = net.connect(port, "127.0.0.1", () => (s.end(), resolve(true)));
    s.on("error", () => resolve(false));
  });

const children = [];
const run = (cmd, args) => {
  const child = spawn(cmd, args, { stdio: "inherit", shell: false });
  children.push(child);
  return child;
};

if (await isOpen(3000)) {
  console.log("Something is already serving http://localhost:3000 — not starting a second instance.");
  process.exit(0);
}

if (!(await isOpen(54329))) {
  run(process.execPath, ["scripts/dev-db.mjs"]);
  for (let i = 0; i < 60 && !(await isOpen(54329)); i++) await new Promise((r) => setTimeout(r, 500));
}

run("npx", ["next", "dev", "--port", "3000"]);

const stop = () => {
  for (const c of children) c.kill("SIGINT");
  setTimeout(() => process.exit(0), 1500);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
