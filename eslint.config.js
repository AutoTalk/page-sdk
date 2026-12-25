import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
	{ignores: ["dist/", "demo/dist/", "node_modules/"]},
	...tseslint.configs.recommended,
	{
		files: ["**/*.{ts,tsx}"],
		plugins: {"react-hooks": reactHooks},
		rules: {
			"react-hooks/rules-of-hooks": "error",
			"react-hooks/exhaustive-deps": "error",
			"@typescript-eslint/no-unused-vars": ["error", {argsIgnorePattern: "^_", varsIgnorePattern: "^_"}],
			"@typescript-eslint/no-non-null-assertion": "off",
		},
	},
	{
		// The SDK becomes part of its host's own bundle: syntax a browser can't read there stops the whole app, not only the assistant.
		files: ["src/**"],
		rules: {
			"no-restricted-syntax": ["error", {selector: "Literal[regex.pattern=/\\(\\?<[=!]/]", message: "Safari before 16.4 can't read a look behind."}],
		},
	},
);
