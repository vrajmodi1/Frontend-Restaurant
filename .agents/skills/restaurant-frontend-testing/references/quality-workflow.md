# Frontend Quality Workflow & Recommended Tooling

Current `client/package.json` only includes `dev`, `build`, and `preview` scripts.
After user approval to install frontend devDependencies, configure the following
pipeline in `client/`.

## 1. Recommended `devDependencies` (Client Only)

- **Linting & A11y**: `eslint`, `@eslint/js`, `eslint-plugin-react`,
  `eslint-plugin-react-hooks`, `eslint-plugin-react-refresh`,
  `eslint-plugin-jsx-a11y`, `eslint-config-prettier`, `globals`
- **Formatting**: `prettier`, `prettier-plugin-tailwindcss`
- **Type Checking (Zero-Rewrite JSDoc)**: `typescript` (`jsconfig.json` with
  `checkJs: false` initially, opt-in `// @ts-check` for `utils/` & `context/`)
- **Component & Unit Testing**: `vitest`, `@testing-library/react`,
  `@testing-library/jest-dom`, `@testing-library/user-event`, `jsdom`
- **Browser, Responsive & A11y E2E**: `@playwright/test`, `@axe-core/playwright`

## 2. Recommended `client/package.json` Scripts

```json
{
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "preview": "vite preview",
    "lint": "eslint src",
    "lint:fix": "eslint src --fix",
    "format": "prettier --write \"src/**/*.{js,jsx,css,html}\"",
    "format:check": "prettier --check \"src/**/*.{js,jsx,css,html}\"",
    "typecheck": "tsc --noEmit -p jsconfig.json",
    "test": "vitest run",
    "test:watch": "vitest",
    "test:e2e": "playwright test",
    "verify": "npm run lint && npm run format:check && npm run test && npm run build"
  }
}
```

## 3. Quality Gate Checklist

| Stage | Tool / Command | Pass Criteria |
|---|---|---|
| Lint & A11y static | `npm run lint` | 0 ESLint errors, 0 `react-hooks` or `jsx-a11y` violations |
| Code formatting | `npm run format:check` | 100% Prettier compliant |
| Unit & component | `npm run test` | `api.js`, `AuthContext.jsx`, `ProtectedRoute`, `DishCard`, cart math pass |
| Responsive & E2E | `npm run test:e2e` (mocked APIs) | Flows pass at `375x812`, `768x1024`, and `1280x800` with 0 horizontal overflow |
| Accessibility | `@axe-core/playwright` + Chrome DevTools | 0 critical/serious WCAG 2.1 AA violations |
| Performance | Vite bundle check + Lighthouse (Chrome DevTools) | `recharts` isolated to dashboard chunks; LCP/INP/CLS healthy |
| Build & secrets | `npm run build` + CI secret grep | Clean Vite build; 0 leaked DB/JWT env strings in `client/dist/` |
