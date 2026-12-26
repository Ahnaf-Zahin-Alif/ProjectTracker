import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FlatCompat } from '@eslint/eslintrc';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname
});

const eslintConfig = [
  {
    ignores: [
      '.next/**',
      'next-env.d.ts',
      'node_modules/**',
      'dist/**',
      'src/app.js',
      'src/App.jsx',
      'src/main.jsx',
      'src/components/layout/**',
      'src/components/modals/**',
      'src/components/pages/**',
      'src/components/tiles/**',
      'src/context/**',
      'src/services/**',
      'src/utils/**'
    ]
  },
  ...compat.extends('next/core-web-vitals', 'next/typescript')
];

export default eslintConfig;
