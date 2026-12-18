// Cloudflare Workers の設定（pnpm dev:cloudflare / build:cloudflare / deploy:cloudflare で使う）。
// 自分のアカウントで動かすときは name と BETTER_AUTH_URL・MAIL_FROM などを直す。
// D1 と R2 は ID を渡さなければ、はじめての deploy で cf が作る（dev ではローカルに作る）。詳しくは README の「Cloudflare で動かす」
import { bindings, defineConfig, exports } from "cf/config";

// build に入れる DB（vite.config.ts と同じ環境変数で選ぶ）。sqlite は D1、postgresql は Hyperdrive
const usePostgres = process.env.CLOUDFLARE_DATABASE === "postgresql";

/**
 * ローカルの dev で使う D1 の ID（ローカルの状態は .cloudflare/state に作られる）。
 * cf の D1 のコマンドは ID しか受け付けないので、ローカルでも決まった ID にしておく（scripts/d1-migrate.ts も使う）
 */
export const LOCAL_D1_DATABASE_ID = "00000000-0000-4000-8000-000000000001";

export default defineConfig(({ mode }) => {
	// Hyperdrive の ID（`pnpm exec cf hyperdrive create` で作ったもの）。
	// ローカルの dev では使わず、CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE の Postgres につなぐ
	// Hyperdrive の ID が無いと止めるのは、deploy する build（production）のときだけ。
	// dev は development、cf の D1 などのコマンドは mode なしで、この設定を読む
	const local = mode === "development";
	const deploying = mode === "production";
	const hyperdriveId = process.env.CLOUDFLARE_HYPERDRIVE_ID;
	if (usePostgres && !hyperdriveId && deploying) {
		throw new Error(
			"CLOUDFLARE_DATABASE=postgresql のときは CLOUDFLARE_HYPERDRIVE_ID（Hyperdrive の ID）が要ります",
		);
	}
	// D1 の ID。書かなければ、はじめての deploy で cf が作る（作られた ID は `pnpm exec cf d1 list` でわかる）。
	// マイグレーションを当てる（pnpm d1:migrate:remote）には、その ID を CLOUDFLARE_D1_DATABASE_ID に書く。
	// ローカルの dev では、決まった ID でローカルに作る
	const d1DatabaseId = local
		? LOCAL_D1_DATABASE_ID
		: process.env.CLOUDFLARE_D1_DATABASE_ID;

	return {
		worker: {
			name: "shiftwo",
			entrypoint: "./src/server.ts",
			compatibilityDate: "2026-11-08",
			// AsyncLocalStorage（リクエストごとの DB の接続）と process.env に要る
			compatibilityFlags: ["nodejs_compat"],
			observability: { enabled: true },
			// 同時編集：シフトの変更を、同じ画面を見ている人に WebSocket で配る（チャンネルごとに 1 つ）
			exports: {
				ShiftBoardRoom: exports.durableObject({ storage: "sqlite" }),
			},
			env: {
				// 秘密でない設定。.env や .dev.vars では上書きできない（ローカルの値が使われるのは秘密の値だけ）ので、
				// ローカルの dev で変えたいものは mode で分ける。開発サーバーは http://localhost:3000（vite.config.ts）
				BETTER_AUTH_URL: bindings.text(
					local
						? "http://localhost:3000"
						: "https://shiftwo.example.workers.dev",
				),
				DATABASE_PROVIDER: bindings.text(usePostgres ? "postgresql" : "sqlite"),
				MAIL_TRANSPORT: bindings.text("cloudflare"),
				// Email Service に登録したドメインの、送り主のアドレス
				MAIL_FROM: bindings.text("noreply@example.com"),
				MAIL_FROM_NAME: bindings.text("shiftwo"),
				STORAGE_DRIVER: bindings.text("r2"),

				// 秘密の値（Worker が必要とするもの）。deploy のときに `--secrets-file` で渡すか、
				// `pnpm exec cf workers secrets update` で入れる（ローカルでは .env か .dev.vars）。
				// Discord でログインしないなら、DISCORD_* の 2 つは消す
				BETTER_AUTH_SECRET: bindings.secret(),
				DISCORD_CLIENT_ID: bindings.secret(),
				DISCORD_CLIENT_SECRET: bindings.secret(),

				// DB。D1 のマイグレーションは Prisma が作った SQL をそのまま使う（pnpm d1:migrate:local / d1:migrate:remote）
				...(usePostgres
					? {
							HYPERDRIVE: bindings.hyperdrive({
								id: hyperdriveId ?? "local-only",
							}),
						}
					: {
							DB: bindings.d1({
								name: "shiftwo",
								id: d1DatabaseId,
							}),
						}),

				// アップロードしたアイコンの保存先（STORAGE_DRIVER=r2）
				BUCKET: bindings.r2(),
				SHIFT_BOARD_ROOMS: bindings.durableObject({
					worker: "shiftwo",
					exportName: "ShiftBoardRoom",
				}),
				// ログインのメール（MAIL_TRANSPORT=cloudflare。Cloudflare Email Service。Workers Paid が要る）。
				// ローカルの dev では送らずに、送ろうとした内容をターミナルに出す
				EMAIL: bindings.sendEmail(),
			},
		},
	};
});
