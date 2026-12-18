import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig, lazyPlugins } from "vite-plus";

// CLOUDFLARE=1 のときは Cloudflare Workers 向けに build・dev する（pnpm build:cloudflare など）。
// それ以外（Node・テスト）は今までどおり
const cloudflareBuild = process.env.CLOUDFLARE === "1";
// Cloudflare 向けの build に入れる DB（sqlite は D1、postgresql は Hyperdrive）。
// cloudflare.config.ts も同じ環境変数を見て、DATABASE_PROVIDER と DB の binding を決める
const cloudflareDatabase =
	process.env.CLOUDFLARE_DATABASE === "postgresql" ? "hyperdrive" : "d1";
// BUNDLE_SERVER=1 のとき（Docker のイメージを作るとき）は、Node 向けの build でも、
// サーバーの依存をすべて dist/server に入れる。動かすときに node_modules を持たなくてよくなり、イメージが小さくなる
const bundleServer = !cloudflareBuild && process.env.BUNDLE_SERVER === "1";
const src = (path: string) =>
	fileURLToPath(new URL(`./src/${path}`, import.meta.url));

export default defineConfig({
	// Biome のときの書式（タブ・ダブルクォート）を引き継ぐ
	fmt: {
		useTabs: true,
		printWidth: 80,
		// prisma/migrations は Prisma が生成する。misc は資料置き場なので書式をそろえない
		ignorePatterns: [
			"src/routeTree.gen.ts",
			"pnpm-lock.yaml",
			"prisma/migrations/**",
			"misc/**",
		],
	},
	lint: {
		ignorePatterns: ["src/routeTree.gen.ts"],
		jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
		rules: {
			"vite-plus/prefer-vite-plus-imports": "error",
		},
		options: {
			typeAware: true,
			typeCheck: true,
		},
	},
	server: {
		port: 3000,
	},
	// Workers の build ではソースマップも出す（cf deploy がアップロードし、エラーの場所がわかる）
	...(cloudflareBuild
		? { environments: { ssr: { build: { sourcemap: true } } } }
		: {}),
	...(bundleServer
		? {
				ssr: {
					noExternal: true,
					// Better Auth（kysely）が、使うときだけ読む DB のドライバ。シフトヲは使わないので入れない
					external: [
						"better-sqlite3",
						"mysql2",
						"tedious",
						"tarn",
						"pg-native",
					],
				},
			}
		: {}),
	resolve: {
		tsconfigPaths: true,
		// 動かす場所で変わる部分（src/platform/types.ts）を、Workers 用に差し替える
		alias: cloudflareBuild
			? [
					{
						find: /^#platform$/,
						replacement: src("platform/cloudflare.server.ts"),
					},
					{
						find: /^#worker-exports$/,
						replacement: src("platform/worker-exports.cloudflare.ts"),
					},
					{
						find: /^#cloudflare-database$/,
						replacement: src(
							`platform/cloudflare-${cloudflareDatabase}.server.ts`,
						),
					},
				]
			: [],
	},
	plugins: lazyPlugins(async () => [
		// Cloudflare の plugin は最初に置く。SSR の環境を Workers（workerd）で動かす
		...(cloudflareBuild
			? [
					// 設定は cloudflare.config.ts。SSR の環境（ssr）を Workers で動かす
					(await import("@cloudflare/vite-plugin")).cloudflare({
						// binding の型は src/platform/cloudflare-env.d.ts に手で書いている
						// （生成される runtime の型は、ブラウザ（DOM）の型とぶつかるため）
						types: { generate: false },
					}),
				]
			: []),
		tailwindcss(),
		tanstackStart(),
		// React の plugin は Start の plugin より後に置く
		viteReact(),
	]),
});
