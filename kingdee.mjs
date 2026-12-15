// Adapter contract for a trusted, read-only inventory gateway.
export function enabled(env) {
  return Boolean(
    env.DEMO !== "yes" &&
    (env.DB || env.USERS) &&
    env.KINGDEE_URL &&
    env.KINGDEE_TOKEN &&
    env.KINGDEE_SYNC === "yes",
  );
}

export async function pull(env, request = fetch) {
  if (!enabled(env)) return;
  const url = new URL(env.KINGDEE_URL);
  if (url.protocol !== "https:") throw Error("金蝶网关必须使用 HTTPS");
  const response = await request(url, {
    headers: { Authorization: "Bearer " + env.KINGDEE_TOKEN },
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Error("金蝶网关请求失败");
  const { asOf, rows } = await response.json();
  return { asOf, rows };
}
