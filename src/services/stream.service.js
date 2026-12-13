const fs = require("node:fs/promises");

const {
    searchProviders
} = require("./provider.service");

const {
    sign
} = require("./media.service");

const BASE = require("../config").base;

const {validURL} = require('./network');
const {streamSuffix} = require('./stream-format');

function remoteSource(item,type,id) {
    const hash = item.infoHash;
    const idx = item.fileIdx ?? null;
    if (typeof hash !== 'string' || !/^[a-f0-9]{40}$/i.test(hash) ||
        (idx !== null && (!Number.isSafeInteger(idx) || idx < 0))) return null;
    return {hash:hash.toLowerCase(), fileIdx:idx, provider:item.providerId, type,id};
}

function seederLabel(item) {
    const candidates = [
        item.seeders,
        item.seeds,
        item.behaviorHints?.seeders,
        ...[item.title, item.description, item.name].map(text =>
            typeof text === 'string'
                ? /(?:👤\s*|\b(?:seeders|seeds|semeadores)\s*:\s*)(\d+)(?![\d.,])/iu.exec(text)?.[1]
                : undefined)
    ];
    for (const value of candidates) {
        if (typeof value !== 'number' && !(typeof value === 'string' && /^\d+$/.test(value))) continue;
        const count = Number(value);
        if (Number.isSafeInteger(count) && count >= 0) return 'Seeders: ' + count;
    }
    return 'Seeders: não informado';
}

async function getStreams(type, id) {
    const registry = JSON.parse(
        await fs.readFile(
            "data/approved-torrents.json", "utf8"
        )
    );

    const local = JSON.parse(
        await fs.readFile("data/library.json", "utf8")
    );

    const remote = await searchProviders(type, id);

    const streams = [];

    for (const item of local[`${type}:${id}`] || []) {
        if (!validURL(item.url)) continue;

        streams.push({
            name: "Fusion",
            title: item.title || "Biblioteca pessoal",
            url: item.url
        });
    }

    const hashes = new Set();
    for (const item of remote) {
        const entry = {
            name: item.providerName,
            title: String(item.title || item.description || item.name || 'Vídeo').slice(0,500)
        };
        if (validURL(item.url)) streams.push({...entry,url:item.url});
        const source = remoteSource(item,type,id);
        if (!source) continue;
        const key = source.hash + ':' + source.fileIdx;
        if (hashes.has(key)) continue;
        hashes.add(key);
        const token = sign({...source,exp:Date.now()+86400000});
        streams.push({
            ...entry,
            title: seederLabel(item) + '\n' + entry.title,
            url: BASE+'/media/'+token+'/video'+streamSuffix(source,item.behaviorHints?.filename || item.title)
        });
    }

    for (const item of registry) {
        if (!item.enabled ||
            item.type !== type ||
            item.mediaId !== id) continue;

        const token = sign({
            sourceId: item.id,
            exp: Date.now() + 24 * 60 * 60 * 1000
        });

        streams.push({
            name: "BitTorrent",
            title: seederLabel(item) + "\n" + (item.title || "Streaming progressivo"),
            url: `${BASE}/media/${token}/video${streamSuffix({sourceId:item.id},item.title)}`
        });
    }

    const seen = new Set();

    return streams.filter(item => {
        if (seen.has(item.url)) return false;
        seen.add(item.url);
        return true;
    });
}

module.exports = { getStreams, remoteSource, seederLabel };
