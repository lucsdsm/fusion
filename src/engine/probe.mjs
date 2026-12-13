import http from 'node:http';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';
import playbackLog from '../services/playback-log.js';

const safe = value => String(value ?? 'desconhecido').replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 40);

export function describeProbe(streams, format, name) {
    function track(kind) {
        const tracks=streams.filter(s=>s.codec_type===kind && !s.disposition?.attached_pic);
        return tracks.find(s=>s.disposition?.default) || tracks[0];
    }
    const v=track('video'), a=track('audio');
    const container=safe(format?.format_name);
    const details=`Contêiner: ${container}; vídeo: ${safe(v?.codec_name)}, ${safe(v?.width)}x${safe(v?.height)}, pixels ${safe(v?.pix_fmt)}, nível ${safe(v?.level)}; áudio: ${a ? safe(a.codec_name) : 'ausente'}`;
    const reasons=[];
    if (!(format?.format_name || '').split(',').includes(/\.mkv$/i.test(name)?'matroska':'mov')) reasons.push('contêiner não aceito');
    if (v?.codec_name==='h264') {
        if (v.pix_fmt!=='yuv420p') reasons.push('formato de pixels H.264 diferente de yuv420p');
        if (v.level>42) reasons.push('nível H.264 acima de 4.2');
    } else if (v?.codec_name==='hevc') {
        const profile = {Main: 'yuv420p', 'Main 10': 'yuv420p10le'};
        if (!Object.hasOwn(profile,v.profile) || v.pix_fmt!==profile[v.profile]) {
            reasons.push('perfil ou formato de pixels HEVC incompatível');
        }
        if (!(v.level>0 && v.level<=153)) reasons.push('nível HEVC inválido ou acima de 5.1');
    } else {
        reasons.push('vídeo diferente de H.264 ou HEVC');
    }
    if (v?.width>1920 || v?.height>1080) reasons.push('resolução acima de 1080p');
    if (a && !['aac','ac3','eac3','mp3'].includes(a.codec_name)) reasons.push('codec de áudio não aceito');
    return {details, reasons, codec:(v?.codec_name==='hevc'?'HEVC':'H.264')+' / '+(a?.codec_name?.toUpperCase() || 'sem áudio')};
}

// Permit seeks to the MP4 index without downloading the entire file.
export async function probe(file, torrent) {
    const route = '/'+randomUUID();
    const server = http.createServer((req,res)=>{
        const range = /^bytes=(\d+)-$/.exec(req.headers.range || '');
        const start = Number(range?.[1] || 0);
        if (req.url!==route || start>=file.length || (req.headers.range && !range)) {
            res.writeHead(416).end();
            return;
        }
        res.setHeader('Accept-Ranges','bytes');
        res.setHeader('Content-Length',file.length-start);
        if (range) res.setHeader('Content-Range','bytes '+start+'-'+(file.length-1)+'/'+file.length);
        res.writeHead(range ? 206 : 200);
        const started=performance.now();
        let firstByte, bytes=0;
        let input;
        res.once('close',()=>{
            input?.destroy();
            const elapsed=Math.round(performance.now()-started);
            playbackLog.record(`Leitura FFprobe: bytes ${start}–${file.length-1}; primeiro byte ${firstByte==null?'não recebido':firstByte+' ms'}; ${bytes} bytes lidos em ${elapsed} ms.`);
        });
        try {
            input=file.createReadStream({start});
            input.once('error',()=>res.destroy());
            input.on('data',chunk=>{
                firstByte ??= Math.round(performance.now()-started);
                bytes+=chunk.length;
            });
            input.pipe(res);
        } catch { res.destroy(); }
    });
    await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
    try {
        const {stdout}=await promisify(execFile)('ffprobe',[
            '-v','error','-protocol_whitelist','tcp,http','-format_whitelist','mov,matroska',
            '-probesize','2097152','-analyzeduration','2000000',
            '-show_entries','format=format_name:stream=codec_type,codec_name,profile,width,height,pix_fmt,level:stream_disposition=default,attached_pic',
            '-of','json','http://127.0.0.1:'+server.address().port+route
        ],{timeout:30000,killSignal:'SIGKILL',maxBuffer:262144});
        const {streams,format}=JSON.parse(stdout);
        const result=describeProbe(streams,format,file.name);
        playbackLog.record(result.details);
        if (result.reasons.length) {
            playbackLog.record('Rejeitado: '+result.reasons.join('; '));
            throw Object.assign(Error('Formato ou codec incompatível'),{status:415});
        }
        playbackLog.record('Análise de formato aprovada.');
        return result.codec;
    } catch (error) {
        if (error.killed && error.signal==='SIGKILL') {
            playbackLog.record(`Tempo limite do FFprobe: ${torrent.numPeers} pares conectados; vídeo em cache: ${file.downloaded} bytes.`);
            error.code='PROBE_TIMEOUT';
        }
        throw error;
    } finally {
        server.close();
        server.closeAllConnections();
    }
}
