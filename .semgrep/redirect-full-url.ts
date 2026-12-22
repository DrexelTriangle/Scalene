export function bad(Astro: any, context: any, host: string) {
  // ruleid: scalene-redirect-appends-full-url
  Astro.redirect(`https://www.${host}${Astro.request.url}`, 301);

  // ruleid: scalene-redirect-appends-full-url
  return context.redirect("https://www.thetriangle.org" + context.request.url, 301);
}

export function good(context: any, path: string) {
  const url = new URL(context.request.url);
  // ok: scalene-redirect-appends-full-url
  context.redirect(`https://www.thetriangle.org${url.pathname}${url.search}`, 301);

  // ok: scalene-redirect-appends-full-url
  return Response.redirect(new URL(path, context.request.url), 303);
}
