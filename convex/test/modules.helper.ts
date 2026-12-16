// Every Convex function module, excluding tests and helpers, for convexTest(schema, modules).
export const modules = import.meta.glob([
  "../**/*.{ts,js}",
  "!../**/*.d.ts",
  "!../**/*.test.ts",
  "!../test/**",
  "!../tsconfig.json",
]);
