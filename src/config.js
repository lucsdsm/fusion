const port = Number(process.env.PORT || 3005);
const url = new URL(process.env.PUBLIC_BASE_URL || 'http://127.0.0.1:' + port);
if (url.username || url.password || url.search || url.hash ||
    (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname)))) {
    throw Error('PUBLIC_BASE_URL inválida');
}
module.exports = {
    port,
    base: url.href.replace(/\/$/, ''),
    origin: url.origin,
    addonId: process.env.ADDON_ID || 'local.fusion'
};
