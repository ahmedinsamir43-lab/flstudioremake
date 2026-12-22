import js from '@eslint/js'
import reactHooks from 'eslint-plugin-react-hooks'
import globals from 'globals'
import tseslint from 'typescript-eslint'

/** Lower layers must not reach up. See ARCHITECTURE.md, "Schichten". */
const layer = (files, forbidden) => ({
  files,
  rules: {
    'no-restricted-imports': [
      'error',
      { patterns: [{ group: forbidden, message: 'This layer must not depend on that one.' }] },
    ],
  },
})

export default tseslint.config(
  { ignores: ['dist', 'node_modules', 'playwright-report', 'test-results'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  reactHooks.configs.flat.recommended,
  {
    languageOptions: { globals: globals.browser },
    rules: {
      // DSP code indexes typed arrays in tight loops where the bounds are known.
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/no-dynamic-delete': 'off',
    },
  },
  layer(
    ['src/core/**'],
    ['react', 'tone', 'zustand', '**/audio/**', '**/ui/**', '**/state/**', '**/library/**', '**/features/**', '**/app/**', '**/storage/**'],
  ),
  layer(
    ['src/audio/**', 'src/library/**', 'src/storage/**'],
    ['react', '**/ui/**', '**/state/**', '**/features/**', '**/app/**'],
  ),
)
