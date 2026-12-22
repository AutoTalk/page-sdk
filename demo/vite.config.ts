import react from "@vitejs/plugin-react";
import {defineConfig} from "vite";

const from = (path: string) => decodeURIComponent(new URL(path, import.meta.url).pathname);

export default defineConfig({
	plugins: [react()],
	resolve: {
		// The demo always runs the package's own source.
		alias: [
			{find: "@autotalk/page-sdk/react", replacement: from("../src/react.tsx")},
			{find: /^@autotalk\/page-sdk$/u, replacement: from("../src/index.ts")},
		],
	},
	server: {fs: {allow: [from("..")]}},
});
