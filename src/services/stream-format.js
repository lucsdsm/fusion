const formats = new Map();

function mediaKey(source) {
    return JSON.stringify(source.hash
        ? [source.hash, source.fileIdx, source.type, source.id]
        : [source.sourceId]);
}

function videoExtension(filename) {
    if (typeof filename !== 'string') return '';
    const extension = /\.(mkv|mp4|m4v)$/i.exec(filename.trim())?.[1]?.toLowerCase();
    return extension === 'm4v' ? '.mp4' : extension ? '.' + extension : '';
}

function rememberFormat(source, filename) {
    const extension = videoExtension(filename);
    if (!extension) return;
    const key = mediaKey(source);
    formats.delete(key);
    formats.set(key, extension);
    if (formats.size > 1000) formats.delete(formats.keys().next().value);
}

function streamSuffix(source, filename) {
    return formats.get(mediaKey(source)) || videoExtension(filename);
}

module.exports = {rememberFormat, streamSuffix};
