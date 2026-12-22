import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";
import eslintPluginAstro from "eslint-plugin-astro";

export default [
  {
    // .asset-archive/: earlier builds' minified _astro/ output (scripts/asset-retention.mjs).
    // .semgrep/: rule tests, wrong on purpose.
    ignores: ["dist/", ".astro/", "node_modules/", "public/", ".asset-archive/", ".semgrep/"],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...eslintPluginAstro.configs.recommended,
  {
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
  // Layers: pages -> layouts/components -> utils.
  {
    files: ["src/utils/**"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [{
          regex: "(^|/)(components|layouts|pages)/|\\.astro$",
          message: "src/utils is the bottom layer: it must not import components, layouts or pages.",
        }],
      }],
    },
  },
  {
    files: ["src/components/**", "src/layouts/**"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [{
          regex: "(^|/)pages/",
          message: "Move what you need out of the page and into src/utils or src/components.",
        }],
      }],
    },
  },
  {
    // Server code. A fetch with no deadline holds the reader's request for as
    // long as the CMS or Slack stays silent. Ignored: browser scripts, which
    // eslint-plugin-astro lints as <page>.astro/<n>.ts, and the Wordangle game.
    // A wrapper that only passes `init` along is left to its callers. .astro
    // frontmatter is not covered: the rule cannot tell it from a browser script.
    files: ["src/pages/**/*.ts", "src/utils/**/*.{ts,js}"],
    ignores: ["**/*.astro/**", "src/utils/wordangle/app.ts"],
    rules: {
      "no-restricted-syntax": ["error", {
        selector: "CallExpression:matches([callee.name='fetch'], [callee.property.name='fetch']):not([arguments.1.name='init']):not(:has(Property[key.name='signal']))",
        message: "Give server-side fetch a deadline: signal: AbortSignal.timeout(ms).",
      }],
    },
  },
  {
    files: ["src/**/*.astro"],
    rules: {
      "no-restricted-syntax": ["error", {
        selector: "JSXOpeningElement[name.name='Ad'] > JSXAttribute[name.name='slot']",
        message: "Astro reserves `slot` and drops it silently; <Ad> takes `placement`.",
      }],
    },
  },
];
