const { mkdirSync,writeFileSync } = require('node:fs');
const { randomBytes } = require('node:crypto');
mkdirSync('data/torrents',{recursive:true,mode:0o700});
function create(name, value) {
    try { writeFileSync('data/'+name,value+'\n',{flag:'wx',mode:0o600}); }
    catch (e) { if(e.code!=='EEXIST') throw e; }
}
for(const name of ['admin','addon','play']) create(name+'.key',randomBytes(32).toString('hex'));
for(const name of ['providers','approved-torrents']) create(name+'.json','[]');
create('library.json','{}');
