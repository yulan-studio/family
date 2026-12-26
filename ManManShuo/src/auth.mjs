import { digest } from "./data.mjs";

const sessionName = "manmanshuo_session";
const lifetime = 21 * 86400;
export const seconds = () => Math.floor(Date.now() / 1000);

export function settingsReady(env) {
    return typeof env.AUTHOR_PASSWORD === "string" && env.AUTHOR_PASSWORD.trim().length >= 14
        && typeof env.FAMILY_PASSWORD === "string" && env.FAMILY_PASSWORD.trim().length >= 14
        && env.AUTHOR_PASSWORD !== env.FAMILY_PASSWORD;
}

export async function matchesSecret(input, secret) {
    if (typeof input !== "string" || typeof secret !== "string" || input.length > 256) return false;
    const [first, second] = await Promise.all([digest(input), digest(secret)]);
    let differences = 0;
    for (let index = 0; index < first.length; index++)
        differences |= first.charCodeAt(index) ^ second.charCodeAt(index);
    return differences === 0;
}

function sessionToken(request) {
    const cookie = (request.headers.get("Cookie") || "").split(";")
        .map(part => part.trim()).find(part => part.startsWith(sessionName + "="));
    const value = cookie?.slice(sessionName.length + 1);
    return /^[a-f0-9]{64}$/.test(value || "") ? value : null;
}

export async function roleFor(request, env) {
    const token = sessionToken(request);
    if (!token) return null;
    const session = await env.DB.prepare("SELECT role FROM sessions WHERE digest = ? AND expires > ?")
        .bind(await digest(token), seconds()).first();
    return session?.role ?? null;
}

export async function loginAllowed(request, env) {
    const now = seconds();
    const window = 600;
    const IP = request.headers.get("CF-Connecting-IP") || "local";
    const bucket = await digest(IP + ":" + Math.floor(now / window));
    const entry = await env.DB.prepare(
        "INSERT INTO login_limits (bucket,attempts,expires) VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET attempts = MIN(attempts+1,11) RETURNING attempts")
        .bind(bucket, (Math.floor(now / window) + 1) * window).first();
    return entry.attempts <= 10;
}

function cookie(request, value, age) {
    const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
    return sessionName + "=" + value + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + age + secure;
}

export async function clearSession(request, env) {
    const token = sessionToken(request);
    if (token) await env.DB.prepare("DELETE FROM sessions WHERE digest = ?").bind(await digest(token)).run();
    return cookie(request, "", 0);
}

export async function newSession(request, env, role) {
    const now = seconds();
    const previous = sessionToken(request);
    if (previous) await clearSession(request, env);
    const token = crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "");
    await env.DB.batch([
        env.DB.prepare("DELETE FROM sessions WHERE expires <= ?").bind(now),
        env.DB.prepare("DELETE FROM login_limits WHERE expires <= ?").bind(now),
        env.DB.prepare("INSERT INTO sessions VALUES (?,?,?)").bind(await digest(token), role, now + lifetime)
    ]);
    return cookie(request, token, lifetime);
}

