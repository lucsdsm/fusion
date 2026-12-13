import http from 'node:http';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';

// Permit seeks to the MP4 index without downloading the entire file.
export async function probe(file) {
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
        try {
            const input=file.createReadStream({start});
            res.on('close',()=>input.destroy());
            input.on('error',()=>res.destroy()).pipe(res);
        } catch { res.destroy(); }
    });
    await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
    try {
        const {stdout}=await promisify(execFile)('ffprobe',[
            '-v','error','-protocol_whitelist','tcp,http','-format_whitelist','mov,matroska',
            '-probesize','2097152','-analyzeduration','2000000',
            '-show_entries','format=format_name:stream=codec_type,codec_name,width,height,pix_fmt,level:stream_disposition=default,attached_pic',
            '-of','json','http://127.0.0.1:'+server.address().port+route
        ],{timeout:30000,killSignal:'SIGKILL',maxBuffer:262144});
        const {streams,format}=JSON.parse(stdout);
        function track(kind) {
            const tracks=streams.filter(s=>s.codec_type===kind && !s.disposition?.attached_pic);
            return tracks.find(s=>s.disposition?.default) || tracks[0];
        }
        const v=track('video'), a=track('audio');
        const mkv=/\.mkv$/i.test(file.name);
        if (!format.format_name.split(',').includes(mkv?'matroska':'mov') ||
            v?.codec_name!=='h264' || v.pix_fmt!=='yuv420p' || v.width>1920 || v.height>1080 ||
            v.level>42 || (a && !['aac','ac3','eac3','mp3'].includes(a.codec_name)))
            throw Object.assign(Error('Formato ou codec incompatível'),{status:415});
        return 'H.264 / '+(a?.codec_name.toUpperCase() || 'sem áudio');
    } finally {
        server.close();
        server.closeAllConnections();
    }
}
