// The package's lint policy: the strictest typed configuration, with zero warnings and no inline disables. A rule is
// respected or changed here, for every file, with its reason.
import js from "@eslint/js";
import jsdoc from "eslint-plugin-jsdoc";
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

/** Why a clock read is refused: the tool reads no clock, so that its output depends only on its inputs. */
const CLOCK = "Read no clock: the tool needs none, and every test is deterministic.";

/** Why a sleep is refused in tests: a test waits for what it needs, never for a time. */
const SLEEP = "A test waits for an event, never for a time.";

/** The syntax refused everywhere. */
const SYNTAX = [
  { selector: "TSEnumDeclaration", message: "Use a union of string literals or an `as const` object." },
  { selector: "TSNamespaceExportDeclaration, TSModuleDeclaration[global=true]", message: "No global augmentation." },
  {
    selector: "MemberExpression[property.name=/^(only|skip|todo|fixme|skipIf|runIf)$/]:matches([object.name=/^(describe|it|test|suite)$/], [object.object.name=/^(describe|it|test|suite)$/])",
    message: "Never focus or skip a test: run it, fix it, or discuss it.",
  },
];

/** The clock reads refused everywhere. */
const CLOCK_SYNTAX = [
  { selector: "NewExpression[callee.name='Date'][arguments.length=0], CallExpression[callee.name='Date']", message: CLOCK },
  { selector: ":matches(NewExpression[arguments.length=0], CallExpression)[callee.property.name='Date'][callee.object.name='globalThis']", message: CLOCK },
];

/** The properties refused everywhere: the sleeps. */
const PROPERTIES = [
  { object: "AbortSignal", property: "timeout", message: SLEEP },
  { object: "Atomics", property: "wait", message: SLEEP },
  { object: "Atomics", property: "waitAsync", message: SLEEP },
];

/** The clock properties refused everywhere. */
const CLOCK_PROPERTIES = ["performance.now", "Date.now", "process.hrtime", "process.uptime"].map((name) => {
  const [object, property] = name.split(".");
  return { object, property, message: CLOCK };
});

/** The test code, where the timers of a sleep are refused too. */
const TESTS = ["test/**"];

export default defineConfig(
  { ignores: ["coverage", "reports", ".stryker-tmp", "dist", "node_modules"] },
  { linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: "error" } },
  js.configs.recommended,
  jsdoc.configs["flat/recommended-typescript-error"],
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      "@typescript-eslint/consistent-type-assertions": ["error", { assertionStyle: "never" }],
      "@typescript-eslint/no-unsafe-type-assertion": "error",
      "@typescript-eslint/no-non-null-assertion": "error",
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/ban-ts-comment": ["error", { "ts-expect-error": true, "ts-ignore": true, "ts-nocheck": true }],
      "@typescript-eslint/strict-boolean-expressions": ["error", { allowString: false, allowNumber: false, allowNullableObject: false }],
      "@typescript-eslint/switch-exhaustiveness-check": ["error", { considerDefaultExhaustiveForUnions: false, requireDefaultForNonUnion: true }],
      "@typescript-eslint/explicit-module-boundary-types": "error",
      "@typescript-eslint/prefer-readonly": "error",
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/no-import-type-side-effects": "error",
      "no-restricted-syntax": ["error", ...SYNTAX, ...CLOCK_SYNTAX],
      "no-restricted-properties": ["error", ...PROPERTIES, ...CLOCK_PROPERTIES],
      "jsdoc/require-jsdoc": [
        "error",
        {
          publicOnly: false,
          require: { FunctionDeclaration: true, ClassDeclaration: true, MethodDefinition: true },
          checkConstructors: false,
          checkGetters: true,
          checkSetters: true,
          contexts: ["TSInterfaceDeclaration", "TSTypeAliasDeclaration", "PropertyDefinition", "TSInterfaceBody > TSPropertySignature", "TSInterfaceBody > TSMethodSignature", ":matches(Program, TSModuleBlock) > VariableDeclaration", "ExportNamedDeclaration[declaration.type='VariableDeclaration']"],
        },
      ],
      "jsdoc/require-description": "error",
      "jsdoc/require-param": "off",
      "jsdoc/require-returns": "off",
      eqeqeq: "error",
      "id-length": ["error", { min: 2, exceptions: ["i", "j", "x", "y"], properties: "never" }],
      "no-shadow": "off",
      "@typescript-eslint/no-shadow": ["error", { hoist: "all", builtinGlobals: true }],
      "no-param-reassign": ["error", { props: true }],
      "prefer-const": "error",
      "no-var": "error",
      "@typescript-eslint/no-unused-vars": ["error", { args: "all", argsIgnorePattern: "^_" }],
    },
  },
  { files: TESTS, rules: { "no-restricted-globals": ["error", { globals: [{ name: "setTimeout", message: SLEEP }, { name: "setInterval", message: SLEEP }], checkGlobalObject: true }] } },
);
