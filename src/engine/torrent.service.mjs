import WebTorrent from 'webtorrent';
import PieceStore from './piece-store.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import dgram from 'node:dgram';
import {probe} from './probe.mjs';
import network from '../services/network.js';
import cache from '../services/cache.service.js';
import playbackLog from '../services/playback-log.js';

const root=path.resolve('cache/downloads/dynamic');
const limit=15*1024**3;
const pieceLimit=16*1024**2;
const gib=bytes=>(bytes/1024**3).toFixed(2)+' GiB';
const mib=bytes=>(bytes/1024**2).toFixed(2)+' MiB';

export function metadataProblems(t) {
    const problems=[];
    if (!Number.isSafeInteger(t.length) || t.length<=0) problems.push('tamanho total do torrent inválido');
    if (!Number.isSafeInteger(t.pieceLength) || t.pieceLength<=0) problems.push('tamanho da peça inválido');
    else if (t.pieceLength>pieceLimit) problems.push('tamanho da peça excede 16 MiB');
    if (t.files.some(f=>!Number.isSafeInteger(f.length)||f.length<0)) problems.push('tamanho de arquivo inválido nos metadados');
    return problems;
}
let session, lastError, idle;
let queue=Promise.resolve();
function serialize(fn) {
    const result=queue.then(fn);
    queue=result.catch(()=>{});
    return result;
}

function socket() {
    const udp=dgram.createSocket('udp4');
    const send=udp.send.bind(udp);
    udp.send=(buf,offset,length,port,host,cb)=>{
        if (!network.publicIP(host)) return queueMicrotask(()=>cb?.(Error('IP bloqueado')));
        send(buf,offset,length,port,host,cb);
    };
    return udp;
}

export function choose(files,source) {
    const videos=files.filter(f=>f.length && /\.(mp4|m4v|mkv)$/i.test(f.name));
    if (source.fileIdx!=null) {
        const f=files[source.fileIdx];
        return videos.includes(f)?f:null;
    }
    if (source.type==='series' && videos.length>1) {
        const [,season,episode]=source.id.split(':');
        if (!episode) return null;
        const pattern=new RegExp('(?:^|[^a-z0-9])(?:s0*'+Number(season)+'[ ._-]*e|0*'+Number(season)+'x)0*'+Number(episode)+'(?![0-9])','i');
        const matches=videos.filter(f=>pattern.test(f.name));
        return matches.length===1?matches[0]:null;
    }
    return videos.sort((a,b)=>b.length-a.length)[0];
}

async function close() {
    clearTimeout(idle);
    const old=session;
    session=null;
    if (old && !old.client.destroyed) await new Promise(ok=>old.client.destroy(ok));
    await fs.rm(root,{recursive:true,force:true,maxRetries:3});
}

function expire(s, duration) {
    clearTimeout(idle);
    const expiresAt=s.expiresAt=Date.now()+duration;
    idle=setTimeout(()=>{
        serialize(async()=>{
            if (s===session && !s.requests && s.expiresAt===expiresAt) await close();
        }).catch(()=>{lastError='Erro de limpeza';});
    },duration).unref();
}

async function prepareVideo(s) {
    clearTimeout(idle);
    s.expiresAt=null;
    try {
        s.codec=await probe(s.file,s.torrent);
        if (s.failed) throw Error('Sessão encerrada');
        s.retryUntil=null;
        lastError=null;
        return lease(s);
    } catch(err) {
        if (err.code==='PROBE_TIMEOUT') {
            playbackLog.record('Falha na etapa análise do arquivo: análise excedeu o tempo limite.');
            lastError='Análise excedeu o tempo limite';
            s.retryUntil ??= Date.now()+120000;
            const remaining=s.retryUntil-Date.now();
            if (!s.failed && !s.torrent.destroyed && remaining>0) {
                expire(s,remaining);
                playbackLog.record('Sessão e peças mantidas temporariamente para nova tentativa da mesma fonte.');
                throw err;
            }
        } else {
            lastError=err.status===415?'Arquivo ou codec incompatível':'Falha de rede ou análise';
            const reason=err.status===415?'formato rejeitado':err.code==='ENOENT'?'FFprobe indisponível':'falha de rede ou análise';
            playbackLog.record('Falha na etapa análise do arquivo: '+reason+'.');
        }
        await close();
        throw err;
    }
}

function lease(s) {
    clearTimeout(idle);
    s.expiresAt=null;
    s.requests++;
    let released=false;
    return {video:s.file,release(failed=false) {
        if (released || s!==session) return;
        released=true;
        if (--s.requests) return;
        function cleanup() {
            serialize(async()=>{ if (s===session && !s.requests) await close(); })
                .catch(()=>{lastError='Erro de limpeza';});
        }
        if (failed) cleanup();
        else expire(s,600000);
    }};
}

