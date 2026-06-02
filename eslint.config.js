import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  eslint.configs.recommended,
  ...tseslint.configs.strict,
  {
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: [
            'commitlint.config.cjs',
            'eslint.config.js',
            'vitest.config.ts',
          ],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    ignores: ['dist/', 'deploy/', 'node_modules/', 'rides/', 'scripts/'],
  },
  {
    files: ['src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/*.json'],
              message:
                'Do not import JSON modules directly in runtime code. Use createRequire() or fs-based loading for Node/Lambda compatibility.',
            },
          ],
        },
      ],
    },
  },
);
