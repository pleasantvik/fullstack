// Without this, ImportMetaEnv extends Record<string, any>, so a misspelt
// import.meta.env.VITE_ANYTHING compiles as `any` and inlines undefined. This
// removes the catch-all: every VITE_* variable must be declared below.
interface ViteTypeOptions {
  strictImportMetaEnv: unknown;
}

// No VITE_* variables today: the API address is a relative /api (ADR 0010).
// To add one, declare it in an `interface ImportMetaEnv` here - and remember it
// is public, inlined into the bundle, and baked in per build.