export function acquire(source) {
    return serialize(async()=>{
        const identity=JSON.stringify([source.hash||source.torrentFile,source.fileIdx,source.id]);
        if (session?.identity===identity && !session.failed && !session.torrent.destroyed) {
            if (session.codec) return lease(session);
            if (Date.now()<session.retryUntil) {
                playbackLog.record('Nova análise da mesma fonte, reaproveitando as peças em cache.');
                return prepareVideo(session);
            }
        }
        if (session?.requests) throw Object.assign(Error('Ocupado'),{status:409});
        await close();
        await fs.mkdir(root,{recursive:true,mode:0o700});
        const stats=await cache.getCacheStats();
        const budget=Math.min(limit-stats.bytes,(stats.availableDiskGB-5)*1024**3);
        if (budget<=0) {
            playbackLog.record(`Armazenamento insuficiente: cache lógico ${gib(stats.bytes)} de ${gib(limit)}; disco livre ${stats.availableDiskGB.toFixed(2)} GiB; reserva 5 GiB; limite disponível ${gib(budget)}.`);
            throw Object.assign(Error('Espaço insuficiente'),{status:507});
        }
        const input=source.hash || await fs.readFile(path.join('data/torrents',source.torrentFile));
        const client=new WebTorrent({utp:false,lsd:false,webSeeds:false,tracker:false,
            dht:{socket:socket()},natUpnp:false,natPmp:false,maxConns:35,
            downloadLimit:5*1024**2,uploadLimit:512*1024});
        const s=session={identity,client,requests:0};
        playbackLog.record('Iniciando busca de metadados do torrent.');
        lastError=null;
        try {
            s.file=await new Promise((resolve,reject)=>{
                const timer=setTimeout(()=>fail(Error('Timeout')),45000);
                function fail(err) {
                    clearTimeout(timer);
                    if (session!==s) return;
                    s.failed=true;
                    reject(err);
                    serialize(async()=>{ if (session===s) await close(); }).catch(()=>{lastError='Erro de limpeza';});
                }
                client.on('error',fail);
                let store, file;
                class Store extends PieceStore {
                    constructor(size) {
                        super(size);
                        store=this;
                    }
                }
                const t=s.torrent=client.add(input,{path:root,store:Store,storeCacheSlots:2,deselect:true},()=>{
                    clearTimeout(timer);
                    resolve(file);
                });
                const valid=t._validAddr.bind(t);
                t._validAddr=addr=>valid(addr) && network.publicIP(addr.slice(0,addr.lastIndexOf(':')).replace(/^\[|\]$/g,''));
                t.on('error',fail);
                t.once('metadata',()=>{
                    const problems=metadataProblems(t);
                    playbackLog.record(`Metadados: torrent ${Number.isFinite(t.length)?gib(t.length):'inválido'}; limite disponível ${gib(budget)}; cache lógico ${gib(stats.bytes)} de ${gib(limit)}; disco livre ${stats.availableDiskGB.toFixed(2)} GiB; reserva 5 GiB; peça ${Number.isFinite(t.pieceLength)?mib(t.pieceLength):'inválida'} (limite 16 MiB); arquivos ${t.files.length}.`);
                    if (!problems.length) {
                        file=choose(t.files,source);
                        if (!file) {
                            fail(Object.assign(Error('Arquivo ausente ou ambíguo'),{status:415}));
                            t.destroy();
                            return;
                        }
                        if (!store.configure(file,t.length,budget,path.join(root,'pieces'))) {
                            problems.push('peças do vídeo selecionado excedem o limite disponível ou têm intervalo inválido');
                        } else {
                            playbackLog.record(`Vídeo selecionado: ${gib(file.length)}; peças necessárias no cache: ${gib(store.storage.length)}.`);
                        }
                    }
                    if (problems.length) {
                        playbackLog.record('Metadados rejeitados: '+problems.join('; ')+'.');
                        fail(Object.assign(Error('Limite excedido'),{status:507}));
                        t.destroy();
                    }
                });
            });
        } catch(err) {
            const reason=err.status===415?'arquivo ausente ou episódio ambíguo':err.status===507?'limite de armazenamento':'falha de rede ou metadados';
            playbackLog.record('Falha na etapa metadados: '+reason+'.');
            lastError=({415:'Arquivo ou codec incompatível',507:'Limite de armazenamento'})[err.status] || 'Falha de metadados, rede ou análise';
            await close();
            throw err;
        }
        playbackLog.record('Arquivo de vídeo selecionado; iniciando análise de formato.');
        return prepareVideo(s);
    });
}

export function getStats() {
    const t=session?.torrent;
    const state = !t ? 'idle' : session.requests ? 'serving' :
        session.expiresAt ? 'waiting' : 'preparing';
    return {active:!!t,state,
        idleSeconds:session?.expiresAt ? Math.max(0, Math.ceil((session.expiresAt-Date.now())/1000)) : 0,
        title:session?.file?.name || t?.name,progress:session?.file?.progress||0,
        peers:t?.numPeers||0,downloaded:t?.downloaded||0,downloadSpeed:t?.downloadSpeed||0,
        uploadSpeed:t?.uploadSpeed||0,activeRequests:session?.requests||0,codec:session?.codec,lastError};
}
