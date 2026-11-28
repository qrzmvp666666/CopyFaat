import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";

import { build } from "esbuild";

import { prepareNativeRuntime } from "./native-runtime.mjs";
await prepareNativeRuntime();
await mkdir("dist/main", { recursive: true });
await mkdir("dist/assets", { recursive: true });
await copyFile("assets/icon.png", "dist/assets/icon.png");
await mkdir("dist/renderer", { recursive: true });
await build({
	entryPoints: {
		"discovery-worker": "src/main/discovery/worker.ts",
		"collection-worker": "src/main/collection/worker.ts",
	},
	bundle: true,
	platform: "node",
	format: "cjs",
	outdir: "dist/main",
	outExtension: { ".js": ".cjs" },
	external: ["electron", "koffi"],
	tsconfig: "tsconfig.json",
});
await build({
	entryPoints: ["src/main/main.ts"],
	define: {
		"process.env.COPYFAST_BUILD_SAAS_URL": JSON.stringify(
			process.env.COPYFAST_SAAS_URL ?? process.env.NEXT_PUBLIC_SAAS_URL ?? "",
		),
	},
	bundle: true,
	platform: "node",
	format: "cjs",
	outfile: "dist/main/index.cjs",
	external: ["electron", "koffi"],
	sourcemap: true,
	tsconfig: "tsconfig.json",
});
await build({
	entryPoints: ["src/main/preload.ts"],
	bundle: true,
	platform: "node",
	format: "cjs",
	outfile: "dist/main/preload.cjs",
	external: ["electron"],
	sourcemap: true,
	tsconfig: "tsconfig.json",
});
await build({
	entryPoints: ["src/renderer/main.tsx"],
	bundle: true,
	platform: "browser",
	loader: { ".png": "dataurl", ".svg": "dataurl" },
	format: "esm",
	outfile: "dist/renderer/main.js",
	sourcemap: true,
	tsconfig: "tsconfig.json",
});
const rendererHtml = await readFile("src/renderer/index.html", "utf8");
await writeFile(
	"dist/renderer/index.html",
	rendererHtml
		.replace('src="/main.tsx"', 'src="./main.js"')
		.replace("</head>", '<link rel="stylesheet" href="./main.css" />\n\t</head>'),
);
