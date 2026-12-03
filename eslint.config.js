import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['out/**', 'dist/**', 'dist-web/**', 'release/**', 'node_modules/**', '.claude/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/renderer/**/*.{ts,tsx}', 'src/web/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  {
    // 렌더러·웹·공용 코드는 브라우저에서도 돈다: Electron·Node 내장 모듈은 main·preload에서만 쓴다
    files: ['src/shared/**/*.{ts,tsx}', 'src/web/**/*.{ts,tsx}', 'src/renderer/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [{ name: 'electron', message: 'electron은 main·preload에서만 import 한다.' }],
          patterns: [{ group: ['node:*'], message: 'Node 내장 모듈은 main·preload에서만 import 한다.' }],
        },
      ],
    },
  },
  {
    rules: {
      curly: ['error', 'all'],
      'func-style': ['error', 'expression'],
      'prefer-arrow-callback': 'error',
      'padding-line-between-statements': [
        'error',
        { blankLine: 'always', prev: '*', next: 'return' },
        { blankLine: 'always', prev: '*', next: 'if' },
        { blankLine: 'always', prev: 'if', next: '*' },
        { blankLine: 'always', prev: ['const', 'let'], next: '*' },
        { blankLine: 'any', prev: ['const', 'let'], next: ['const', 'let'] },
      ],
      'no-restricted-syntax': [
        'error',
        { selector: 'ExportNamedDeclaration[source]', message: 're-export 금지: 소스 파일에서 직접 import 한다.' },
        { selector: 'ExportAllDeclaration', message: 're-export 금지: 소스 파일에서 직접 import 한다.' },
        { selector: 'TSEnumDeclaration:not([const=true]) > TSEnumBody > TSEnumMember:not([initializer.type="Literal"])', message: 'string enum만 사용한다.' },
      ],
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
);
