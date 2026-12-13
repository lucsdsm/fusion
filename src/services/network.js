const dns = require('node:dns').promises;
const https = require('node:https');
const ip = require('ipaddr.js');

function publicIP(host) {
    try {
        const addr = ip.parse(host);
        if (addr.range() !== 'unicast' || host.includes('%')) return false;
        if (addr.kind() === 'ipv6') return addr.match(ip.parse('2000::'),3)
            && !addr.match(ip.parse('2001::'),23) && !addr.match(ip.parse('3fff::'),20);
        return !addr.match(ip.parse('192.0.0.0'),24) && host !== '168.63.129.16';
    } catch { return false; }
}

function validURL(value) {
    try {
        const u = new URL(value);
        const host = u.hostname.replace(/^\[|\]$/g,'');
        return u.protocol === 'https:' && !u.username && !u.password &&
            (ip.isValid(host) ? publicIP(host) : host.includes('.') &&
             !/(^|\.)(localhost|local|internal)\.?$/i.test(host));
    } catch { return false; }
}

async function resolvePublic(url) {
    if (!validURL(url) || url.port || url.hash) throw Error('URL inválida');
    const records = await dns.lookup(url.hostname.replace(/^\[|\]$/g,''), {all:true});
    if (!records.length || records.some(r=>!publicIP(r.address))) throw Error('DNS inválido');
    return records.find(r=>r.family===4) || records[0];
}

async function readProvider(url) {
    const signal = AbortSignal.timeout(12000);
    const record = await resolvePublic(url);
    return new Promise((resolve,reject)=>{
        const req = https.get(url, {
            signal, agent:false, family:record.family,
            lookup: (_,opts,cb)=>cb(null,record.address,record.family),
            headers:{Accept:'application/json'}
        }, async res=>{
            try {
                if (res.statusCode !== 200) throw Error('Resposta inválida');
                const chunks = [];
                let bytes = 0;
                for await (const chunk of res) {
                    if ((bytes += chunk.length)>2097152) throw Error('Resposta excessiva');
                    chunks.push(chunk);
                }
                resolve(JSON.parse(Buffer.concat(chunks).toString()));
            } catch(e) { res.destroy(); reject(e); }
        });
        req.on('error',reject);
    });
}
module.exports = {publicIP,validURL,resolvePublic,readProvider};
