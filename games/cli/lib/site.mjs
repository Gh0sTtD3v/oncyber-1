// Talking to the site: its RPC procedures and the upload address
// (docs/games/publishing.md, "The calls").

/** Whether an answer is Vercel's own login page, not the site's. */
export function vercelGate(response, text = "") {
    return (
        (response.status === 401 || response.status === 403) &&
        (/vercel/i.test(response.headers?.get?.("server") ?? "") ||
            /vercel\.com\/sso|Authentication Required/i.test(text))
    );
}

export class SiteError extends Error {
    constructor(message, { status = 0, code = "SITE" } = {}) {
        super(message);
        this.status = status;
        this.code = code;
    }
}

const NOT_SIGNED_IN =
    "not signed in. Run `npx oncyber login`, or set ONCYBER_SESSION_TOKEN";

/** What a refusal most likely means, said so a person can act on it. */
export function explain(message, { status, method, site, gate }) {
    const text = String(message);
    // A Vercel deployment behind its own login answers before the site does.
    if (gate)
        return {
            code: "SITE_PROTECTED",
            message: `${
                site ?? "the site"
            } is behind Vercel's own login, so the command cannot reach Oncyber there. The site's owner turns off deployment protection for it`,
        };
    if (status === 401 || /^unauthori[sz]ed$/i.test(text))
        return {
            code: "NOT_SIGNED_IN",
            message:
                "the site did not accept the login (it may have expired). Run `npx oncyber login` again for this site",
        };
    // The site's server can't reach its own accounts (no Firebase Admin
    // set up): a local site started with `pnpm dev` and no keys.
    if (
        /Unable to detect a Project Id|Could not load the default credentials|FIREBASE_ADMIN/i.test(
            text
        )
    )
        return {
            code: "SITE_NOT_SET_UP",
            message: `${
                site ?? "this site"
            } has no accounts set up, so it can't sign anyone in. On oncyber.io this works; for a local site use \`pnpm dev:local\` (its emulators sign you in)`,
        };
    // A space's procedures (`oncyber world`): not about games at all.
    if (/^(exhibit|worldScripts)\./.test(method ?? "")) {
        if (status === 404 || /invalid method|^not found\.?$/i.test(text))
            return {
                code: "WORLD_UNSUPPORTED",
                message: `${
                    site ?? "this site"
                } runs an older Oncyber without ${method}; changing a space from the terminal works on oncyber.io`,
            };
        if (/forbidden|get out of here/i.test(text))
            return {
                code: "NOT_YOURS",
                message: `${method} was refused: ${
                    text.replace(/^forbidden:?\s*/i, "") ||
                    "this account is not the space's owner or one of its editors"
                }`,
            };
        return { code: "REFUSED", message: `${method} was refused: ${text}` };
    }
    if (
        status === 404 ||
        /^not found\.?$/i.test(text) ||
        /invalid method/i.test(text) ||
        /publishing\b.*\b(off|disabled|not (enabled|open|available))/i.test(
            text
        )
    )
        return {
            code: "PUBLISHING_OFF",
            message: `${site ?? "this site"} does not take games${
                status === 404 || /^not found\.?$|invalid method/i.test(text)
                    ? ""
                    : ` (${text})`
            }. ${
                /^https:\/\/(www\.)?oncyber\.(io|com)$/.test(site ?? "")
                    ? "It does not publish games yet; nothing was sent"
                    : 'Games are published to oncyber.io: `--site oncyber` on this command (sign in there first: `npx oncyber login --site oncyber`), or "oncyber": { "site": "oncyber" } in the game\'s package.json so every command in its folder goes there'
            }`,
        };
    if (/is not a game this account has published/i.test(text))
        return {
            code: "NOT_PUBLISHED",
            message: `${text.replace(/[.\s]+$/, "")} on ${
                site ?? "this site"
            }. \`npx oncyber games\` lists what it has; \`npx oncyber publish\` in the game's folder publishes this one`,
        };
    if (/not (allowed|permitted)|may not publish|forbidden/i.test(text))
        return {
            code: "NOT_ALLOWED",
            message: `this account may not publish here: ${text}`,
        };
    if (
        /choose another id|taken by|another account's game|is a game in/i.test(
            text
        )
    )
        return {
            code: "ID_TAKEN",
            message: `${text.replace(
                /[.\s]+$/,
                ""
            )}. The id is "oncyber": { "id": "<id>" } in the game's package.json`,
        };
    return { code: "REFUSED", message: `${method} was refused: ${text}` };
}

/**
 * @param {{ baseUrl: string, token?: string | null, fetch?: typeof fetch }} options
 */
