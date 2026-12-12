/** Paths are shared so the standalone web client and the local service can be built separately. */
export const apiPrefix = "/api/v1";
export const importRoutes = {
  rankings: "/rankings/import",
  matrices: "/matrices/import",
} as const;
