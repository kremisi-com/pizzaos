import type { FastifyRequest } from "fastify";

export function cookie(request: FastifyRequest, name: string): string | undefined {
  const parts = (request.headers.cookie ?? "").split(";").map(part => part.trim().split(/=(.*)/s));
  try {
    const value = parts.find(([key]) => key === name)?.[1];
    return value ? decodeURIComponent(value) : undefined;
  } catch { return undefined; }
}

/** Auth.js can issue either a full session cookie or ordered chunks. */
export function sessionCookie(request: FastifyRequest): string {
  for (const name of ["__Secure-authjs.session-token", "authjs.session-token"]) {
    const full = cookie(request, name);
    if (full) return full;
    let result = "";
    for (let chunk = 0; chunk < 20; chunk++) {
      const part = cookie(request, `${name}.${chunk}`);
      if (!part) break;
      result += part;
    }
    if (result) return result;
  }
  return "";
}
