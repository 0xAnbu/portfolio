export function testDatabaseUrl() {
  const url = URL.parse(process.env.PORTFOLIO_TEST_DATABASE_URL ?? "");
  const socket = url?.searchParams.get("host");
  if (!url || url.protocol !== "postgresql:" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
      !/^\/portfolio_test(?:_[a-z0-9_]+)?$/.test(url.pathname) ||
      [...url.searchParams].some(([name, value]) => name !== "host" || value !== socket || !value.startsWith("/"))) {
    throw new Error("PORTFOLIO_TEST_DATABASE_URL debe apuntar a una base PostgreSQL local y desechable portfolio_test[_…].");
  }
  return url.href;
}
