export const SESSION_COOKIE = "pw_session";

/** Session token derived from APP_PASSWORD. Changing the password signs everyone out. */
export async function sessionToken(password: string): Promise<string> {
  const data = new TextEncoder().encode(`pricewatch:${password}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
