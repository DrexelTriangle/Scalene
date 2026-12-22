declare const cmsBaseUrl: string;
declare const pollUrl: string;

export async function bad(body: string, fetchImpl: typeof fetch) {
  // ruleid: scalene-cms-write-without-reader-ip
  await fetch(`${cmsBaseUrl}/poll`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });

  // ruleid: scalene-cms-write-without-reader-ip
  await fetchImpl(pollUrl, { headers: { Accept: "application/json" }, method: "POST", body });
}

export async function good(body: string, clientAddress?: string) {
  // ok: scalene-cms-write-without-reader-ip
  await fetch(`${cmsBaseUrl}/poll`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(clientAddress ? { "X-Forwarded-For": clientAddress } : {}),
    },
    body,
  });

  // ok: scalene-cms-write-without-reader-ip
  await fetch(`${cmsBaseUrl}/poll`, { headers: { Accept: "application/json" } });

  // ok: scalene-cms-write-without-reader-ip
  await fetch("https://api.cloudflare.com/client/v4/graphql", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
}
