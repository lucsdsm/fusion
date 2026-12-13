const fs = require("node:fs/promises");
const path = require("node:path");

const dataDir = path.resolve(__dirname, "../../data");

async function readJSON(name) {
    return JSON.parse(
        await fs.readFile(
            path.join(dataDir, name), "utf8"
        )
    );
}

async function getProviders() {
    const providers = await readJSON("providers.json");
    return providers.filter(p=>p.enabled && p.approved === true);
}

async function queryProvider(provider, type, id) {
    const manifest = new URL(provider.url);

    if (
        manifest.protocol !== "https:" ||
        manifest.username ||
        manifest.password ||
        !manifest.pathname.endsWith("/manifest.json")
    ) {
        return [];
    }

    const endpoint = new URL(manifest);

    endpoint.pathname = manifest.pathname.replace(
        /manifest\.json$/,
        `stream/${type}/${encodeURIComponent(id)}.json`
    );

    const data = await require('./network').readProvider(endpoint);

    if (!Array.isArray(data.streams)) return [];

    return data.streams.slice(0, 100).map(stream => ({
        ...stream,
        providerId: provider.id, providerName: provider.name
    }));
}

async function searchProviders(type, id) {
    const providers = await getProviders();

    const results = await Promise.allSettled(
        providers.map(provider =>
            queryProvider(provider, type, id)
        )
    );

    return results.flatMap(result =>
        result.status === "fulfilled"
            ? result.value
            : []
    );
}

module.exports = {
    getProviders,
    searchProviders
};
