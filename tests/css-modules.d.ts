// The Node SSR harness supplies deterministic class tokens, not CSS layout.
declare module "*.module.css" {
  const classes: Readonly<Record<string, string>>;
  export default classes;
}
