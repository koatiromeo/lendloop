// Creates the local secrets once, then builds what n8n and Convex import.
// Everything it writes is ignored by git: .env.automation and n8n/.generated/.
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";

const ENV_FILE = ".env.automation";
const OUT = "n8n/.generated";
const secret = () => randomBytes(32).toString("hex");

if (!existsSync(ENV_FILE)) {
  writeFileSync(
    ENV_FILE,
    `CONVEX_TO_N8N_SECRET=${secret()}
N8N_TO_CONVEX_SECRET=${secret()}
N8N_ENCRYPTION_KEY=${secret()}
CONVEX_SITE_URL=http://host.docker.internal:3211
N8N_WEBHOOK_URL=http://127.0.0.1:5678/webhook/lendloop-notification
SMTP_HOST=mailpit
SMTP_PORT=1025
`,
    { mode: 0o600 },
  );
  console.log(`Created ${ENV_FILE}`);
}

const env = Object.fromEntries(
  readFileSync(ENV_FILE, "utf8")
    .split(/\r?\n/)
    .filter((line) => /^[A-Z0-9_]+=/.test(line))
    .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1).trim()]),
);
const need = (name) => {
  if (!env[name]) throw new Error(`${name} is missing in ${ENV_FILE}`);
  return env[name];
};

mkdirSync(`${OUT}/workflows`, { recursive: true });

const credentials = [
  { id: "lendloopHmacIn01", name: "LendLoop HMAC Convex to n8n", type: "crypto", data: { hmacSecret: need("CONVEX_TO_N8N_SECRET") } },
  { id: "lendloopHmacOut1", name: "LendLoop HMAC n8n to Convex", type: "crypto", data: { hmacSecret: need("N8N_TO_CONVEX_SECRET") } },
  {
    id: "lendloopSmtp0001",
    name: "LendLoop SMTP",
    type: "smtp",
    data: {
      host: need("SMTP_HOST"),
      port: Number(need("SMTP_PORT")),
      user: env.SMTP_USER ?? "",
      password: env.SMTP_PASSWORD ?? "",
      secure: env.SMTP_SECURE === "true",
      disableStartTls: env.SMTP_SECURE !== "true",
    },
  },
];
writeFileSync(`${OUT}/credentials.json`, JSON.stringify(credentials), { mode: 0o600 });

for (const file of readdirSync("n8n/workflows")) {
  const workflow = readFileSync(`n8n/workflows/${file}`, "utf8");
  writeFileSync(`${OUT}/workflows/${file}`, workflow.replaceAll("__CONVEX_SITE_URL__", need("CONVEX_SITE_URL")));
}

const forConvex = ["CONVEX_TO_N8N_SECRET", "N8N_TO_CONVEX_SECRET", "N8N_WEBHOOK_URL"];
writeFileSync(`${OUT}/convex.env`, forConvex.map((name) => `${name}=${need(name)}\n`).join(""), { mode: 0o600 });
console.log(`Wrote ${OUT}/ (credentials, workflows, convex.env)`);