export function createSite({
    baseUrl,
    token = null,
    fetch = globalThis.fetch,
}) {
    const send = async (url, init) => {
        try {
            return await fetch(url, init);
        } catch (error) {
            throw new SiteError(
                `cannot reach ${baseUrl}: ${
                    error?.cause?.message ?? error?.message ?? error
                }. \`--site <url|oncyber|local>\` chooses the site`,
                { code: "UNREACHABLE" }
            );
        }
    };
    return {
        baseUrl,
        token,
        /** Call an RPC procedure. `auth: false` sends no token. */
        async rpc(service, method, input, { auth = true } = {}) {
            if (auth && !token)
                throw new SiteError(NOT_SIGNED_IN, { code: "NOT_SIGNED_IN" });
            const response = await send(`${baseUrl}/api/_v2/${service}`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    type: "method",
                    method,
                    // A procedure with no input is called with none.
                    params: input === undefined ? [] : [input],
                    ...(auth ? { token } : {}),
                }),
            });
            let data = null;
            let text = "";
            // A copy to read as text when the answer is no JSON: an error
            // page from something in front of the site (vercelGate).
            const copy = response.clone?.();
            try {
                data = await response.json();
            } catch {
                text = (await copy?.text().catch(() => "")) ?? "";
            }
            if (data?.type === "Success") return data.value;
            const raw =
                typeof data?.error === "string" && data.error
                    ? data.error
                    : `the site answered ${response.status}`;
            const { code, message } = explain(raw, {
                // A 404 with no RPC answer: the site has no such service.
                status: data && response.status === 404 ? 0 : response.status,
                method: `${service}.${method}`,
                site: baseUrl,
                gate: !data && vercelGate(response, text),
            });
            throw new SiteError(message, { status: response.status, code });
        },
        /** PUT bytes to an address on the site, as the signed-in account. */
        async put(url, bytes, headers = {}) {
            if (!token)
                throw new SiteError(NOT_SIGNED_IN, { code: "NOT_SIGNED_IN" });
            if (new URL(url).origin !== new URL(baseUrl).origin)
                throw new SiteError(
                    `the upload address ${url} is not on ${baseUrl}; nothing was sent`,
                    { code: "UPLOAD_ADDRESS" }
                );
            const response = await send(url, {
                method: "PUT",
                headers: {
                    Authorization: `Bearer ${token}`,
                    "Content-Type": "application/octet-stream",
                    ...headers,
                },
                body: bytes,
            });
            if (response.ok) return;
            let reason = "";
            try {
                const text = await response.text();
                try {
                    reason = JSON.parse(text).error ?? text;
                } catch {
                    reason = text;
                }
            } catch {
                // The status says enough.
            }
            throw new SiteError(
                `the site refused the upload (${response.status})${
                    reason ? `: ${String(reason).slice(0, 300)}` : ""
                }`,
                { status: response.status, code: "UPLOAD_REFUSED" }
            );
        },
        /**
         * PUT bytes to an address in the site's storage that the site
         * signed for this upload. The address is the credential: the
         * session token is never sent here, only the headers the site
         * said to send. Tried once more when the connection fails or the
         * storage is briefly unavailable. Answers "stored", or "exists"
         * when the storage already holds the object (an address creates
         * its object once, so a repeat after a lost answer is refused).
         */
        async upload(url, bytes, headers = {}) {
            let failure = null;
            for (let attempt = 0; attempt < 2; attempt++) {
                let response;
                try {
                    response = await fetch(url, {
                        method: "PUT",
                        headers,
                        body: bytes,
                        // An address names one place; it is not followed
                        // anywhere else.
                        redirect: "error",
                    });
                } catch (error) {
                    failure = new SiteError(
                        `cannot reach the site's storage at ${
                            new URL(url).host
                        }: ${error?.cause?.message ?? error?.message ?? error}`,
                        { code: "UNREACHABLE" }
                    );
                    continue;
                }
                if (response.ok) return "stored";
                if (response.status === 412) return "exists";
                let reason = "";
                try {
                    reason = (await response.text())
                        .replace(/<[^>]*>/g, " ")
                        .replace(/\s+/g, " ")
                        .trim();
                } catch {
                    // The status says enough.
                }
                failure = new SiteError(
                    `the site's storage refused the upload (${
                        response.status
                    })${reason ? `: ${reason.slice(0, 300)}` : ""}`,
                    { status: response.status, code: "UPLOAD_REFUSED" }
                );
                if (response.status < 500) break;
            }
            throw failure;
        },
        send,
    };
}
