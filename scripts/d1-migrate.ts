// D1 に、Prisma が作った SQLite のマイグレーション（prisma/migrations/sqlite）を当てる。
//
//   pnpm d1:migrate:local   … ローカルの dev の D1（.cloudflare/state の中）
//   pnpm d1:migrate:remote  … Cloudflare の D1（CLOUDFLARE_D1_DATABASE_ID。.env か環境変数）
//
// cf の D1 のコマンドは、名前や binding ではなく ID を受け取るので、ここで ID を選んで渡す
import { spawnSync } from "node:child_process";
import { LOCAL_D1_DATABASE_ID } from "../cloudflare.config.ts";
import { loadEnvFileIfExists } from "../src/lib/load-env.ts";

loadEnvFileIfExists();

const target = process.argv[2];
if (target !== "local" && target !== "remote") {
	console.error("使い方: node scripts/d1-migrate.ts <local|remote>");
	process.exit(1);
}

const databaseId =
	target === "local"
		? LOCAL_D1_DATABASE_ID
		: process.env.CLOUDFLARE_D1_DATABASE_ID;
if (!databaseId) {
	console.error(
		"CLOUDFLARE_D1_DATABASE_ID（D1 の ID）がありません。`pnpm exec cf d1 create shiftwo` で作り、.env か環境変数に書いてください",
	);
	process.exit(1);
}

const result = spawnSync(
	"pnpm",
	[
		"exec",
		"cf",
		"d1",
		"migrations",
		"apply",
		databaseId,
		...(target === "local" ? ["--local"] : []),
		"--dir",
		"prisma/migrations/sqlite",
		"--pattern",
		"prisma/migrations/sqlite/*/migration.sql",
	],
	{ stdio: "inherit" },
);
process.exit(result.status ?? 1);
