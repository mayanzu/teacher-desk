import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default [
  {
    files: ['server/**/*.mjs', 'tools/**/*.mjs', 'tools/**/*.cjs', 'tests/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { ...globals.node },
    },
    rules: {
      // 后端是纯 JS，构建/类型检查无法发现未定义变量（见 REVIEW R01）。
      'no-undef': 'error',
    },
  },
  {
    files: ['tools/**/*.cjs'],
    languageOptions: { sourceType: 'commonjs' },
  },
  {
    // 前端是 TS + React：类型检查能挡住类型错误，但挡不住未定义变量、未使用变量
    // 和 Hooks 规则违规（条件调用、依赖数组写错），所以同样纳入 lint。
    files: ['web/src/**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      parser: tseslint.parser,
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.browser },
    },
    plugins: { '@typescript-eslint': tseslint.plugin, 'react-hooks': reactHooks },
    rules: {
      // TS 的 tsc 已经会报「找不到名称」（TS2304），no-undef 还会把 RequestInit 这类
      // 仅存在于类型空间的全局类型误判为未定义变量，所以在 TS 文件里关掉。
      'no-undef': 'off',
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
];
