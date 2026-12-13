const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");

const base = path.resolve(__dirname, "../..");
const providersPath = path.join(base, "data/providers.json");
const passwordPath = path.join(base, "data/admin.key");
const htmlPath = path.join(base, "admin/index.html");

function send(res, status, data) {
    res.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store"
    });

    res.end(JSON.stringify(data));
}

async function authenticated(req) {
    const password = (await fs.readFile(
        passwordPath, "utf8"
    )).trim();

    const expected = Buffer.from(
        "Basic " + Buffer.from(
            "admin:" + password
        ).toString("base64")
    );

    const actual = Buffer.from(
        req.headers.authorization || ""
    );

    return expected.length === actual.length &&
        crypto.timingSafeEqual(expected, actual);
}

async function readProviders() {
    return JSON.parse(
        await fs.readFile(providersPath, "utf8")
    );
}

async function saveProviders(providers) {
    const tmp = providersPath + ".tmp";

    await fs.writeFile(
        tmp,
        JSON.stringify(providers, null, 2),
        { mode: 0o600 }
    );

    await fs.rename(tmp, providersPath);
}

async function readBody(req) {
    let body = "";

    for await (const chunk of req) {
        body += chunk.toString();

        if (Buffer.byteLength(body) > 16384) {
            throw new Error("Requisicao muito grande");
        }
    }

    return JSON.parse(body);
}

let queue = Promise.resolve();

async function handleAdmin(req, res, pathname) {
    if (!await authenticated(req)) {
        res.writeHead(401, {
            "WWW-Authenticate": 'Basic realm="Fusion"',
            "Cache-Control": "no-store"
        });

        res.end("Autenticacao necessaria");
        return;
    }

    res.removeHeader("Access-Control-Allow-Origin");

    if (
        req.method === "GET" &&
        (pathname === "/admin" || pathname === "/admin/")
    ) {
        const html = await fs.readFile(htmlPath, "utf8");

        res.writeHead(200, {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Frame-Options": "DENY"
        });

        res.end(html);
        return;
    }

    if (
        pathname === "/admin/providers" &&
        req.method === "GET"
    ) {
        return send(res, 200, await readProviders());
    }

    if (
        pathname === "/admin/providers" &&
        req.method === "POST"
    ) {
        if (
            req.headers.origin !== require("../config").origin ||
            req.headers["x-admin-request"] !== "1" ||
            !req.headers["content-type"]?.startsWith(
                "application/json"
            )
        ) {
            return send(res, 403, {error: "Forbidden"});
        }

        let body;

        try {
            body = await readBody(req);
        } catch {
            return send(res, 400, {error: "JSON invalido"});
        }

        const operation = queue.then(async () => {
            let providers = await readProviders();

            if (!body) return send(res,400,{error:"Dados inválidos"});
            if (body.action === "add" || body.action === "edit") {
                const editing = body.action === "edit";
                const provider = editing && providers.find(p => p.id === body.id);
                if (editing && !provider) return send(res, 404, {error: "Provedor não encontrado"});
                let url;

                try {
                    url = new URL(body.url);
                    if (providers.some(p => p.id !== provider?.id && p.url === url.href)) throw Error();
                    if (url.href !== provider?.url) await require('../services/network').resolvePublic(url);
                } catch {
                    return send(res, 400, {
                        error: "URL duplicada ou inválida. Use HTTPS público na porta 443."
                    });
                }

                if (
                    url.protocol !== "https:" ||
                    url.username ||
                    url.password ||
                    !url.pathname.endsWith("/manifest.json") ||
                    typeof body.name !== "string" ||
                    !body.name.trim() ||
                    body.name.length > 100 ||
                    (!editing && providers.length >= 50)
                ) {
                    return send(res, 400, {
                        error: "Provedor invalido"
                    });
                }

                const changes = {name: body.name.trim(), url: url.href};
                if (editing) Object.assign(provider, changes);
                else providers.push({
                    id: crypto.randomUUID(),
                    ...changes,
                    approved: true, enabled: true
                });

            } else if (body.action === "move") {
                const index = providers.findIndex(p => p.id === body.id);
                if (index < 0) return send(res, 404, {error: "Provedor não encontrado"});
                if (body.direction !== -1 && body.direction !== 1) {
                    return send(res, 400, {error: "Direção inválida"});
                }
                const destination = index + body.direction;
                if (destination < 0 || destination >= providers.length) return send(res, 200, providers);
                [providers[index], providers[destination]] = [providers[destination], providers[index]];

            } else if (body.action === "toggle") {
                providers = providers.map(p =>
                    p.id === body.id
                        ? {...p, approved:true, enabled: !p.enabled}
                        : p
                );

            } else if (body.action === "delete") {
                providers = providers.filter(
                    p => p.id !== body.id
                );

            } else {
                return send(res, 400, {
                    error: "Acao invalida"
                });
            }

            await saveProviders(providers);
            send(res, 200, providers);
        });

        queue = operation.catch(() => {});
        await operation;
        return;
    }


    if (pathname === "/admin/playback-log/clear" && req.method === "POST") {
        if (req.headers.origin !== require("../config").origin ||
            req.headers["x-admin-request"] !== "1") {
            return send(res, 403, {error: "Forbidden"});
        }

        require("../services/playback-log").clear();
        return send(res, 200, {ok: true});
    }

    if (
        pathname === "/admin/stats" &&
        req.method === "GET"
    ) {
        const { getCacheStats } =
            require("../services/cache.service");

        const os = require("node:os");
        const cache = await getCacheStats();
        const engine = await import("../engine/torrent.service.mjs");

        return send(res, 200, {
            cache,
            streaming: engine.getStats(),
            playbackLog: require('../services/playback-log').recent(),
            system: {
                totalMemory: os.totalmem(),
                freeMemory: os.freemem(),
                uptime: os.uptime(),
                loadAverage: os.loadavg()
            }
        });
    }

    send(res, 404, {error: "Not found"});
}

module.exports = { handleAdmin };
