// Flat config minimal untuk stack Bun + Hono + Vite (Penglaris AI).
// Tanpa plugin Next.js/i18next; blok dasar ini terbukti dimuat ESLint 9 flat.
export default [
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.wrangler/**',
      'plan/**',
    ],
  },
  {
    files: ['**/*.{js,mjs,cjs,ts,tsx}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
    },
  },
];
