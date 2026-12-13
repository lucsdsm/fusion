import Storage from 'fs-chunk-store';

export default class PieceStore {
    constructor(chunkLength) {
        this.chunkLength = chunkLength;
    }

    configure(file, torrentLength, budget, storagePath) {
        const size = this.chunkLength;
        const end = file.offset + file.length;
        if (!Number.isSafeInteger(file.offset) || file.offset < 0 ||
            !Number.isSafeInteger(end) || end > torrentLength) return false;

        const first = Math.floor(file.offset / size);
        const last = Math.floor((end - 1) / size);
        const length = (last - first) * size + Math.min(size, torrentLength - last * size);
        if (length > budget) return false;

        // Keep torrent piece indices on the wire and use local indices on disk.
        this.first = first;
        this.last = last;
        this.storage = new Storage(size, {path: storagePath, length});
        return true;
    }

    put(index, buffer, callback) {
        if (index < this.first || index > this.last || !this.storage) {
            return queueMicrotask(() => callback(Error('Peça fora do arquivo selecionado')));
        }
        this.storage.put(index - this.first, buffer, callback);
    }

    get(index, options, callback) {
        if (typeof options === 'function') return this.get(index, null, options);
        if (index < this.first || index > this.last || !this.storage) {
            return queueMicrotask(() => callback(Error('Peça fora do arquivo selecionado')));
        }
        this.storage.get(index - this.first, options, callback);
    }

    close(callback) {
        if (this.storage) this.storage.close(callback);
        else queueMicrotask(() => callback(null));
    }

    destroy(callback) {
        if (this.storage) this.storage.destroy(callback);
        else queueMicrotask(() => callback(null));
    }
}
