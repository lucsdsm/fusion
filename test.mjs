import assert from 'node:assert/strict';
import manifest from './src/manifest.js';
assert.equal(manifest.name, 'Fusion');
import {choose,metadataProblems} from './src/engine/torrent.service.mjs';
import {mkdtemp, rm, stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import PieceStore from './src/engine/piece-store.mjs';
import {rememberFormat,streamSuffix} from './src/services/stream-format.js';
import {remoteSource,seederLabel} from './src/services/stream.service.js';
import {sign,verify} from './src/services/media.service.js';
import {publicIP,validURL} from './src/services/network.js';
import {describeProbe} from './src/engine/probe.mjs';
import playbackLog from './src/services/playback-log.js';
const files=['sample.txt','show.S01E02.mp4','show.S01E03.mkv'].map((name,length)=>({name,length}));
const series={type:'series',id:'tt123:1:2'};
assert.equal(choose(files,series),files[1]);
assert.equal(choose(files,{...series,id:'tt123:1:4'}),null);
assert.equal(choose(files,{fileIdx:0}),null);
assert.equal(choose(files,{fileIdx:2}),files[2]);
assert.equal(choose(files,{fileIdx:9}),null);
const metadata={length:100,pieceLength:1024,files:[{length:100}]};
assert.deepEqual(metadataProblems(metadata),[]);
assert.deepEqual(metadataProblems({...metadata,pieceLength:16*1024**2+1}),['tamanho da peça excede 16 MiB']);
assert.deepEqual(metadataProblems({...metadata,length:0,files:[{length:-1}]}),['tamanho total do torrent inválido','tamanho de arquivo inválido nos metadados']);
const item={infoHash:'A'.repeat(40),fileIdx:0,providerId:'test'};
assert.equal(remoteSource(item,'movie','tt1').fileIdx,0);
assert.equal(seederLabel({seeders:0,title:'👤 12'}),'Seeders: 0');
assert.equal(seederLabel({title:'1080p 👤 12 | 2 GB'}),'Seeders: 12');
assert.equal(seederLabel({description:'Seeders: 42'}),'Seeders: 42');
assert.equal(seederLabel({seeders:-1,title:'1080p'}),'Seeders: não informado');
const formatSource=remoteSource(item,'movie','tt1');
assert.equal(streamSuffix(formatSource), '');
assert.equal(streamSuffix(formatSource, 'episode.MKV'), '.mkv');
rememberFormat(formatSource, 'verified.m4v');
assert.equal(streamSuffix(formatSource, 'episode.MKV'), '.mp4');
assert.equal(streamSuffix({...formatSource,fileIdx:1}), '');
assert.equal(remoteSource({...item,fileIdx:-1}),null);
assert.equal(remoteSource({...item,infoHash:'file:///tmp/a'}),null);
assert.equal(verify(sign({exp:1})),null);
assert.equal(verify(sign({exp:Date.now()+10000})+'x'),null);
for(const ip of ['127.0.0.1','169.254.169.254','10.1.2.3','192.168.1.2','172.16.0.1','::1','::ffff:127.0.0.1','fc00::1','100.64.1.1']) assert(!publicIP(ip));
for(const url of ['https://2130706433','https://[::1]','http://example.com','https://user@example.org']) assert(!validURL(url));
const video={codec_type:'video',codec_name:'h264',pix_fmt:'yuv420p',width:1920,height:1080,level:42};
const audio={codec_type:'audio',codec_name:'aac'};
assert.deepEqual(describeProbe([video,audio],{format_name:'mov,mp4'},'video.mp4').reasons,[]);
const rejected=describeProbe([{...video,codec_name:'hevc',width:3840,height:2160}, {...audio,codec_name:'dts'}],{format_name:'matroska'},'video.mkv');
assert(rejected.reasons.includes('perfil ou formato de pixels HEVC incompatível'));
assert(rejected.reasons.includes('resolução acima de 1080p'));
assert(rejected.reasons.includes('codec de áudio não aceito'));
const hevc={...video,codec_name:'hevc',profile:'Main 10',height:800,pix_fmt:'yuv420p10le',level:120};
const mkv={format_name:'matroska,webm'};
const main10=describeProbe([hevc,{...audio,codec_name:'eac3'}],mkv,'video.mkv');
assert.deepEqual(main10.reasons,[]);
assert.equal(main10.codec,'HEVC / EAC3');
assert.deepEqual(describeProbe([{...hevc,level:156}],mkv,'video.mkv').reasons,
    ['nível HEVC inválido ou acima de 5.1']);
assert.deepEqual(describeProbe([{...video,level:43}],mkv,'video.mkv').reasons,
    ['nível H.264 acima de 4.2']);
for(let i=0;i<55;i++) playbackLog.record('evento '+i);
assert.equal(playbackLog.recent().length,50);
assert.equal(playbackLog.recent()[0].message,'evento 54');
playbackLog.clear();
assert.deepEqual(playbackLog.recent(),[]);
playbackLog.record('novo evento');
assert.equal(playbackLog.recent()[0].message,'novo evento');
const dir = await mkdtemp(join(tmpdir(), 'fusion-store-'));
try {
    const storagePath = join(dir, 'pieces');
    const GiB = 1024 ** 3;
    const pack = new PieceStore(8 * 1024 ** 2);
    assert(pack.configure({offset: 16 * GiB, length: GiB}, 18 * GiB, 15 * GiB, storagePath));
    assert.equal(pack.storage.length, GiB);
    await promisify(pack.close.bind(pack))();

    const store = new PieceStore(8);
    const file = {offset: 17, length: 10};
    assert.equal(store.configure(file, 27, 10, storagePath), false);
    assert(store.configure(file, 27, 11, storagePath));
    const put = promisify(store.put.bind(store));
    const get = promisify(store.get.bind(store));
    try {
        await assert.rejects(put(1, Buffer.alloc(8)), /fora do arquivo/);
        await assert.rejects(put(4, Buffer.alloc(8)), /fora do arquivo/);
        await put(2, Buffer.from('abcdefgh'));
        await put(3, Buffer.from('ijk'));
        assert.equal(Buffer.from(await get(2, {offset: 1, length: 3})).toString(), 'bcd');
        assert.equal(Buffer.from(await get(3)).toString(), 'ijk');
        assert.equal((await stat(storagePath)).size, 11);
    } finally {
        await promisify(store.close.bind(store))();
    }
} finally {
    await rm(dir, {recursive: true, force: true});
}
console.log('OK');
