import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      ".vite/**",
      "dist/**",
      "out/**",
      "build/**",
      "coverage/**",
      "node_modules/**",
      "resources/**",
      "public/**",
      "release-notes/**",
    ],
  },
  {
    files: ["src/**/*.{ts,tsx}", "scripts/**/*.{ts,mjs}"],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: {
      ecmaVersion: 2022,
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/no-empty-object-type": "off",
      "@typescript-eslint/no-unused-expressions": "warn",
      "no-control-regex": "off",
      "no-empty-pattern": "warn",
      "no-useless-assignment": "warn",
      "prefer-const": "warn",
    },
  },
  {
    files: ["src/renderer/**/*.{ts,tsx}"],
    ignores: ["src/renderer/**/*.{test,spec}.{ts,tsx}"],
    plugins: {
      "react-hooks": reactHooks,
    },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["node:*", "electron"],
              message:
                "Do not import Node built-ins or Electron directly in src/renderer/. Use preload IPC bridges instead.",
            },
          ],
        },
      ],
    },
  },
  {
    // Legacy v0.1 component with pre-existing conditional hook; keep strict error everywhere else.
    files: ["src/renderer/features/chat/components/ToolStepItem.tsx"],
    rules: {
      "react-hooks/rules-of-hooks": "warn",
    },
  },
  {
    files: ["**/*.{test,spec}.{ts,tsx}"],
    rules: {
      "no-constant-binary-expression": "off",
    },
  },
);
