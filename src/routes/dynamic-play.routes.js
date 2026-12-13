
const fs = require("node:fs/promises");
const { verify } = require("../services/media.service");
const playbackLog = require("../services/playback-log");
const {rememberFormat} = require("../services/stream-format");

async function handleDynamicPlay(req, res, pathname) {
    if (!["GET", "HEAD"].includes(req.method)) {
        res.writeHead(405);
        return res.end();
    }

    const match = /^\/media\/([^/]+)\/video(?:\.(?:mkv|mp4))?$/.exec(pathname);
    const media = match && verify(match[1]);

    if (!media) {
        res.writeHead(404);
        return res.end();
    }

    playbackLog.record(`Requisição ${req.method} de vídeo${req.headers.range ? ' com Range' : ''}.`);

    let source;
    if (media.hash) {
        const {getProviders}=require('../services/provider.service');
        if (/^[a-f0-9]{40}$/.test(media.hash) &&
            (await getProviders()).some(p=>p.id===media.provider)) source=media;
    } else {
        const registry=JSON.parse(await fs.readFile('data/approved-torrents.json','utf8'));
        source=registry.find(item=>item.enabled && item.id===media.sourceId &&
            /^[a-zA-Z0-9_.-]+\.torrent$/.test(item.torrentFile));
    }
    if (!source) {
        playbackLog.record('Resposta HTTP 404: fonte não encontrada ou desativada.');
        return res.writeHead(404).end();
    }

    const engine = await import(
        "../engine/torrent.service.mjs"
    );

    let lease, failed=false;
    let closed = false;
    let stream;
    let timer;

    function finish() {
        closed = true;

        clearTimeout(timer);

        if (stream) stream.destroy();

        lease?.release(failed);
    }

    res.once("close", finish);
    res.once("finish", finish);

    function refreshTimeout() {
        clearTimeout(timer);

        timer = setTimeout(() => {
            playbackLog.record('Transmissão interrompida: 60 segundos sem dados.');
            failed=true; res.destroy();
        }, 60000);
    }

    try {
        if (res.destroyed) return;
        lease=await engine.acquire(source);
        const video=lease.video;
        rememberFormat(media,video.name);
        if (closed) {
            return finish();
        }

        const size = video.length;
        let start = 0;
        let end = size - 1;
        let status = 200;

        const headers = {
            "Content-Type": /\.mkv$/i.test(video.name)
                ? "video/x-matroska"
                : "video/mp4",
            "Accept-Ranges": "bytes",
            "Cache-Control": "private, no-store",
            "X-Accel-Buffering": "no"
        };

        if (req.headers.range) {
            const range =
                /^bytes=(\d*)-(\d*)$/.exec(
                    req.headers.range
                );

            if (!range || (!range[1] && !range[2])) {
                playbackLog.record('Resposta HTTP 416: Range inválido.');
                res.writeHead(416, {
                    "Content-Range": `bytes */${size}`
                });
                return res.end();
            }

            if (!range[1]) {
                start = Math.max(0, size - Number(range[2]));
            } else {
                start = Number(range[1]);
                if (range[2]) {
                    end = Math.min(Number(range[2]), size - 1);
                }
            }

            if (
                !Number.isSafeInteger(start) ||
                !Number.isSafeInteger(end) ||
                start >= size ||
                start > end
            ) {
                playbackLog.record('Resposta HTTP 416: Range fora do arquivo.');
                res.writeHead(416, {
                    "Content-Range": `bytes */${size}`
                });
                return res.end();
            }

            status = 206;

            headers["Content-Range"] =
                `bytes ${start}-${end}/${size}`;
        }

        headers["Content-Length"] = end - start + 1;

        res.writeHead(status, headers);
        playbackLog.record(`Resposta HTTP ${status}: ${req.method}, ${headers['Content-Length']} bytes${status === 206 ? ', intervalo parcial' : ''}.`);

        if (req.method === "HEAD") return res.end();

        stream = video.createReadStream({start, end});

        stream.on("error", () => { playbackLog.record('Falha de leitura durante a transmissão.'); failed=true; res.destroy(); });
        if (end===0) {
            refreshTimeout();
            stream.once("data",chunk=>res.end(chunk.subarray(0,1)));
            return;
        }
        stream.on("data", refreshTimeout);

        refreshTimeout();
        stream.pipe(res);

    } catch (error) {
        playbackLog.record(`Falha ao preparar resposta: HTTP ${error.status || 503}.`);
        failed=true;
        if (res.destroyed) return;

        if (!res.headersSent) {
            res.writeHead(error.status || 503);
            res.end("Media indisponivel ou servidor ocupado");
        } else {
            res.destroy();
        }
    }
}

module.exports = { handleDynamicPlay };
