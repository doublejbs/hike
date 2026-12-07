import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['out/**', 'dist/**', 'dist-web/**', 'dist-mobile/**', 'ios/**', 'android/**', 'release/**', 'node_modules/**', '.claude/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/renderer/**/*.{ts,tsx}', 'src/web/**/*.{ts,tsx}', 'src/mobile/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  {
    // 렌더러·웹·모바일·공용 코드는 브라우저(WebView)에서도 돈다: Electron·Node 내장 모듈은 main·preload에서만 쓴다
    files: ['src/shared/**/*.{ts,tsx}', 'src/web/**/*.{ts,tsx}', 'src/mobile/**/*.{ts,tsx}', 'src/renderer/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [{ name: 'electron', message: 'electron은 main·preload에서만 import 한다.' }],
          patterns: [
            { group: ['node:*'], message: 'Node 내장 모듈은 main·preload에서만 import 한다.' },
            {
              // tsconfig.web.json의 allowImportingTsExtensions는 tests가 서버(supabase/functions) 모듈을 import 하기 위한 것이다
              regex: '\\.tsx?$',
              message: 'src 코드는 확장자 없이 import 한다 (.ts 확장자 import는 Deno 함수 코드·tests 전용).',
            },
          ],
        },
      ],
    },
  },
  {
    // Supabase Edge Function(Deno) 번들은 이 디렉터리 안에서 닫혀야 한다: 상대 import는 .ts 확장자 명시, alias·node:*·npm·src/ 금지
    files: ['supabase/functions/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['node:*'], message: 'Edge Function 코드는 Web API만 쓴다 (node:* 금지).' },
            { group: ['@shared/*', '@renderer/*', '@web/*', '@mobile/*'], message: '경로 alias 금지: 상대 경로로 import 한다.' },
            { group: ['**/src/**'], message: 'Edge Function 코드는 src/를 import 하지 않는다.' },
            { regex: '^(?!\\.{1,2}/)', message: 'npm 패키지 금지: 같은 디렉터리 안의 상대 경로만 import 한다.' },
            { regex: '^\\.{1,2}/.*(?<!\\.ts)$', message: '상대 import에는 .ts 확장자를 붙인다 (Deno).' },
          ],
        },
      ],
    },
  },
  {
    // Deno 조립 파일만 supabase-js 원격 import(npm:@supabase/supabase-js@2) 하나를 허용한다. 진입점(<이름>/index.ts)은 상대 import만 쓴다
    files: ['supabase/functions/_shared/BillingDenoRuntime.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['node:*'], message: 'Edge Function 코드는 Web API만 쓴다 (node:* 금지).' },
            { group: ['@shared/*', '@renderer/*', '@web/*', '@mobile/*'], message: '경로 alias 금지: 상대 경로로 import 한다.' },
            { group: ['**/src/**'], message: 'Edge Function 코드는 src/를 import 하지 않는다.' },
            {
              regex: '^(?!\\.{1,2}/|npm:@supabase/supabase-js@2$)',
              message: '원격 import는 npm:@supabase/supabase-js@2만 허용한다. 그 밖은 같은 디렉터리 안의 상대 경로만.',
            },
            { regex: '^\\.{1,2}/.*(?<!\\.ts)$', message: '상대 import에는 .ts 확장자를 붙인다 (Deno).' },
          ],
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
