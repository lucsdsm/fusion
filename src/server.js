const { handleDynamicPlay } = require("./routes/dynamic-play.routes");

const { handleAdmin } = require("./routes/admin.routes");
const http = require("node:http");
const manifest = require("./manifest");
const { getStreams } = require("./services/stream.service");

const HOST = "127.0.0.1";
const PORT = require("./config").port;

const server = http.createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Access-Control-Allow-Origin", "*");

    function send(status, data) {
        res.writeHead(status);
        res.end(JSON.stringify(data));
    }

    try {
        let pathname = new URL(
            req.url,
            "http://localhost"
        ).pathname;

        if (
            pathname === "/admin" ||
            pathname.startsWith("/admin/")
        ) {
            return await handleAdmin(req, res, pathname);
        }



        if (pathname.startsWith("/media/")) {
            return await handleDynamicPlay(
                req, res, pathname
            );
        }

        let protectedAddon = false;

        if (pathname.startsWith("/addon/")) {
            const fs = require("node:fs/promises");
            const crypto = require("node:crypto");

            const parts = pathname.split("/");

            const expected = Buffer.from(
                (await fs.readFile(
                    "data/addon.key", "utf8"
                )).trim()
            );

            const supplied = Buffer.from(parts[2] || "");

            if (
                supplied.length !== expected.length ||
                !crypto.timingSafeEqual(supplied, expected)
            ) {
                return send(404, {error: "Not found"});
            }

            pathname = "/" + parts.slice(3).join("/");
            protectedAddon = true;
        }

        if (
            (
                pathname === "/manifest.json" ||
                pathname.startsWith("/stream/")
            ) &&
            !protectedAddon
        ) {
            return send(404, {error: "Not found"});
        }

        if (req.method !== "GET") {
            return send(405, { error: "Method not allowed" });
        }

        if (pathname === "/health") {
            return send(200, {
                status: "online",
                service: "Fusion API"
            });
        }

        if (pathname === "/manifest.json") {
            return send(200, manifest);
        }

        const match = pathname.replace(/%3a/ig, ":").match(
            /^\/stream\/(movie|series)\/(tt\d+(?::\d+:\d+)?)\.json$/
        );

        if (match) {
            const [, type, id] = match;
            const streams = await getStreams(type, id);
            return send(200, { streams });
        }

        return send(404, { error: "Not found" });

    } catch (error) {
        console.error(error.code || "API error");
        if (res.headersSent) return res.destroy();
        return send(500, {
            error: "Internal server error"
        });
    }
});

require("./services/cache.service").startup();
server.listen(PORT, HOST, () => {
    console.log(`Fusion API: http://${HOST}:${PORT}`);
});
