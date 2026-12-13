const fs = require("node:fs/promises");
const path = require("node:path");

const CACHE_DIR = path.resolve(__dirname, "../../cache");

async function directorySize(directory, totals) {


    const entries = await fs.readdir(directory, {
        withFileTypes: true
    }).catch(e=>{ if(e.code==="ENOENT") return []; throw e; });

    for (const entry of entries) {
        const fullPath = path.join(directory, entry.name);

        if (entry.isDirectory()) {
            await directorySize(fullPath, totals);
        } else if (entry.isFile()) {
            const stat = await fs.stat(fullPath).catch(e=>{if(e.code!=="ENOENT") throw e;});
            if (!stat) continue;
            totals.bytes += stat.size;
            totals.diskBytes += stat.blocks * 512;
        }
    }


}

async function getCacheStats() {
    await fs.mkdir(CACHE_DIR, { recursive: true });

    const totals = {bytes:0,diskBytes:0};
    await directorySize(CACHE_DIR, totals);
    const {bytes,diskBytes} = totals;
    const disk = await fs.statfs(CACHE_DIR);

    return {
        bytes, diskBytes,
        usedGB: bytes / 1024 ** 3,
        availableDiskGB:
            Number(disk.bavail) *
            Number(disk.bsize) / 1024 ** 3
    };
}

module.exports = {
    getCacheStats
};

module.exports.startup = function startup() {
    const sync = require('node:fs');
    const dir = path.join(CACHE_DIR,'downloads');
    sync.mkdirSync(dir,{recursive:true,mode:0o700});
    if (sync.realpathSync(dir)!==dir) throw Error('Cache inválido');
    for (const name of ['dynamic','bunny','test']) {
        sync.rmSync(path.join(dir,name),{recursive:true,force:true});
    }
};
