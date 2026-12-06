import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['dist'] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': [
        'warn',
        { allowConstantExport: true },
      ],
    },
  },
  /*
   * The layers: the knitting knows nothing of the Earth or the page, and the
   * Earth nothing of the page; the kernel nothing of any of them. See README,
   * "How the code is laid out".
   */
  ...[
    [['src/kernel/**'], ['knitting', 'design', 'earth', 'ui']],
    [['src/knitting/**'], ['earth', 'ui', 'design']],
    [['src/design/**'], ['earth', 'ui']],
    [['src/earth/**'], ['ui']],
  ].map(([files, layers]) => ({
    files,
    ignores: ['**/*.test.ts', '**/*.test.tsx'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: layers.map((layer) => ({
          // A folder of that name on the way: not a file of it, as pattern/design is.
          regex: `(^|/)${layer}/`,
          message: `This layer does not reach into ${layer}/: see README, "How the code is laid out".`,
        })),
      }],
    },
  })),
)
