import js from '@eslint/js';
import { createTypeScriptImportResolver } from 'eslint-import-resolver-typescript';
import importX from 'eslint-plugin-import-x';
import sonarjs from 'eslint-plugin-sonarjs';
import unusedImports from 'eslint-plugin-unused-imports';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const noCommentsPlugin = {
  rules: {
    'no-comments': {
      meta: {
        messages: {
          forbidden: 'Code comments are not allowed.',
        },
        schema: [],
        type: 'problem',
      },
      create(context) {
        return {
          Program() {
            for (const comment of context.sourceCode.getAllComments()) {
              context.report({ messageId: 'forbidden', node: comment });
            }
          },
        };
      },
    },
  },
};

const typedFiles = ['src/**/*.ts'];
const typedConfigs = [
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
].map((config) => ({ ...config, files: typedFiles }));

const namingRules = [
  {
    filter: {
      match: false,
      regex: '^__(SHELL_VERSION|SHELL_FILES)__$',
    },
    format: ['camelCase', 'PascalCase', 'UPPER_CASE'],
    leadingUnderscore: 'forbid',
    selector: 'default',
    trailingUnderscore: 'forbid',
  },
  {
    filter: {
      match: false,
      regex: '^__(SHELL_VERSION|SHELL_FILES)__$',
    },
    format: ['camelCase', 'PascalCase', 'UPPER_CASE'],
    leadingUnderscore: 'forbid',
    selector: 'variableLike',
    trailingUnderscore: 'forbid',
  },
  {
    format: ['PascalCase'],
    selector: 'typeLike',
  },
  {
    format: null,
    modifiers: ['destructured'],
    selector: 'variable',
  },
  {
    format: null,
    modifiers: ['requiresQuotes'],
    selector: 'property',
  },
];

export default [
  {
    ignores: ['.build/**', 'artifacts/**', 'dist/**', 'node_modules/**'],
  },
  {
    linterOptions: {
      reportUnusedDisableDirectives: 'error',
    },
  },
  js.configs.recommended,
  ...typedConfigs,
  {
    files: typedFiles,
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: {
      'import-x': importX,
      quality: noCommentsPlugin,
      sonarjs,
      'unused-imports': unusedImports,
    },
    settings: {
      'import-x/resolver-next': [
        createTypeScriptImportResolver({
          noWarnOnMultipleProjects: true,
          project: [
            'tsconfig.shared.json',
            'tsconfig.app.json',
            'tsconfig.worker.json',
          ],
        }),
      ],
    },
    rules: {
      ...sonarjs.configs.recommended.rules,
      '@typescript-eslint/consistent-type-exports': 'error',
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { fixStyle: 'inline-type-imports', prefer: 'type-imports' },
      ],
      '@typescript-eslint/explicit-module-boundary-types': 'error',
      '@typescript-eslint/naming-convention': ['error', ...namingRules],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': 'off',
      '@typescript-eslint/prefer-readonly': 'error',
      'import-x/no-cycle': ['error', { ignoreExternal: true }],
      'import-x/no-duplicates': 'error',
      'import-x/no-self-import': 'error',
      'import-x/order': [
        'error',
        {
          alphabetize: { caseInsensitive: true, order: 'asc' },
          groups: [
            'builtin',
            'external',
            'internal',
            'parent',
            'sibling',
            'index',
            'object',
            'type',
          ],
          'newlines-between': 'never',
        },
      ],
      'no-unused-vars': 'off',
      'no-warning-comments': [
        'error',
        { terms: ['todo', 'fixme', 'hack', 'note', 'warning'] },
      ],
      'quality/no-comments': 'error',
      'sonarjs/cognitive-complexity': ['error', 20],
      'unused-imports/no-unused-imports': 'error',
      'unused-imports/no-unused-vars': [
        'error',
        {
          args: 'all',
          argsIgnorePattern: '^$',
          vars: 'all',
          varsIgnorePattern: '^$',
        },
      ],
    },
  },
  {
    files: ['src/shared/**/*.ts'],
    languageOptions: {
      globals: globals.es2022,
    },
  },
  {
    files: ['src/app.ts', 'src/services/**/*.ts', 'src/ui/**/*.ts'],
    languageOptions: {
      globals: globals.browser,
    },
  },
  {
    files: ['src/ui/terminal.ts'],
    rules: {
      '@typescript-eslint/no-deprecated': 'off',
      'sonarjs/deprecation': 'off',
    },
  },
  {
    files: ['src/worker/kernel-worker.ts'],
    languageOptions: {
      globals: globals.worker,
    },
  },
  {
    files: ['src/worker/sw.ts'],
    languageOptions: {
      globals: globals.serviceworker,
    },
  },
  {
    files: ['scripts/**/*.mjs', 'eslint.config.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      globals: globals.node,
      sourceType: 'module',
    },
    plugins: {
      'import-x': importX,
      quality: noCommentsPlugin,
      'unused-imports': unusedImports,
    },
    rules: {
      'import-x/no-duplicates': 'error',
      'import-x/no-self-import': 'error',
      'no-unused-vars': 'off',
      'no-warning-comments': [
        'error',
        { terms: ['todo', 'fixme', 'hack', 'note', 'warning'] },
      ],
      'quality/no-comments': 'error',
      'unused-imports/no-unused-imports': 'error',
      'unused-imports/no-unused-vars': [
        'error',
        {
          args: 'all',
          argsIgnorePattern: '^$',
          vars: 'all',
          varsIgnorePattern: '^$',
        },
      ],
    },
  },
];
